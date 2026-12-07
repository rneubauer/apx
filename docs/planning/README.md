---
title: APX planning documents
audience: staff
product: APX
status: current
reviewed: 2026-11-16
source: Index of docs/planning/
---

# APX planning documents

Plans, proposals, design notes and the record of decisions that brought APX to where it is. Nothing here is
normative: the written standard is in [`docs/standard/`](../standard/README.md) and the OpenAPI source, and lasting
design decisions are in [`docs/decisions/`](../decisions/README.md).

This repository is public, so this folder holds only planning about the open standard. Planning about Umojo's own
products, customers and go-to-market is kept privately.

| Document | What it is | Date | Status |
|---|---|---|---|
| [proposals/APX-provider-registry-2026-11-08.md](proposals/APX-provider-registry-2026-11-08.md) | Design note for the provider registry: required registration, keying by provider, installation and local id | 2026-11-08 | Current (implemented in #60) |
| [proposals/APX-apds-minimal-ask-2026-11-13.md](proposals/APX-apds-minimal-ask-2026-11-13.md) | Design note for making the request to APDS minimal: corrections plus five equipment values | 2026-11-13 | Current (implemented in #62) |
| [proposals/APX-device-model-2026-12-07.md](proposals/APX-device-model-2026-12-07.md) | Design note for the 0.18 device model: device types, capabilities, messages, parent and child devices, deprecations | 2026-12-07 | Current (branch feat/0.18-device-model) |
| [proposals/APX-datex-alignment-2026-12-07.md](proposals/APX-datex-alignment-2026-12-07.md) | Design note for the 0.18 DATEX II alignment: extension levels, naming audit, extensible enumerations, identity, multilingual text, the UML model (XMI), status and fault, exchange | 2026-12-07 | Current (branch feat/0.18-datex-alignment) |
| [plans/docs-backlog.md](plans/docs-backlog.md) | The documentation backlog against the lab documentation standard | 2026-11-03 | Current |
| [decisions-and-discussions/2026-10-to-11-decisions.md](decisions-and-discussions/2026-10-to-11-decisions.md) | What was asked and decided, October to November 2026 | 2026-11-16 | Current |

New plans, proposals and design notes go straight into this folder, under `proposals/`, `plans/`, `requirements/`,
`research/` or `decisions-and-discussions/`.
