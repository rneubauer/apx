# APX Part 6 — Control (command plane, lanes, validations, devices)

The `apx-control` conformance class. APDS inventories devices
(`SupplementalEquipment`) and marks access-controlled places, but defines no
actuation. This Part adds it, referencing APDS entities throughout. Since
0.18.0 it also holds the device model (§6.9): one `Device` per piece of
hardware, with its type, capabilities, status history, metrics and
messages.

## 6.1 Commands

`POST /v1/commands` (scope `apx.control:execute`):

- **`Idempotency-Key` header REQUIRED** — same key + same body returns the
  command as it currently stands (`200`, Part 4 §4.2a), not a snapshot of
  the first response; same key + different body is
  `409 idempotency-conflict`.
- A request that names an unknown `commandType`, omits `target`, or
  carries a parameter that fails its definition below is refused with
  `400 invalid-request` (Part 12 §12.4).
- `commandType` values are OPEN (registry `apx-command-types`): `vendGate`,
  `holdGateOpen`, `closeLane`, `lostTicket`, `pushRate`, `applyValidation`,
  `setDeviceState`, `displayMessage`, `restartDevice`; the Part 17
  passback and courtesy entries (registry v2); `pushNegotiatedRate` and
  `matchTicket` (registry v3, §6.6–6.7); the Part 23 charger commands
  (registry v5); and, from registry v6, `ejectTicket` (return the ticket
  or card the machine holds), `cancelTransaction` (abandon the
  transaction in progress at the device and return its media) and
  `reprintReceipt` (print the last receipt at the device), all targeting
  a device. They are the three actions agents take on a stuck machine
  that no earlier command covered; a device that cannot perform one
  reports it `failed` in `statusHistory`. Re-sending a receipt to a
  customer, as opposed to printing it at the device, is a Part 13 §13.1a
  domain operation. Registry v7 adds the common device commands:
  `closeGate` (lower the barrier or door at the target device),
  `issueTicket` (issue an entry ticket at a ticket dispenser),
  `captureImage` (take a still now), `openAudioChannel` (open two-way
  audio at an intercom; the audio itself travels outside APX),
  `activateLight` (switch or dim a light) and `activateCharger` (start
  charging for a set time or energy). Which device may receive which
  command is §6.9 rule 5.
- Normative parameters per type: `lostTicket.method` (string, operator code
  list); `pushRate.rateTable` (VersionedReference to RateTable);
  `applyValidation.ticket` + `applyValidation.provider` (Reference);
  `displayMessage.message` (MultilingualString), and optionally
  `displayMessage.template` (a Reference or implementer code),
  `displayMessage.data` (the template's fields), `holdSeconds`, and
  `wordingVersion` for per-vehicle content rendered from a template;
  `setDeviceState.state`
  (apx-device-states value); `pushNegotiatedRate.rateTable`
  (VersionedReference to a RateTable flagged negotiable, §6.6) or
  `pushNegotiatedRate.amount` (AmountInCurrency, the negotiatedAmounts
  feature, §6.6), exactly one of the two;
  `matchTicket.session` (Reference to an open Session) and
  `matchTicket.evidence` (Reference, §6.7); `resetPassback.credential`,
  `forceIn.credential`, and `forceOut.credential` (Reference to a
  Credential); `courtesyExit.holder` (Reference to the RightHolder the
  courtesy is counted against). Part 17 §17.4 defines when those four are
  used; their parameters are the ones named here. For the registry v7
  commands: `activateCharger` takes exactly one of `minutes` and `kWh`
  (each a number greater than zero) and optionally `connectorIndex`
  (§6.8); `activateLight` takes optional `on` (boolean, default true),
  `level` (0 to 100) and `durationSeconds`; `openAudioChannel` takes
  optional `durationSeconds`; `closeGate`, `issueTicket` and
  `captureImage` take none.
- `agent` / `agentType` (optional on every command; REQUIRED on
  `pushNegotiatedRate` and `matchTicket`) name the human or AI principal
  who initiated the command — distinct from `requestedBy` (the
  organisation) and `approval.approvedBy` (the approver). A command that
  requires `agent` and lacks it is refused with `400 agent-required`.
- `target` is a Reference to a SupplementalEquipment (device) or a
  HierarchyElement (lane/place). Legacy "location id + lane number"
  addressing used by existing PARCS integrations maps to the Place UUID +
  VehicularAccess UUID.
- Commands are **perishable**: a command whose `expiryTime` passes before
  dispatch transitions to `expired` and MUST NOT fire (a gate vend requested
  10 minutes ago must not open the gate now).
- The response is `202` with the Command in state `received`/`accepted` —
  richer than a bare success/failure boolean because execution is
  asynchronous and audited. Refusals the server can decide from its own
  state at POST time (an unknown provider, a missing lost-ticket fee, a
  table not flagged negotiable, a session that is not open) are
  synchronous `4xx` responses and nothing is dispatched; outcomes only the
  device can report arrive as `failed` in `statusHistory`.
- **Hold-open release (normative).** A `holdGateOpen` stays `executing`
  while the gate is held. It is released by its own `expiryTime` (the
  instant the hold ends, as well as the dispatch deadline), by a later
  `closeLane` at the same lane, or by a `setDeviceState` on the held gate
  device; on release it transitions to `succeeded` with the releasing
  cause in `detail`. A `closeGate` on the held gate device releases it
  too. A hold is never cancelled once dispatched
  (`409 command-not-cancellable`, §6.1); a hold with no `expiryTime` holds
  until one of the releasing commands.
- `confirmationLevel` distinguishes how far success is physically
  confirmed: `accepted` (command taken), `deviceAcknowledged` (device
  acked), `physicallyConfirmed` (outcome verified, e.g. gate-state
  sensor). Consumers MUST NOT report an outcome stronger than this level —
  an agent may say "the gate is open" only at `physicallyConfirmed`
  (Part 17 §17.4).

**Lifecycle:** `received → accepted | rejected → dispatched → executing →
succeeded | failed | expired | cancelled`. Every transition appends to the
immutable `statusHistory[]` (state, time, actor, detail) — every control
transaction is tracked end to end. Transitions
publish `apx.control.command.status.v1`.

- `GET /v1/commands/{id}` — poll state (scope `apx.control:read`).
- `GET /v1/commands` — the audit query (§6.1b).
- `POST /v1/commands/{id}/cancel` — allowed until `dispatched`;
  afterwards `409 command-not-cancellable`.

**Authorization:** scope `apx.control:execute` AND the token's `apx_places`
grant must cover the target (else `403 insufficient-grant`).

**Lost-ticket fee semantics (normative):** the lost-ticket fee is **part of
the rate deck** — a flat RateLine identified by `description:
"lostTicketFee"` in the place's applicable RateTable, queryable like any
rate via the native `/rates` lookup and updated like any rate (including
via `pushRate`). A successful `lostTicket` command issues a new lost ticket
AT the target lane whose `amountDue` is that fee (in the rate line
collection's currency). A rate deck with no lostTicketFee line makes the
command fail rather than guess: the deck is server-side state, so the
server MUST refuse the `POST` synchronously with
`422 lost-ticket-fee-undefined` and MUST NOT create or dispatch a command.
The command's `result` (§6.1a) names the issued ticket, its session, and
the fee; the lane inquiry (§6.2) then shows it as the current ticket, and
the normal flow applies: take a payment (Part 13), apply a validation
(§6.3), or vend (§6.1). The fee is never silently waived — reducing it is
an explicit validation or payment event on the audit record.

### 6.1a Command result

A command that reaches `succeeded` carries a `result` object
(`CommandResult`) naming what it produced, so a console can continue
without parsing `statusHistory[].detail` or making a second call. The
members are normative per command type:

| commandType | `result` members |
|---|---|
| `lostTicket` | `ticketNumber`, `session` (Reference), `amountDue` (the fee) |
| `matchTicket` | `session` (the matched Session), `amountDue` (priced from its true entry) |
| `pushNegotiatedRate` | `rateTable` (VersionedReference, the version applied), `amountDue` |
| `issueTicket` | `ticketNumber`, and `session` (Reference) where the server opened one for the ticket |
| `captureImage` | `image`: an access-controlled link to the still (Part 9 §9.6), never one that carries a device credential |
| `displayMessage` | `display` — what the device confirmed it showed: `shownTime`, `contentHash`, `wordingVersion`, an access-controlled `screenshot` link, and `acknowledgedBy` (`player`, `operator`, `none`); written when the device confirms, and the proof of display for a refused-service sign (Part 24 §24.4). OPTIONAL: present where the display reports it. The same shape is the Part 26 §26.9 `DisplayRecord`, which a sign driven without a command records, and which names the command when one drove it |

Other command types leave `result` absent. `result` is server-assigned and
absent before `succeeded`; it restates, and never contradicts, what the
lane inquiry shows.

### 6.1b Listing commands (the audit query)

`GET /v1/commands` (scope `apx.control:read`) returns the commands the
caller may see, newest first, in the APDS `{meta, data}` envelope, each with
its full `statusHistory`. Filters, all optional and combined with AND:
`target` (the device, lane, or place id), `place` (comma-separated,
subtree-inclusive), `commandType`, `status`, `agent`, and `since` / `until`
(the instant the command was received). Only commands whose target lies
inside the token's `apx_places` grant are returned; naming a `place`
outside it is `403 insufficient-grant` (Part 9 §9.3). This is the route for
"what was vended at lane 2 between 18:00 and 19:00, and by whom" — the same
records `apx.control.command.status.v1` publishes, readable after the fact.

### 6.1c What a command or a message is for

A command, and a device message (§6.4a), MAY name what it acts for:
`session` (the APDS Session, for example the stay an "open gate" lets
out), `credential` (the Credential presented), `assignedRight` (the
permit or reservation it is taken under) and `observation` (the read
that led to it). Each is an OPTIONAL Reference and a link for the audit
record only: it changes nothing the command does, and a server MUST NOT
refuse a command for carrying one. `matchTicket` still names the session
it binds in `parameters.session` (§6.7).

## 6.2 Lane inquiry (screen-pop)

`GET /v1/lanes/{id}/current` (scope `apx.control:read`) returns
`LaneStatus`: the ticket currently in the machine (issued time, amount due,
applied validations, paid-in-full), the latest LPR read (plate, confidence,
screenshot link — an APDS Observation), and monthly-credential context
(access granted/denial reason, last activity, last 10 events).

## 6.3 Validations

- `GET /v1/validations/providers?place={uuid}` — the venues allowed to
  validate tickets at that place (`ValidationProvider[]`).
- Applying a validation = `applyValidation` command with
  `parameters.ticket` and `parameters.provider`. On success the lane's
  `currentTicket.validations[]` gains an entry and `amountDue` is
  recalculated.
- **Enforcement (normative):** servers MUST reject an `applyValidation`
  whose `provider` is not on the place's provider list with
  `422 validation-provider-unknown` — the list is authoritative, not
  advisory.
- **Per-ticket price adjustment (design rule):** validations and discounts
  ARE the sanctioned mechanism for adjusting one ticket's amount due —
  auditable, provider-bound, and policy-gated. Outside them, APX defines
  exactly one single-ticket price change: a negotiated rate (§6.6), either
  a table selected from the deck or, where the host offers the
  `negotiatedAmounts` feature, an amount the agent states. Both are
  commands with a REQUIRED `agent`. The rate deck stays authoritative
  (corrected, when wrong, via `pushRate`), and every change on a specific
  ticket is attributable on the audit record to a named validation
  provider, discount, deck table, or agent with a reason. Revenue integrity by construction, not by
  operator discipline.
- **APDS alignment (informative):** APDS 4.1 records that a validation
  *happened* (`PaymentTypeEnum: validation`, `Segment.validationType/
  validationId`, `RateTable.validation`) but defines no provider registry —
  that registry is exactly what this section adds. Implementations SHOULD
  record an applied validation in APDS-native terms: a Payment of type
  `validation` and the segment's `validationId`, so downstream APDS
  consumers see it without speaking APX.
- **Program management (Part 20):** the merchant side — enrolment,
  instrument stock, the redemption ledger, and billing — is the optional
  class `apx-validations`. When claimed, the provider list above is
  derived from active `ValidationProgram`s (each row carries the additive
  `program` reference) and every `applyValidation` materializes a
  `ValidationRedemption` (Part 20 §20.1–20.3).

## 6.4 Device status

- `GET /v1/devices` / `GET /v1/devices/{id}` (scope
  `apx.control:read`) — `DeviceStatus` overlay keyed by Reference to the
  APDS SupplementalEquipment. APDS 4.1 has no general equipment status
  list: its `RefillPointStatusEnum` (Data Dictionary A.3.53) covers refill
  points only and is absent from `apds-api-4.1.yaml`. States come from
  registry `apx-device-states` (`available, occupied, inoperative,
  outOfService, fault, unknown`), which follows that enumeration's style;
  `available`, `occupied`, `inoperative` and `unknown` are its own values.
- The list takes optional filters: `place` (comma-separated
  HierarchyElement ids, subtree-inclusive, as the APDS `place` filter),
  `deviceState` (one `apx-device-states` value, e.g. `fault`), and since
  0.18.0 `deviceType`, `capability` and `parentDevice` (§6.9). A `place`
  outside the token's grant is `403 insufficient-grant`.
- Since 0.18.0 both routes return the `Device` of §6.9: these status
  members, unchanged, joined with what the device is. A client written
  for the status alone reads the same members as before.
- State changes publish `apx.control.device.state.v1`. A transition to
  `fault` SHOULD auto-raise a `deviceFault` alert (Part 7).
- **What is wrong, and what is running out.** A `DeviceStatus` in
  `fault` SHOULD carry `fault`: the device's own `code`, its
  `displayText` as the device or vendor shows it, and `since`. A device
  that holds consumables carries `consumables[]`: `kind` (`tickets`,
  `receiptPaper`, `cash`, `coins`) and `level` (`ok`, `low`, `empty`,
  `unknown`); a level reaching `low` or `empty` SHOULD raise a
  `consumableLow` alert (Part 7 §7.7). `maintenanceMode` marks a device
  under test or service, so its events and the calls about it can be
  kept out of service figures. "When was it last seen" is the existing
  `lastCommunication`; no second member is added for it.
- The same object may decorate APDS payloads as
  `apds-ext:apx:devicestatus@1.0` (Level B). What the device *is* (its
  type, make, model, versions, where it stands) is the §6.9 description,
  carried on the SupplementalEquipment as `apds-ext:apx:device@1.0` and
  joined with this status in the `Device`.

### 6.4a Device messages (optional feature `deviceMessages`)

What a device says about itself comes in four kinds of message: an
**event** (something happened), a **status** (the state it was in, from
when to when), a **metric** (a counter over a period) and a **log** line.
The current status of §6.4 is the last status message; this section adds
the rest. An implementation that offers the feature `deviceMessages`
lists it in discovery (Part 16 §16.1) and serves, under
`apx.control:read` and the place grant of §6.4:

1. **History.** `GET /v1/devices/{id}/history` returns the device's
   `DeviceStatusPeriod`s newest first: `deviceState`, `start`, and `end`
   once the device left the state (absent on the period in progress),
   with the `fault` and `maintenanceMode` of the period. Every state
   change closes the open period at the instant the next one starts, so
   the periods of a device never overlap. `from` and `to` keep the
   periods that overlap the window.
2. **Metrics.** `GET /v1/devices/{id}/metrics` returns `DeviceMetric`s
   newest first: a `name` (a definedValue of `apx-device-metrics`, or the
   implementer's own as `<vendor-ns>:<name>`), a numeric `value`, its
   `unit` (`count`, `s`, `percent`, `kWh`, as the metric's registry entry
   gives it) and the period counted, `start` to `end`. `name` narrows to
   one metric; `from` and `to` as for the history.
3. **Message query.** `GET /v1/devices/{id}/messages?type=&from=&to=`
   returns one list of `DeviceMessage`s newest first. Each carries
   `messageType` (`event`, `status`, `metric`, `log`), its `time`, the
   `device`, and exactly the member that matches its type: `event` (the
   event envelope as published, Part 8, alerts included), `status` (a
   period of rule 1, at its `start`), `metric` (rule 2, at its `end`) or
   `log` (`level`, optional `code`, `text`). A state change is a status
   message, not a second event. `type` is a comma-separated list; an
   unknown value is `400 invalid-request`. A message MAY carry the links
   of §6.1c.
4. **Events name their device.** An event about a device carries
   `device` and `messageType` in its envelope (Part 8 §8.2):
   `apx.control.device.state.v1` is `status`, an alert or any other event
   about the device is `event`. An `Alert` carries `messageType: event`
   and names the device in `source.device` (Part 7). No new topic is
   added: device messages use the topics that already exist.
5. A log line or a metric never carries a credential (Part 9 §9.7).

## 6.5 Conformance

`apx-control` requires: §6.1 command plane with vendGate, lostTicket,
pushRate, applyValidation; §6.2 lane inquiry; §6.3 provider query; §6.4
device status; the grant rule; and command/device event publication.

Negotiated rates (§6.6) and ticket matching (§6.7) are **optional
features** of the class, named `negotiatedRates` and `ticketMatching`.
Negotiated amounts (§6.6) are a further optional feature,
`negotiatedAmounts`, offered only together with `negotiatedRates`. An
implementation that offers either MUST list it in the `features` member of
`/.well-known/apx-configuration` (Part 16 §16.1) and of every discovery
document whose client holds an `apx.control` scope (Part 16 §16.2), and MUST
meet the corresponding section in full (Annex A rows APX-CTL-09 through
12, and APX-CTL-16 for negotiated amounts). `commandTypes` in a discovery document remains the permission list:
`pushNegotiatedRate` or `matchTicket` appears there only for a client that
may execute it, and never for a host that does not offer the feature.

Since 0.18.0 the device routes return the §6.9 `Device` (Annex A
APX-CTL-19), and the capability rule of §6.9 rule 5 applies to every
device that declares `capabilities` (APX-CTL-21). Every description
member is optional, so a 0.17 implementation that serves the status
alone still conforms. The device message routes of §6.4a are the
optional feature `deviceMessages` (APX-CTL-20), listed and met in full
in the same way as the features above. The registry v7 commands are
offered like any command type, by an implementation whose devices can
perform them (APX-CTL-22).

## 6.6 Negotiated rates (optional feature)

APDS owns the rate deck: `RateTable`, its collections and lines, served
and mirrored through the native `/rates` route (Part 5 §5.2). APX adds no
rate model. What the deck cannot say is which of its tables an agent may
offer a driver on the phone, and who offered it. This section adds
exactly that.

- **The flag.** A RateTable that MAY be offered as a negotiated rate
  carries the Level B decoration `apds-ext:apx:ratepolicy@1.0`
  (`RatePolicy`: `negotiable`, optional `displayName`, `note`) in its
  `extensions` container (Part 4 §4.3). Because the decoration is inside
  the table, every consumer that syncs `/rates` receives it with the
  deck. The set of negotiable tables at a place is therefore the set of
  tables that apply there and carry `negotiable: true` — no second
  registry, no second query.
- **The command.** `pushNegotiatedRate` with `parameters.rateTable`
  (VersionedReference) and a lane target applies that table to the
  **current ticket at the lane only**. It never changes the lane's deck;
  the next car prices normally. (`pushRate` remains the deck-level
  correction, with its supervisor-grade consequences.) Servers MUST
  refuse a table that is not flagged negotiable for the target's place,
  or that does not apply there, with `422 rate-not-negotiable`, and MUST
  refuse the command at a lane with no transaction in progress with
  `409 lane-no-current-transaction`.
- **Who chose it.** `agent` is REQUIRED (`400 agent-required` otherwise),
  `agentType` SHOULD be given, and `reason` SHOULD be. The lane inquiry
  then shows `currentTicket.negotiatedRate` — the table at the exact
  version applied, the command, and the agent — so a later context at
  the lane, a dispute, or a revenue report sees who chose what, from the
  same audit record every other command has.
- **Any amount (the `negotiatedAmounts` feature).** Instead of a table,
  `parameters.amount` (AmountInCurrency) states the amount the current
  ticket owes. It replaces the ticket's `amountDue`; it is not a
  discount. APX sets no floor and no ceiling: zero, less than the deck
  price, and more than it are all valid. Exactly one of `rateTable` and
  `amount` MUST be given. With `amount`, `reason` is REQUIRED as
  well as `agent`, because there is no deck table to explain the
  figure. Servers MUST refuse:
  - both members, neither, a negative `currencyValue`, a missing
    `reason`, or a `currencyType` other than the ticket's, with
    `400 invalid-request`;
  - `amount` on a host that does not offer `negotiatedAmounts`, with
    `422 rate-not-negotiable`;
  - an empty lane with `409 lane-no-current-transaction`, as for a table.

  The lane inquiry then shows `currentTicket.negotiatedAmount` with the
  `amount`, `reason`, `agent`, and the command, and the command's
  `result.amountDue` restates it (`result.rateTable` is absent). A stated
  amount is never reported through `currentTicket.negotiatedRate`, whose
  `rateTable` stays required: a ticket shows at most one of the two
  members, the one the latest succeeded `pushNegotiatedRate` for it set.
  The next car prices from the deck as usual.
- **Attribution, not restriction (design rule).** Every negotiated rate
  names who set it and, for a stated amount, why. That keeps §6.3's rule
  intact: every change on a ticket is attributable on the audit record.
  A host that wants agents limited to the deck simply does not offer
  `negotiatedAmounts`. One that wants approval above or below some
  figure gates the command with Part 17 §17.3's policy layer
  (`requiresApproval`), which APX already defines.
- **No selection rules, deliberately.** APX does not say when a negotiable
  table may be chosen, or what amount may be stated: no length-of-stay bands, no time windows, no caller
  categories. Such rules multiply fast and differ by operator; the system
  presenting the deck to an agent or a third party applies its own
  guardrails, and Part 17 §17.3's policy layer can gate the action per
  context. The server enforces only the flag and the rules above.
- **APDS alignment (informative).** The negotiated table is an ordinary
  APDS RateTable, so the resulting Session segment references it exactly
  as any other rate; a stock APDS consumer sees a session priced by a
  named table, which is the truth. A stated amount has no table: the
  stock consumer sees the Session's amount, and the command, found by
  the Session's lane and time, says who set it and why.

## 6.7 Ticket matching (optional feature)

A driver at the exit lane without a ticket is the garage's most common
revenue leak: the choice today is a lost-ticket fee the driver resents or
a courtesy vend the operator absorbs. The entry usually *was* recorded —
by the camera, by a credential, by a reservation — and this section lets
the agent find it and bind the exit to it, so the open ticket closes at
the real fare.

- **Candidates.** When the lane has no ticket in the machine, or when the
  caller passes `plate`, `phone`, or `credential` on
  `GET /v1/lanes/{id}/current`, the server returns `matchCandidates[]`:
  open sessions at the place that plausibly belong to the vehicle in the
  lane, best first. Sources are the lane's own LPR read against entry
  reads (`plateRead`), a credential presented at the lane (`credential`),
  the account registry by plate or phone (`account`, Part 13 §13.1), and
  a checked-in reservation carrying the plate (`reservation`). Each
  candidate names the session, its entry time and lane, how it was
  matched, the evidence record, a confidence, and SHOULD carry
  `amountDueIfMatched` so the agent can quote the fare before matching.
  Candidates are **advisory**: the server MUST NOT bind one without a
  command.
- **Phone is an account key, not a call identifier.** The `phone`
  parameter resolves a permit holder through the account registry exactly
  as `GET /v1/accounts?phone=` does. It is not a telephony identifier and
  Part 17 §17.1's layering rule is unchanged: the call platform still
  maps call → lane before calling APX.
- **The command.** `matchTicket` with `parameters.session` (Reference to
  the chosen open Session), `parameters.evidence` (Reference, SHOULD be
  given — the Observation, Credential, RightHolder, or AssignedRight that
  justified the match), and `agent` REQUIRED (`400 agent-required`) binds
  the current transaction at the target lane to that session. The exit
  then prices from the session's true entry time under the rate that
  applied to it; `lostTicket` is not involved. Servers MUST refuse a
  session that is closed, already bound to an exit, or at another place
  with `422 session-not-open`, and an empty lane with
  `409 lane-no-current-transaction`.
- **Materialization (normative).** On vend the matched Session MUST close
  in APDS terms — the exit segment, end time, and the exit Observation
  where one exists — and MUST publish `SessionUpdated`, so a plain APDS
  client reading `/sessions/{id}` sees one complete stay. The lane's
  `currentTicket` carries `matchedCommand` until the vehicle leaves. APX
  keeps no parallel matching store: the match *is* the session's exit.
- **Fallback stays explicit.** When no candidate is right, `lostTicket`
  applies as §6.1 defines it. Both paths close the open ticket and both
  are attributable; the difference is the fare, and the audit shows which
  path was taken and by whom.
- **No matching rules, deliberately.** APX does not define how confident
  a candidate must be, whether the driver must read the plate back, or
  what a supervisor must approve. As with §6.6 those are operator policy,
  presented through Part 17 §17.3's allowed actions when a context is in
  play, and applied by the presenting system otherwise.

## 6.8 Charging commands (Part 23)

`startCharging`, `stopCharging`, and `unlockConnector` (registry
`apx-command-types` v4) target an APDS `ElectricChargingEquipment`.
Parameters: `connectorIndex` (1-based position in the static
`connectors[]`) and `chargingSession` (Reference), or for
`startCharging` an `authorization` object (the
`ChargingSession.authorization` shape) in place of the session. The
operator's charging-network bridge translates them to the charger
protocol; `confirmationLevel` applies as in §6.1. Part 23 §23.9 defines
their semantics; they are offered only by an implementation that claims
`apx-charging`, and `commandTypes` in a discovery document lists them
only for a client that may execute them.

`activateCharger` (registry v7) is the common form of a remote start: it
targets a charger or one of its connectors (a child device, §6.9 rule 4)
and starts charging for a set time (`minutes`) or a set energy (`kWh`),
exactly one of the two. On a connector device its `connectorIndex` is
the device's own; on the charger, `parameters.connectorIndex` names the
connector. Like the commands above it is translated by the bridge.

## 6.9 The device model (normative)

APX describes every piece of hardware as one **Device**: what it is, what
it can do, how it is right now, who owns and maintains it, and what it
has said about itself. Before 0.18.0 that was split between the Part 26
equipment detail (what it is) and the §6.4 device status (how it is). The
device is still an APDS `SupplementalEquipment` (or
`ElectricChargingEquipment`) in the place hierarchy; APX adds to it and
never reshapes it.

1. **The record.** `GET /v1/devices/{id}` returns the `Device`: the §6.4
   status members, unchanged, joined with the `DeviceDescription`, plus
   `id` (the APDS element id), the OPTIONAL read-only `version` (that
   element's version, served when the server knows it, so a Device can be
   the target of a VersionedReference; Part 10 §10.4) and
   `acceptedCommands` (rule 6). The
   description is also carried on the SupplementalEquipment as the
   Level B decoration `apds-ext:apx:device@1.0`, beside the deprecated
   `apds-ext:apx:equipment-detail@1.0` it succeeds (Part 26 §26.1); while
   a server serves both, they agree. Every description member is
   OPTIONAL.
2. **Device type.** `deviceType` is a definedValue of `apx-device-types`.
   The list is editable: it holds every type the first release needs,
   anything else is `custom` with `customType` naming it as
   `<vendor-ns>:<name>` in the implementer's namespace (Part 3 §3.3), and
   custom types that come up often are added to the list in a later
   version (Part 11 §11.3). Every `apx-equipment-roles` value maps onto
   exactly one type, as the table below and each type's registry entry
   say. `role` stays as an OPTIONAL sub-type of the type and is
   deprecated (rule 9).

   | `deviceType` | Roles that map onto it |
   |---|---|
   | `barrierGate` | `gate`, `overheadDoor`, `bollard`, `trafficSpikes` |
   | `door` | `accessDoor` |
   | `turnstile` | `turnstile` |
   | `ticketDispenser` | `ticketDispenser` |
   | `exitVerifier` | `exitVerifier` |
   | `paymentKiosk` | `exitPayStation`, `payOnFoot` |
   | `cashierBooth` | `cashierBooth` |
   | `validator` | `validationTerminal` |
   | `paymentTerminal` | `paymentTerminal` |
   | `reader` | `cardReader`, `tagReader`, `barcodeReader` |
   | `vehicleDetector` | `loopDetector`, `presenceSensor` |
   | `camera` | `camera` |
   | `intercom` | `intercom`, `analogDialer`, `emergencyPhone` |
   | `display` | `laneDisplay` |
   | `digitalSign` | `countSign`, `laneSignal` |
   | `laneController` | `laneController` |
   | `facilityServer` | `facilityServer` |
   | `videoRecorder` | `videoRecorder` |
   | `videoGateway` | `videoGateway` |
   | `custom` | `other` |
   | `evCharger`, `spaceSensor`, `scale`, `lighting`, `handheld` | none yet: types for hardware the role list does not cover |

   The APDS `equipmentType` is still written, as the nearest APDS value;
   `deviceType` adds to it and never contradicts it.
3. **Type attributes.** What only one type has is in a typed block, each
   OPTIONAL and present only for its type: `cameraAttributes` (the
   Part 26 §26.3 camera shape, `apds-ext:apx:camera@1.0`, which gains
   `illumination` and `powerSource`), `intercomAttributes`
   (`audioProtocol`, `video`, `volume`), `barrierGateAttributes`
   (`openingSeconds`, and `stateSensor`, which is what lets a vend reach
   `physicallyConfirmed`), `displayAttributes` (for `display` and
   `digitalSign`: `lines`, `charactersPerLine`, `resolution`,
   `languages`) and `evChargerAttributes` (`connectorCount`,
   `maxPowerKw`). Anything else a vendor needs goes in `extensions`.
4. **Parent and child devices.** `parentDevice` names the device this one
   is part of: a charger's connector, the intercom in a pay station's
   call box, the camera in a pay station. `childDevices` lists the
   devices that name it as their parent, and the server keeps the two
   sides in agreement. A connector of an `evCharger` is a child device
   whose `connectorIndex` is its 1-based position in the charger's
   `connectors[]`, the index the charging commands use (§6.8).
   `parentDevice` replaces `builtInto`, which a server that knows it
   keeps serving with the same value (rule 9).
5. **Capabilities.** `capabilities[]` says what the device can do: a
   definedValue of `apx-device-capabilities`, or the implementer's own as
   `<vendor-ns>:<name>`. Each command type needs one capability, as the
   table below and each capability's registry entry say. A server MUST
   refuse a command whose target is a device that declares
   `capabilities` without the one the command type needs, with
   `422 capability-not-supported`, and MUST NOT create or dispatch it. A
   device that declares no `capabilities` member is not checked: commands
   to it behave as before 0.18.0. A command that targets a lane or a
   place, or whose type is not in `apx-command-types`, is not checked
   either.

   | Capability | Command types that need it |
   |---|---|
   | `openGate` | `vendGate`, `holdGateOpen`, `courtesyExit` |
   | `closeGate` | `closeGate`, `closeLane` |
   | `issueTicket` | `issueTicket`, `lostTicket` |
   | `manageTransaction` | `pushRate`, `pushNegotiatedRate`, `applyValidation`, `matchTicket`, `cancelTransaction` |
   | `ejectMedia` | `ejectTicket` |
   | `printReceipt` | `reprintReceipt` |
   | `displayMessage` | `displayMessage` |
   | `captureImage` | `captureImage` |
   | `openAudioChannel` | `openAudioChannel` |
   | `activateLight` | `activateLight` |
   | `activateCharger` | `activateCharger`, `startCharging`, `stopCharging` |
   | `unlockConnector` | `unlockConnector` |
   | `setState` | `setDeviceState` |
   | `restart` | `restartDevice` |
   | `managePassback` | `resetPassback`, `forceIn`, `forceOut` |

   `acceptPayment`, `readCredential`, `readPlate`, `detectVehicle`,
   `streamVideo` and `recordVideo` describe the device; no command needs
   them.
6. **Per-device discovery.** `GET /v1/devices/{id}` is the discovery of
   one device, beside the system-level `/.well-known/apx-configuration`:
   its type, capabilities, type attributes and `acceptedCommands`, the
   `apx-command-types` values whose capability the device declares,
   narrowed to those the caller may execute (Part 16 §16.2).
   `acceptedCommands` is present only when the device declares
   `capabilities`, and empty for a caller that may execute none.
7. **Owner, maintainer, hours, ids and access.** `owner` names the
   Organisation that owns the device and grants third parties access to
   it. `maintainer` names who maintains it, an `organisation` and a
   `supportReference`, never a person (the shape of Part 26
   `serviceProvider`). `operatingTimes` says when it is in service, in the
   APDS time model (`OperatingTime`); absent means always. `altDeviceIds`
   lists the ids other systems use for it, each `{system, id}` as in
   Part 26 §26.6, and resolves through `POST /v1/identifiers:resolve`.
   `accessMethod` names how a partner that has been granted access
   reaches the device or its controlling system (`oauth2`, `mtls`,
   `apiKey`, `vendorPortal`, `onSiteGateway`, `other`), as agreed outside
   APX; `credentialRef` is the label of the credential the receiving
   system looks up in its own vault. APDS defines no security model, and
   neither member carries a secret: Part 9 §9.7 applies to both.
8. **Network address.** `networkAddress` is the device's IPv4 or IPv6
   address or host name, with an optional port. It is OPTIONAL and for
   private, trusted exchanges only: between parties that already share
   a network and have agreed to exchange it, such as an operator and its
   own maintainer. A server includes it only where the device's owner
   has agreed to share it with the clients that may read the device, and
   it MUST NOT carry a user name, a password, a token or any other
   credential; its pattern leaves no room for one. Together
   with model and firmware an address maps a site's network for an
   attacker, so a server that has no such exchange leaves it out. This
   reverses, for this one member, the earlier rule that APX carries no
   IP address (Part 26 §26.1 rule 8).
9. **Deprecated names.** In 0.18.0 these are deprecated: the
   `EquipmentDetail` decoration `apds-ext:apx:equipment-detail@1.0` (use
   `apds-ext:apx:device@1.0` and the `Device`), its `role` (use
   `deviceType`, with `role` kept as a sub-type), `builtInto` (use
   `parentDevice`), and the `apds-ext:apx:external-ids@1.0` decoration
   on a device (use `altDeviceIds`; places and lanes keep the
   decoration). A server that serves them keeps serving them, with the
   same values as their replacements, for the Part 3 §3.2 deprecation
   window; nothing is removed within `/v1`.

**APDS alignment (informative).** APDS 4.1 inventories equipment as
`SupplementalEquipment` with an `equipmentType` written for rest areas,
and defines no device type, capability, command or device message. The
Device keeps the APDS element as its identity and adds what is missing
as Level B members, so a plain APDS consumer still reads valid equipment.
The shape follows the device work under way in the APDS community:
device types from an editable list with a custom escape, capabilities,
commands per capability, event, status, metric and query messages, and
parent and child devices.

## 6.10 Registry entries

| Registry | Entries |
|---|---|
| `apx-device-types` v1 | the 25 types of §6.9 rule 2 |
| `apx-device-capabilities` v1 | the 21 capabilities of §6.9 rule 5 |
| `apx-device-metrics` v1 | `gateVends`, `ticketsIssued`, `transactions`, `paymentsTaken`, `platesRead`, `faults`, `commandsReceived`, `uptime`, `availability`, `energyDelivered` |
| `apx-command-types` v7 | `closeGate`, `issueTicket`, `captureImage`, `openAudioChannel`, `activateLight`, `activateCharger` |
| `apx-features` v4 | `deviceMessages` |

Problem type: `capability-not-supported` (Part 12). Scope: the device
routes stay under `apx.control:read`.
