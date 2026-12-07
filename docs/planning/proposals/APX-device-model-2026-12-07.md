---
title: Design note: the APX device model (0.18.0, part A)
audience: staff
product: APX
status: current
reviewed: 2026-12-07
source: Scope approved by Rick Neubauer (project owner and architect) on 2026-12-07; built on branch feat/0.18-device-model
---

# Design note: the APX device model (0.18.0, part A)

- **Status:** Scope approved 2026-12-07 by Rick Neubauer. Built on `feat/0.18-device-model` for the next edition
  after 0.17.0. Decision record: [ADR 0021](../../decisions/0021-device-model.md).
- **Checked against:** `rneubauer/apx` main, edition **0.17.0**.
- **Not in this note:** the DATEX II alignment (UML model, extension levels, naming audit, multilingual names,
  status and fault mapping, exchange check). That is part B and is built separately.

## Why

Before 0.18.0 APX split a device in two: what it is (Part 26 equipment detail, with a fixed list of 30 roles) and
how it is right now (Part 6 device status). There was no device type, no statement of what a device can do, no
way to tell a command from one a device cannot perform, no state history, no counters, and no single place to ask
"what has this device said". Device work in the parking data community is converging on one shape: a device with
a type from an editable list, capabilities, commands per capability, event, status, metric and query messages,
and parent and child devices. APX adopts that shape rather than asking others to adopt its own split.

## What changes

| # | Change | Where |
|---|---|---|
| A1 | One `Device` at `GET /v1/devices` and `/v1/devices/{id}`: the 0.17 status members, unchanged, joined with a `DeviceDescription`. The description is also the decoration `apds-ext:apx:device@1.0`, beside the deprecated `equipment-detail`. | Part 6 §6.9 rule 1 |
| A2 | `deviceType` from the new, editable `apx-device-types` (25 types). Every one of the 30 roles maps onto exactly one type; `role` stays as a deprecated sub-type. `custom` plus `customType` (`<vendor-ns>:<name>`) for anything missing. | §6.9 rule 2 |
| A3 | Typed attribute blocks: `cameraAttributes` (the existing camera decoration, plus `illumination` and `powerSource`), `intercomAttributes`, `barrierGateAttributes`, `displayAttributes`, `evChargerAttributes`. | §6.9 rule 3 |
| A4 | `capabilities[]` from the new `apx-device-capabilities` (21 entries), or `<vendor-ns>:<name>`. | §6.9 rule 5 |
| A5 | Each command type needs one capability. A device that declares `capabilities` without it refuses the command with the new problem type `422 capability-not-supported`. Six new command types: `closeGate`, `issueTicket`, `captureImage`, `openAudioChannel`, `activateLight`, `activateCharger` (minutes or kWh). | §6.1, §6.9 rule 5 |
| A6 | `DeviceStatusPeriod` (`start`, `end`) at `/history`; `DeviceMetric` (name, value, unit, period) at `/metrics`, names from the new `apx-device-metrics`; `DeviceMessage` at `/messages?type=&from=&to=`. Optional feature `deviceMessages`. Events about a device carry `device` and `messageType`; alerts carry `messageType: event`. No new topic. | §6.4a |
| A7 | `parentDevice` and `childDevices`; `builtInto` deprecated. EV connectors are child devices with `connectorIndex`. | §6.9 rule 4 |
| A8 | `altDeviceIds` on the device; `external-ids` on a device deprecated (places and lanes keep it). Both resolve. | §6.9 rule 7, Part 26 §26.6 |
| A9, A10 | `owner`, `maintainer`, `operatingTimes` (APDS `OperatingTime`). | §6.9 rule 7 |
| A11 | Per-device discovery: `acceptedCommands` on the Device, narrowed to the caller. | §6.9 rule 6 |
| A12 | `accessMethod` and `credentialRef`. Never a secret. | §6.9 rule 7, Part 9 §9.7 |
| A13 | Optional `networkAddress`, for private, trusted exchanges only, never with a credential. Reverses the 0.15 "no IP" rule for this member only. | §6.9 rule 8, Part 26 §26.1 rule 8 |
| A14 | `session`, `credential`, `assignedRight`, `observation` links on commands and device messages. | §6.1c |
| A15 | `trusted` and `observationMethod` on the read decoration; the single confidence stays APDS `overallConfidence`. | Part 13 §13.3a(9) |

## Compatibility

Everything is additive within `/v1`:

- No path, schema or member is removed or retyped. `oasdiff breaking` against main reports nothing.
- The device routes keep returning every `DeviceStatus` member at the top level with the same required list, so a
  0.17 client reads a `Device` unchanged. (An `allOf` over `DeviceStatus` was tried first; oasdiff reads that as
  removing the required members, so the status members are repeated at the top level of `Device`.)
- Deprecated, with the replacement named in each description: `EquipmentDetail`, `role`, `builtInto`, and
  `external-ids` on a device. Part 3 §3.2 now lists the deprecations in force. Removal waits for `/v2`.
- The capability check applies only to a device that declares `capabilities`. A device without the member, a lane
  or place target, and a vendor command type are not checked, so every 0.17 exchange behaves as before.

## Judgement calls

1. **Type list.** The working list plus nine types needed so every role maps cleanly: `ticketDispenser`,
   `exitVerifier`, `turnstile`, `cashierBooth`, `paymentTerminal`, `laneController`, `facilityServer`,
   `videoRecorder`, `videoGateway`. Several roles share a type: the four vehicle barriers are `barrierGate`;
   `intercom`, `analogDialer` and `emergencyPhone` are `intercom`; `countSign` and `laneSignal` are `digitalSign`;
   `laneDisplay` is `display`; `other` is `custom`.
2. **Where the mappings live.** Registry entries allow only `definedValue`, `entryDescription` and `entryIndex`, and
   existing entries must not change, so the role-to-type and command-to-capability mappings are written in the new
   registries' entry descriptions ("Roles: …", "Commands: …") and as tables in Part 6 §6.9. The simulator reads
   them from the registry text, so there is one source.
3. **`networkAddress` on the description, not in each type block.** One member covers every type, cameras
   included. It is a string with a pattern that refuses user information.
4. **One feature for the three message routes** (`deviceMessages`) rather than three.
5. **Metrics and status periods use `start` and `end`**, not APDS `Period`, whose recurrence members do not fit a
   counted interval.
6. **No new event topics.** Status changes already have `apx.control.device.state.v1`; metrics and logs are pulled.
7. **`maintainer`** is the new name in the description; `EquipmentDetail.serviceProvider` is not separately
   deprecated, since its whole decoration is.
8. **`external-ids` is not marked `deprecated` in the schema**, because places and lanes keep it; the deprecation
   for devices is in prose and descriptions.
9. **`trusted` does not override review.** A consumer treats a read in `pending` or `rejected` review as not
   trusted; the server does not refuse the combination.

## Follow-ups

- Part B (DATEX II alignment), including multilingual device names and the status and fault mapping.
- Vetting scenarios for APX-LPR-12, with the other uncited LPR rows.
- Whether any of the device model belongs in the APDS submission's annex of extensions available for later
  adoption.
