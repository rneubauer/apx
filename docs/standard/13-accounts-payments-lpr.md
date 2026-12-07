# APX Part 13 — Accounts, Payments, LPR (optional classes)

Three optional conformance classes for call-center and back-office
integration over live PARCS state.

## 13.1 `apx-accounts`

- `GET /v1/accounts?name=|phone=|email=|card=|plate=` — look up accounts
  by any combination. Returns Account[] with balances and
  status. Scope `apx.accounts:read`. `email` (like `phone`) is personal
  data under Part 9 §9.6 and is returned only under this scope.
- `GET /v1/accounts/{id}` — full account info.
- `POST /v1/payments` — take a payment. Body:
  account Reference (or `ticketNumber`), the (required) `place` binding,
  `amount`, `meansOfPayment` (APDS `MeansOfPaymentEnum`), and `channel`
  (`channel: autoAttendant` = a PCI-compliant IVR captures the card out of
  band; APX never carries PANs). **Idempotency-Key REQUIRED.** Returns a
  PaymentRecord with `transactionID`. A body naming neither `account` nor
  `ticketNumber` is `400 invalid-request`. Declines are `422
  payment-declined`; the declined attempt is still recorded (and
  published, §13.4), and the problem SHOULD carry a `payment` extension
  member — a Reference to that declined PaymentRecord — so the caller can
  cite it without a second lookup. `captureLater: true` asks for an
  authorization only — a hold (§13.1a). Captured account payments reduce
  the account balance; a hold does not until it is captured. The body
  MAY carry `apds-ext:apx:payment-detail@1.0` (the itemization and the
  rate sold, §13.6a). Scope `apx.payments:write`.
- `POST /v1/payments/{id}/postings` — accounting write-back
  (PARIS-style): posts account/card/amount/transaction
  ID to the AR system and returns `{confirmationNumber, accountUpdated,
  newBalance}`. Only an `approved`, captured payment can be posted.
- **No card data (normative).** No APX request carries more than the
  truncated last four card digits, in a body member or a query parameter.
  A server that receives more (a PAN in `cardLast4`, an undeclared
  `cardNumber` member, a PAN pasted into a search) MUST refuse it with
  `422 personal-data-not-permitted` before the request is persisted or
  logged, and MUST NOT echo the digits in the problem.
- **Lookup in a body.** `POST /v1/accounts:search` takes the same keys as
  `GET /v1/accounts` in an `AccountSearch` body and answers exactly as
  the `GET` does, so names, phones, emails, and plates never enter a URL
  (Part 9 §9.6). Implementations claiming `apx-accounts` MUST serve it;
  a deployment that crosses a network boundary SHOULD use it.

## 13.1a Payment lifecycle and payment links (financial actions)

Customer-service financial actions are domain operations here — never
control commands (Part 17 §17.4):

- `POST /v1/payment-links` — send a hosted payment link (sms/email) for an
  account, ticket, or session; returns the `PaymentLink` lifecycle
  resource (`sent → opened → paid | expired | cancelled`). The action of
  first resort when policy blocks a gate override. APX never carries PANs;
  `sentTo` is masked. A body naming nothing to settle is `400
  invalid-request`; a `channel` the server does not deliver on is `422
  request-unprocessable`.
- `GET /v1/payment-links/{id}` — the link's current state (scope
  `apx.accounts:read` or `apx.payments:write`), grant-checked on its
  `place`; once `paid`, `payment` references the PaymentRecord.
- `POST /v1/payment-links/{id}/cancel` — `sent | opened → cancelled`; the
  hosted page MUST stop accepting payment from that instant. A link that
  is `paid`, `expired`, or `cancelled` is `409 payment-state-illegal`.
- `POST /v1/payments/{id}/refund` — full, or partial per `amount`.
  Refunds SHOULD require approval by default operator policy; approval
  evidence rides the request when the resolution context demanded it.
  `reasonCode` (a definedValue of `apx-refund-reasons`:
  `changeNotDispensed`, `doubleCharge`, `overcharge`, `serviceFailure`,
  `courtesy`, or an implementer code) says why, so refunds can be
  counted by cause across operators; `reason` stays the free text.
- `POST /v1/payments/{id}/receipt` — send the receipt of a settled
  payment again: `channel` (`email`, `sms`, `print`, `link`) and
  `destination` (the address or number, in the body, never the URL, Part
  9 §9.6 rule 7), with `agent` and `correlationId`. The answer is `202`
  with a `ReceiptDelivery` (`status` `queued`, `sent` or `failed`; a
  `link` for the `link` channel). A channel the implementation does not
  deliver on is `422 receipt-channel-unsupported`; a payment that is not
  settled (a hold, a decline) is `409 payment-state-illegal`. `print`
  prints at the device the payment was taken on, which is the Part 6
  `reprintReceipt` command behind a payment-keyed façade. Where the
  receipt cannot be sent during the call, the agent raises a
  `receiptRequested` alert (Part 7 §7.7).
- `POST /v1/payments/{id}/void` / `POST /v1/payments/{id}/capture` —
  release or settle a hold, where the implementation models an
  authorization lifecycle.

The four payment actions take a REQUIRED `Idempotency-Key`; link cancel
takes an optional one (Part 4 §4.2a). Completion of a link-initiated
payment publishes `apx.accounts.payment.recorded.v1` like any other.

**Payment states and transitions (normative).** `paymentStatus` is one of
`approved`, `declined`, `reversed`. An approved payment also carries
`captureStatus`: `captured` (funds collected; absent means the same) or
`authorized` — a **hold**, where the payment layer approved an
authorization-only request, funds are held, and nothing is collected:

| From (`paymentStatus` / `captureStatus`) | Action | To | Notes |
|---|---|---|---|
| (create, sale) | `POST /v1/payments` | `approved` / `captured` (or absent), or `declined` | the default |
| (create, `captureLater: true`) | `POST /v1/payments` | `approved` / `authorized` (a hold), or `declined` | a server without an authorization lifecycle refuses `captureLater` with `422 request-unprocessable` |
| `approved` / `authorized` | capture | `approved` / `captured` | `amount` MAY be lowered to the captured amount; more than was authorized is `422 request-unprocessable` |
| `approved` / `authorized` | void | `reversed` / `authorized` | hold released, nothing collected |
| `approved` / `captured` | refund | `approved` or `reversed` | `refundedAmount` grows by the refund; the record becomes `reversed` when `refundedAmount` reaches `amount`. A refund above what remains is `422 request-unprocessable` |
| `approved` / `captured` | posting | unchanged | the AR write-back |

Every other combination — refunding or posting a hold or a `declined` or
`reversed` payment, capturing or voiding anything that is not a hold — is
`409 payment-state-illegal`, and nothing changes. `declined` and
`reversed` are terminal.

**Holds stay out of sight of consumers that predate `captureStatus`
(normative).** A hold is returned to the caller that created it (the 201,
its idempotent replay, and capture/void responses), but:

1. `GET /v1/payments` MUST NOT return a hold unless the query carries
   `captureStatus=authorized` (§13.2);
2. `apx.accounts.payment.recorded.v1` MUST NOT be published for a hold; it
   is first published at capture, with the captured record. Voiding a
   hold publishes nothing, since no consumer was told of it and no money
   moved;
3. a hold is never materialized as an APDS `Payment` (§13.6) and does not
   change an account balance until it is captured.

A hold's record therefore reads `paymentStatus: approved` only to its own
creator and to callers who ask for holds.

## 13.2 `apx-payment-history`

- `GET /v1/payments?ticketLast4=&cardLast4=&ticketNumber=&account=&date=&place=`
  — payments made on a ticket or an account. `cardLast4` (truncated PAN,
  PCI-permitted) is
  the **transient-parker lookup of last resort**: at locations without LPR,
  a caller who cannot read their ticket usually has nothing else.
  **Keys (normative):** a query MUST carry at least one key —
  `ticketLast4`, `cardLast4`, `ticketNumber` (exact), or `account` (the
  account's statement view); `date` and `place` only narrow a keyed query.
  A query with no key is `400 invalid-request`: the operation never serves
  the whole ledger as a lookup. The one exception is the change feed below.
  **Privacy rule (normative):** truncated-key lookups (`ticketLast4` or
  `cardLast4`) without a `date` are constrained to the last 8 hours; older
  records require the full ticket number (`ticketNumber`) or an
  account-scoped query (`account`), which are exempt from the window. All
  results remain constrained to the caller's grant (§13.5).
  A `cardLast4` (or any other parameter) carrying more than four card
  digits is `422 personal-data-not-permitted`, refused before the request
  is logged (§13.1).
  **Holds (normative):** results exclude holds (`captureStatus:
  authorized`, §13.1a) unless the query carries `captureStatus=authorized`,
  which returns only holds; `captureStatus=captured` returns only
  collected payments. `captureStatus` narrows a keyed query and is never a
  key on its own.
  **Change feed (normative).** With `mode=change` the route is a feed,
  not a lookup: no key is needed and the 8-hour window does not apply,
  because it serves exactly what `apx.accounts.payment.recorded.v1`
  delivers to the same credential (§13.4) — a hold appears at capture,
  never before, and a voided hold never appears. `ticketLast4` and
  `cardLast4` are refused with it (400 `invalid-request`). Part 5 §5.2
  rule 8, difference 6.
- `POST /v1/payments:search` takes the same keys in a `PaymentSearch`
  body, with the same keys rule, 8-hour window, hold rules, grant rules,
  and response as the `GET` (Part 9 §9.6). Implementations claiming
  `apx-payment-history` MUST serve it.

## 13.3 `apx-lpr`

- Ingest is NATIVE: LPR vendors `POST /observations` (APDS route) with
  Confidence and Image — nothing new to implement.
- `GET /v1/lpr/reads?plate=|ticket=|observation=|session=` — the
  bidirectional cross-lookup: plate → ticket/session (+ accuracy +
  screenshot), ticket → plate, Observation id → read (the read-back route
  for one ingested Observation, which APDS 4.1 lacks), and Session → the
  reads behind it (§13.3a(6)). Scope `apx.lpr:read`. **At least one of
  `plate`, `ticket`, `observation`, or `session` is REQUIRED**; a call
  with none is 400 `invalid-request`, never a bulk export (Part 9 §9.6).
  Keys given together intersect; the optional `place` narrows below the
  grant (§13.5(3)). Every read carries its (required) `place` binding
  (§13.5) and, where the Observation references one, its `lane` and
  `cameraId`; its `detail.accessEvent` (§13.3a(4)) says whether it was an
  entry or an exit.
- **Extensions on the read.** `LprRead.extensions` and
  `PlateCandidate.extensions` project the underlying Observation's
  `extensions` container minus the `apds-ext:apx:lpr-read@1.0` block
  (which is `detail`), so a vendor key preserved on ingest is visible
  through the APX surface (Part 4 §4.3).
- **Read-back by path.** `GET /v1/lpr/reads/{observation}` returns the one
  `LprRead` for an ingested Observation — the same projection as
  `?observation=`, addressed like the revision routes. Unknown or purged
  (§13.3b) is 404 `target-not-found`; a read at a place outside the grant
  is 403 `insufficient-grant`.
- **Lookup in a body.** `POST /v1/lpr/reads:search` takes the `GET`'s
  keys in an `LprReadSearch` body, with the same key rule, grant rules,
  and response, so a plate never enters a URL that proxies, gateways, and
  access logs keep (Part 9 §9.6). The `GET` keeps working; a deployment
  that crosses a network boundary SHOULD use the `POST`.

### 13.3a Read detail, access events, and lane cameras (normative)

APDS's Observation carries the plate, the vehicle's `country`,
`stateProvince`, `make`, `model`, and `color`, one overall `Confidence`,
and per-character confidence — but no confidence per attribute, no
alternate candidates, and nothing about how the vehicle moved. Modern LPR
engines produce all of that, and gateless sites depend on it. APX adds it
as the Level B decoration `apds-ext:apx:lpr-read@1.0` (`LprReadDetail`) in
the Observation's `extensions` container (Part 4 §4.3), so a camera vendor
still ingests through native `POST /observations` and a plain APDS
consumer still sees a valid Observation.

1. **Per-attribute reads.** `detail.plate`, `.country`, `.stateProvince`,
   `.plateCategory`, `.make`, `.model`, `.color`, `.bodyType` are each an
   `AttributeRead` (`value` + `confidence` 0–1). The winning values MUST
   also appear in the APDS-native fields (`observedCredentialId`,
   `vehicleAncillaryIdentification`) so APDS-only readers see them,
   whenever the APDS object can be formed. APDS 4.1 requires `country`
   in `vehicleAncillaryIdentification`, so for a read whose plate country
   the engine did not report, `make`, `model`, and `color` appear in
   `detail` only and `vehicleAncillaryIdentification` is omitted — the
   attributes are kept, not dropped;
   `Confidence.overallConfidence` remains the overall score. Every
   attribute is optional — an engine that does not classify colour omits
   `color` rather than guessing. `plateCategory` is the plate's category
   where the issuing country uses one (for example the prefix on some
   Gulf-state plates). `bodyType` is the engine's own vehicle class label
   (SUV, sedan, pickup, bus, truck…), carried as the engine reports it
   and not mapped to a standard list.
2. **Alternate reads.** `detail.alternateReads[]` keeps the candidate
   plate strings the engine rejected, best first, each with confidence.
   Part 17 §17.5 plate correction SHOULD offer them as `PlateCandidate`s.
3. **Passage geometry.** These are camera facts; they say nothing about
   the facility by themselves.
   - `detail.movement` (`toward | away | stopped | unknown`) is the
     vehicle's motion relative to the camera. `approaching` and
     `receding` are deprecated synonyms of `toward` and `away`: servers
     MUST accept them until 1.0, and writers SHOULD send the new values.
   - `detail.frameReads` is how many frames read this plate as the
     vehicle passed. Engines need at least two to call `movement`, so a
     camera that sees only one of the vehicle's plates still reports it.
   - `detail.platesRead` is how many distinct plates of the vehicle were
     read in the passage (1, or 2 for front and rear).
   - `detail.plateFace` (`front | rear | unknown`) is which plate was
     read, for engines that can tell.
   - `detail.plateBox` is the plate's position in the camera frame as
     fractions 0–1 (`top`, `left`, `bottom`, `right`), so it survives
     image resizing.
   - `detail.speed` is the vehicle's speed in km/h when the engine
     measures it, and absent otherwise — never a sentinel such as `-1`.
4. **Access event.** `detail.accessEvent` (`entry | exit | unknown`) says
   whether the read was a vehicle entering or leaving the facility. The
   LPR system reports it; how it decides is implementation-defined, and
   the APX server MUST NOT infer it from `movement` or `plateFace`.
   Absent means `unknown`. The LPR system MAY revise it — for example
   after pairing the reads of one `captureGroup`, or an entry read with
   an exit read — through `PUT /v1/lpr/reads/{observation}/access-event`
   (APDS 4.1 has no route that replaces one Observation). The server
   writes the value into the Observation's decoration, increments its
   `version`, and publishes `apx.data.observation.updated.v1` (§13.4);
   `If-Match` guards against a stale revision (409 `version-conflict`),
   and resending the current value changes nothing.
4a. **Read review.** A read the place sends to human review — low
   confidence, no confidence, reads of one passage that disagree, or a
   jurisdiction that requires a person to confirm a plate before
   enforcement — carries `detail.review` with `state: pending` and its
   `reasons` (definedValues of `apx-read-review-reasons`, Part 11). A
   reviewer decides through `PUT /v1/lpr/reads/{observation}/plate`
   (`PlateCorrection`, scope `apx.data:write`): `confirmed` keeps the
   engine's values; `corrected` writes the given `plate`, `country`, and
   `stateProvince` into `observedCredentialId`,
   `vehicleAncillaryIdentification` (item 1) and `detail`; `rejected`
   marks the read unusable for pairing and enforcement. `corrected`
   without a `plate`, or `plate`, `country`, or `stateProvince` sent
   with any other decision, is 422 `request-unprocessable`. On the first
   correction the server keeps the engine's values, as `AttributeRead`s
   with their confidences, in `detail.review.original`, and MUST NOT
   change them afterwards — a later correction replaces the current
   values, never the original. Every decision that changes the read sets
   `review.state`, `decidedTime`, and `decidedBy`, increments the
   Observation `version`, and publishes
   `apx.data.observation.updated.v1`; resending the decision and values
   the read already has is a no-op (200, no new version, no event).
   `If-Match` guards against a stale decision (409 `version-conflict`).
   The correction is per read: it happens before any Session exists, it
   changes no Session, and every Session the read feeds sees it (a
   Session's own plate is corrected through `PUT /v1/sessions/{id}/plate`,
   Part 17 §17.5). Without `apx.lpr:read` the 200 echoes only the plate
   values the caller supplied (Part 9 §9.6). A read with no review is
   `notRequired` or carries no `review`. The review queue itself
   (assignment, ordering, reviewers) stays implementation-private. Part
   19 §19.4 rule 6 refuses to issue a Violation while any of its evidence
   reads is `pending` or `rejected`, whatever the detection mode.
5. **Lane cameras.** A lane's LPR cameras are described on its APDS
   `VehicularAccess` by the Level B decoration
   `apds-ext:apx:lane-cameras@1.0` (`LaneCameras`). Per camera:
   `cameraId`, which MUST be unique within the Place and MUST equal
   `Image.cameraID` on that camera's reads (a write that would give two
   lanes of one Place the same `cameraId` is 422
   `request-unprocessable`); and `faces`: `inward`
   (looking into the facility, the way entering traffic travels) or
   `outward` (looking out of it, the way exiting traffic travels). Facing
   is relative to the facility, not to the lane's mode, so it holds on
   `reversible` lanes. Informative: a vehicle moving `away` from a camera
   travels the way the camera faces, and `toward` it the opposite way.

   | `faces` | `movement` | Vehicle is | Plate seen |
   |---|---|---|---|
   | `inward` | `away` | entering | rear |
   | `inward` | `toward` | exiting | front |
   | `outward` | `away` | exiting | rear |
   | `outward` | `toward` | entering | front |

   Most deployments read rear plates: entry-lane cameras face `inward`,
   exit-lane cameras `outward`. A reversible lane typically carries one
   camera each way, so a rear plate is read in either mode. The table
   says what the fields mean; it is not a rule APX applies.
6. **Reads, passages, and Sessions.** Each read is one event: a plate
   seen by one camera, with its `accessEvent`. The lane a vehicle used
   does not change the event — where entry and exit share an unseparated
   driveway, an entry on the exit lane is still an entry. The reads of
   one vehicle's passage, from one camera or several (for example one
   reading the front plate and one the rear, or several frames), share a
   `detail.captureGroup` and SHOULD carry the same `accessEvent`; which of
   them the platform prefers is implementation-defined. `LprRead` returns
   one row per Observation, and a consumer counting vehicles collapses
   them by `captureGroup`. A Session (APDS) is one complete visit, opened
   by an entry and closed by an exit, with its times taken from the
   reads' capture times (item 8); `LprRead.session` links each read to it,
   and `GET /v1/lpr/reads?session=` lists the reads behind a Session. How
   reads are paired into Sessions is implementation-defined. APX defines
   no notion of wrong-way travel: `VehicularAccess.accessType` says what
   a lane is for, and APX does not judge reads against it.
7. **Privacy.** `detail` splits in two. The **plate-bearing** members —
   `plate`, `alternateReads`, `plateCategory`, `plateBox`, `review`,
   and the vehicle attributes `make`, `model`, `color`, `bodyType`,
   `country`, `stateProvince` — are personal data under Part 9 §9.6 and
   appear only under `apx.lpr:*` (and the Part 17 candidate route); make,
   model, and colour are attributes of the read, not a vehicle registry.
   The **passage facts** — `accessEvent`, `movement`, `plateFace`,
   `frameReads`, `platesRead`, `captureGroup`, `speed`, `engine`, and
   since 0.18.0 `observationMethod` and `trusted` (item 9) — identify
   nobody and MUST also be served under `apx.data:read`,
   including on `apx.data.observation.created.v1` and `.updated.v1`
   delivered to a subscriber without `apx.lpr:read`, so a counting
   display or an arrival screen can tell an entry from an exit without
   learning the plate.
8. **Ingest mapping.** Engines report in their own formats; the LPR
   system maps them onto the Observation as follows.
   - **Identity.** The Observation `id` SHOULD be the engine's own read
     id when it is a UUID, so it is stable across re-sends; a re-send
     then receives `409 id-collision` (Part 12) and creates no second
     read, and the LPR system treats that as delivered.
   - **Time.** `observationStartTime` is the moment of capture. Engines
     buffer and re-send, so reads can arrive hours late; a Session's
     start and end MUST follow capture time, never arrival time.
   - **Location.** Without GPS, `location.observerLocation` is the
     camera's or lane's configured position — never a placeholder such
     as 0,0.
   - **Confidence.** Every confidence is on the 0–1 scale; an engine
     that reports 0–100 is scaled.
9. **How it was observed, and whether it is vouched for.** Since 0.18.0:
   - `detail.observationMethod` says how the observation was made:
     `video` (a camera, which is every LPR read), `loop`, `radar`,
     `ultrasonic`, `magnetic`, `infrared`, `manual` (a person entered
     it) or `other`. Absent means the producer did not say.
   - `detail.trusted` is the producing system's statement that it
     vouches for the observation as fact, so a consumer may act on it
     without a review of its own. It changes nothing in the review state
     of item 4a: a consumer MUST treat a read whose `review.state` is
     `pending` or `rejected` as not trusted, whatever `trusted` says.
     Absent means not stated.
   - **One confidence.** Where a single confidence is asked for, it is
     APDS `Confidence.overallConfidence`. The per-attribute confidences
     of item 1 add detail to it and never replace it, and APX adds no
     second overall score.
   Both members are passage facts under item 7: they identify nobody.

### 13.3b Retention and purge of reads (normative)

Part 9 §9.6 requires a published retention period for plate reads and
imagery and purge on schedule. On the APX surface a purge looks like
this, so "purged" and "never captured" stay distinguishable:

1. **Imagery purge.** When a read's imagery passes its retention, the
   server removes `imageLink` (and `PlateCandidate.plateImage` /
   `vehicleImage`) from the read and sets `purgedImagery: true`. The read
   itself survives until its own retention. A previously issued image
   link MAY answer 404 or 410; it MUST NOT return the image.
2. **Read purge.** When the read passes its retention, it disappears from
   every APX lookup (`/v1/lpr/reads`, `/v1/lpr/candidates`, resolution
   contexts) and the server emits the APDS entity's deletion on the Part 5
   change feed, so downstream copies can follow. A purged read is not
   tombstoned on the APX surface.

### 13.3c Images of a read (normative)

An engine may keep several stills of one read: the plate crop, a wider
crop around the plate, the overview, and the scene around the vehicle.
APDS `Observation.images[]` can carry them all, but APDS `ImageTypeEnum`
names only `overview` and `plate`.

1. `LprRead.images[]` lists every unpurged image of the read, each with
   its `id`, `imageType`, access-controlled `imageLink`, and `cameraId`.
   `imageLink` on the read stays the preferred still.
2. `imageType` is an APDS `ImageTypeEnum` value or one of `plateExtended`
   (a wider crop around the plate) and `context` (the scene around the
   vehicle, wider than the overview), carried as strings until APDS adds
   them (requested in `docs/apds-change-requests.md`). On the
   Observation, such images are listed with no `imageType`.
3. Servers SHOULD list every unpurged image on both the Observation and
   the `LprRead`. Access and purge follow Part 9 §9.6(2) and §13.3b; a
   purged image leaves the list.

## 13.4 Eventing — the analytics feed

APDS's native `EventTypeEnum` publishes entity lifecycle events for
Sessions, Places, Rates, Rights, and Organisations — but **not** for
payments or observations, the two highest-value streams for financial and
LPR analytics. APX closes both gaps (registry `apx-topics`):

- `apx.accounts.payment.recorded.v1` — published for every recorded
  payment, whether taken via `POST /v1/payments` or ingested from a lane
  device. Event `data` is the PaymentRecord. Implementations claiming
  `apx-accounts` MUST publish it. It is published on creation (declined
  attempts included) **and again on every change** to `paymentStatus`,
  `amount`, or `refundedAmount` (refund), always carrying the full current
  record; consumers key on `data.id` and keep the latest by event `time`,
  so a finance feed learns of every reversal without double-counting. A
  hold (§13.1a) is not published at creation: its first event is at
  capture, and voiding a hold publishes nothing.
- `apx.data.observation.created.v1` — published for every ingested
  Observation (LPR read, RFID hit, sensor event). Event `data` is the
  APDS Observation; `subject` references it. Implementations claiming
  `apx-lpr` MUST publish it; implementations serving `POST /observations`
  writes SHOULD publish it regardless.
- `apx.data.observation.updated.v1` — published whenever an ingested
  Observation changes — today, when the LPR system revises `accessEvent`
  through `PUT /v1/lpr/reads/{observation}/access-event` (§13.3a(4)),
  when a reviewer decides its plate through
  `PUT /v1/lpr/reads/{observation}/plate` (§13.3a(4a)), and on any other
  replacement an implementation supports, including native
  `PUT /observations/{id}` (Part 5). Event `data`
  is the APDS Observation as it now stands; `subject` and place binding
  are those of `observation.created.v1`. Implementations claiming
  `apx-lpr` MUST publish it; consumers key on the Observation id and keep
  the highest `version`.

**The full-fidelity export recipe (informative).** An analytics platform
that wants *everything* about a location combines three mechanisms, all
already normative: (1) bulk/exactly-once history via the Part 5 change
feed (`mode=change&cursor=…`) on every native route — sessions, rates,
rights, observations — and on the APX resource lists of Part 5 §5.2
rule 8 (payments, commands, alerts, violations, and the rest); (2)
real-time push via one Part 8 subscription mixing APDS EventTypeEnum
topics with the APX topics above plus
`apx.data.occupancy.v1`, alert, and command topics; (3) point-in-time
convenience reads (occupancy §5.5, lane inquiry §6.2). Nothing about a
place that APX models is unreachable by feed.

## 13.5 Site binding on aggregating implementations (normative)

Payments, accounts, and LPR reads must remain attributable and isolated
per location when one endpoint fronts many places (Part 8 §8.5, Part 9
§9.3):

1. `PaymentRecord.place` and `LprRead.place` are REQUIRED — every payment
   and plate read names the HierarchyElement it belongs to, in API
   responses and in event payloads alike. `Account.places` SHOULD be
   populated where accounts are place-scoped.
2. **Grant enforcement on place-less lookups.** `GET /v1/accounts`,
   `GET /v1/payments`, and `GET /v1/lpr/reads` need no place parameter,
   but their results MUST be constrained to records whose place binding
   (or, for accounts, any of whose `places`) falls inside the caller's
   `apx_places` grant. A credential granted one garage searching by
   name, plate, or truncated card MUST NOT see records from any other
   location. The scope check alone is NOT sufficient authorization for
   these routes. Under an absent or empty grant these lookups return
   `200` with an empty `data` array, never 403 (Part 9 §9.3a(3)); a
   lookup by id (`GET /v1/accounts/{id}`, `GET /v1/payment-links/{id}`)
   of a record at an ungranted place is `403 insufficient-grant`
   (§9.3a(1)).
3. `GET /v1/accounts` and `GET /v1/payments` declare an optional `place`
   query parameter (comma-separated HierarchyElement ids,
   subtree-inclusive) that narrows results below the grant, the pattern
   established by `/v1/reservations/recent` (Part 14 §14.1a). A `place`
   outside the grant is `403 insufficient-grant`. Implementations that do
   not implement narrowing MAY ignore it.
4. **LPR lookups outside the grant** (Part 9 §9.3a). `GET /v1/lpr/reads`
   declares the item 3 `place` parameter (the HierarchyElement and its
   subtree). A lookup keyed by a value — `plate`, `ticket`, or an
   `observation` id — returns only in-grant reads and is never 403 on
   the key's account: under an empty grant it is an empty 200, so the
   answer never confirms that a plate was seen somewhere the caller may
   not look. A lookup that names an entity outside the grant —
   `place=` or `session=` on the reads, `lane=` or `session=` on
   `/v1/lpr/candidates` — is 403 `insufficient-grant`.

## 13.6 PaymentRecord ↔ APDS Payment mapping (normative)

APDS 4.1 defines `Payment` — a settled-payment *record* embedded in the
rights/session model, requiring `serviceProvider` and `paymentLines[]`.
APX's `PaymentRecord` is not a parallel definition of that concept but the
*action record* of taking a payment: addressable, idempotent, and able to
represent outcomes APDS's Payment cannot (declined, reversed). The two
relate field-by-field:

| APX `PaymentRecord` | APDS `Payment` | Note |
|---|---|---|
| `id` / `version` | `VersionedIdentity` (allOf) | same identity shape |
| `transactionID` | `transactionID` | identical meaning |
| `dateCollected` | `dateCollected` | identical (`dateAuthorised` has no APX field; authorization time is the record's creation) |
| `amount` | `paymentLines[].value` summed (`paymentType: payment` lines) | APX carries the total; the itemization, when the implementation records one, rides `apds-ext:apx:payment-detail@1.0` `lines` (§13.6a) as APDS `PaymentLine`s |
| `extensions["apds-ext:apx:payment-detail@1.0"].rateSold` | `extensions["apds-ext:apx:payment-detail@1.0"].rateSold` | the same decoration on both; on `Payment` it never carries `lines` (§13.6a) |
| `meansOfPayment` | — | APDS vocabulary (`MeansOfPaymentEnum`, which APDS uses for the means a place accepts), APX-only member: APDS `Payment` has no per-payment means |
| `channel` | — | APX-only (where the payment was captured; PCI-safe) |
| `paymentStatus` | — | APX-only; APDS Payment records only collected payments — `approved` with `captureStatus` `captured` (or absent) is the only state that maps |
| `captureStatus`, `captureLater` | — | APX-only (§13.1a); a hold (`captureStatus: authorized`) is not materialized until it is captured |
| `refundedAmount` | — | APX-only lifecycle member (§13.1a); APDS `PaymentTypeEnum` has no refund value, so a partial refund is visible only on the APX surface |
| `account` | `idCode` / RightHolder linkage | correlation, not identity |
| `place` | — | APX-only site binding (§13.5) |
| `ticketNumber`, `cardLast4`, `postings` | — | APX-only call-center/AR surface |
| — | `serviceProvider` | APDS-required; populated by the implementation when materializing |

**Materialization rule:** an implementation that persists APDS `Payment`
entities MUST materialize every `approved`, captured PaymentRecord (a hold
only once it is captured) as (or bind it
to) a native `Payment` with a `paymentLines` entry of `paymentType:
payment` and `value` = `amount`, so plain APDS consumers see the money
without speaking APX. A record itemized with
`apds-ext:apx:payment-detail@1.0` `lines` (§13.6a) is materialized with
those lines as its `paymentLines`, unchanged (same `id`s), in place of the
single line; its `rateSold` is copied to the same decoration on the native
`Payment`, which carries no `lines`. Declined and reversed records exist only on the APX
surface — APDS has no vocabulary for them, which is precisely the gap
`PaymentRecord` fills.

## 13.6a Payment detail (normative)

`PaymentRecord.amount` is the total. Revenue reports, the rate-deck price
check, and fee reconciliation need what the total is made of and what
was sold. APDS already has the itemization shape — `Payment.paymentLines[]`,
each a `PaymentLine` with a `paymentType` (`payment | validation`), a
`value`, and an `idCode` that APDS leaves as a bilateral cost code — but no
shared vocabulary for `idCode` and no member for the rate sold. The Level
B decoration `apds-ext:apx:payment-detail@1.0` (`PaymentDetail`) adds
both, on a `PaymentRecord` and on the materialized APDS `Payment`, without
re-shaping anything APDS defines:

1. `lines[]` — the itemization, as APDS `PaymentLine`s (by `$ref`; each
   has the `id` and `version` of `VersionedIdentity`). A line's code is
   its `idCode`: a definedValue of `apx-payment-line-codes` (Part 11:
   `base`, `convenienceFee`, `serviceFee`, `tax`, `discount`,
   `validation`, `idle`, `energy`) or an implementer code (Part 11
   §11.1). The code fixes the APDS `paymentType`:
   - a `validation` line is `paymentType: validation`; its `value` is the
     amount the validation offset (a positive value), which is not money
     collected. It MAY carry the validation's identifier (Part 20) in
     `identifierId`;
   - every other line is `paymentType: payment`. A `discount` is a
     reduction in the price and carries a negative `value`. When a
     validation covers part of the charge, `base` is the part paid in
     money and the `validation` line carries the rest.
   A line coded `validation` with `paymentType: payment`, or a line of
   another registry code with `paymentType: validation`, is `422
   request-unprocessable`.
2. `rateSold` — the rate the seller sold, as the seller names it (`id`,
   `name`), the APDS `RateTable` at the version applied when the deck is
   the source, the `product` (`standard | pass | other`), and the
   `class` (`standard | validation | discount | zeroed | other`).
3. **Lines sum to the total.** On a `PaymentRecord`, the `currencyValue`s
   of the `paymentType: payment` lines MUST sum to `amount`, in the same
   `currencyType`. A `POST /v1/payments` whose lines do not is `422
   request-unprocessable`, checked before the payment layer is asked:
   nothing is charged and no record is created.
4. **One store.** `lines` appears only on a `PaymentRecord`. On a native
   `Payment` the itemization is the Payment's own `paymentLines`, and the
   decoration there carries `rateSold` and MUST NOT carry `lines`; a
   materialized record's lines become those `paymentLines` unchanged
   (§13.6). The same lines are never stored twice (Part 0 §0.2).
5. **The lines describe the sale.** Refunds, captures, and voids do not
   rewrite them: `refundedAmount` (§13.1a) records what was given back. A
   server that accepts the decoration on `POST /v1/payments` returns it
   unchanged on the record, in `GET /v1/payments` and
   `POST /v1/payments:search`, and in `apx.accounts.payment.recorded.v1`
   events.
6. **No inferred lines.** Implementations SHOULD decorate every
   `PaymentRecord` they can itemize, and MUST NOT invent lines they do
   not know. An undecorated record, or one without a fee line, means the
   itemization is unknown, not that there is none: a client MUST NOT
   infer a fee of zero from an absent line, and a server MUST NOT add a
   zero-value line it was not given.

```json
"extensions": {
  "apds-ext:apx:payment-detail@1.0": {
    "rateSold": { "id": "evening-flat", "name": "Evening Flat Rate", "product": "standard", "class": "validation" },
    "lines": [
      { "id": "e1000000-0000-4000-8000-000000000101", "version": 1, "paymentType": "payment", "idCode": "base",
        "value": { "currencyType": "USD", "currencyValue": 9.00 } },
      { "id": "e1000000-0000-4000-8000-000000000102", "version": 1, "paymentType": "payment", "idCode": "convenienceFee",
        "value": { "currencyType": "USD", "currencyValue": 0.75 } },
      { "id": "e1000000-0000-4000-8000-000000000103", "version": 1, "paymentType": "validation", "idCode": "validation",
        "value": { "currencyType": "USD", "currencyValue": 3.00 } }
    ]
  }
}
```

Here `amount` is USD 9.75: the $12.00 evening rate, $3.00 of it validated,
plus the $0.75 app fee.

APDS impact: none. The registry gives a shared meaning to a member APDS
leaves bilateral, and the decoration sits in the extension container plain
APDS consumers ignore (declared on `Payment` by the data overlay, APX
erratum 010). A shared code list for `PaymentLine.idCode` and a rate-sold
member on `Payment` are offered to APDS as suggestions
(`docs/apds-change-requests.md`, Part B); if APDS adopts them, the APDS
form wins (Part 3 §3.3(8)).
