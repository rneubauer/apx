# ADR-0021: One device model, with types, capabilities and messages

## Status

Accepted. Supersedes in part [ADR 0011](0011-apds-equipment-types-only.md) (APX now has a device-type registry)
and [ADR 0014](0014-site-configuration.md) (an optional network address is allowed).

## Date

2026-12-07; in the CHANGELOG under [Unreleased], for 0.18.0

## Context

Until 0.17.0 APX described a device in two halves: what it is, as the Part 26 equipment detail with a fixed list
of 30 roles, and how it is, as the Part 6 device status. There was no device type, no statement of what a device
can do, no way to refuse a command a device cannot perform, and no history, counters or message query. Device
work in the parking data community is settling on one shape: a device with a type from an editable list,
capabilities, commands per capability, event, status, metric and query messages, and parent and child devices.
The project owner decided on 2026-12-07 that APX accommodates that shape rather than asking others to adopt its
own, and that the first release includes every device type APX needs.

ADR 0011 had ruled out an APX device-type registry, and ADR 0014 had ruled out IP addresses.

## Decision

- **One Device.** `GET /v1/devices/{id}` returns a `Device`: the `DeviceStatus` members, unchanged and still
  required, joined with a `DeviceDescription`. The description is also the decoration `apds-ext:apx:device@1.0`
  on the APDS SupplementalEquipment. The APDS element stays the identity, and `equipmentType` is still written.
- **Device types.** New registry `apx-device-types`: the community's list plus `ticketDispenser`, `exitVerifier`,
  `turnstile`, `cashierBooth`, `paymentTerminal`, `laneController`, `facilityServer`, `videoRecorder` and
  `videoGateway`, so every `apx-equipment-roles` value maps onto exactly one type. `custom` with a namespaced
  `customType` covers the rest; common custom types are added later.
- **Capabilities and commands.** New registry `apx-device-capabilities`. Each command type needs one capability.
  A device that declares `capabilities` without it refuses the command with `422 capability-not-supported`; a
  device without the member is not checked. Six new command types: `closeGate`, `issueTicket`, `captureImage`,
  `openAudioChannel`, `activateLight`, `activateCharger`.
- **Messages.** `DeviceStatusPeriod` at `/history`, `DeviceMetric` at `/metrics` (registry `apx-device-metrics`),
  `DeviceMessage` at `/messages`, as the optional feature `deviceMessages`. Events and alerts about a device name
  it and their `messageType`. No new topic.
- **Relations and ownership.** `parentDevice` and `childDevices` (EV connectors are child devices with
  `connectorIndex`), `owner`, `maintainer`, `operatingTimes`, `altDeviceIds`, `accessMethod` and `credentialRef`.
- **Network address.** An optional `networkAddress`, for private, trusted exchanges only, that never carries a
  credential. This reverses ADR 0014's "no IP addresses" for this one member.
- **Links and reads.** Commands and messages may link a Session, Credential, AssignedRight and Observation.
  Reads gain `trusted` and `observationMethod`; the single confidence stays APDS `overallConfidence`.
- **Deprecations.** `EquipmentDetail` (`apds-ext:apx:equipment-detail@1.0`), `role`, `builtInto`, and the
  `external-ids` decoration on a device. They keep working with the same values for the Part 3 §3.2 window and
  are removed no sooner than `/v2`.

## Consequences

- Additive within `/v1`: the breaking-change gate reports nothing. A 0.17 client reads a `Device` unchanged.
- Implementations that served the equipment detail keep serving it; new ones should serve the device decoration
  and the `Device`.
- A server that shares network addresses carries a new responsibility: only where the owner agreed, never with a
  credential (Part 9 §9.7).
- The DATEX II alignment of the same model is a separate change.

## References

- Part 6 §6.1, §6.1a, §6.1c, §6.4, §6.4a, §6.9, §6.10; Part 26 §26.1, §26.3, §26.6; Part 13 §13.3a(9);
  Part 3 §3.2; Part 12 (`capability-not-supported`); Annex A APX-CTL-19 to 22, APX-LPR-12, APX-SCF-14
- Design note: `docs/planning/proposals/APX-device-model-2026-12-07.md`
- CHANGELOG [Unreleased] (0.18.0)
