---
title: "Design note: aligning APX's data elements with DATEX II (0.18.0, part B)"
audience: staff
product: APX
status: current
reviewed: 2026-12-07
source: Scope approved by Rick Neubauer (project owner and architect) on 2026-12-07; built on branch feat/0.18-datex-alignment, on top of feat/0.18-device-model
---

# Design note: aligning APX's data elements with DATEX II (0.18.0, part B)

- **Status:** Scope approved 2026-12-07 by Rick Neubauer. Built on `feat/0.18-datex-alignment`, which sits on part A
  (`feat/0.18-device-model`). Decision record: [ADR 0022](../../decisions/0022-datex-alignment.md).
- **Checked against:** part A at `origin/feat/0.18-device-model`, edition 0.17.0 plus the device model.
- **Reviewer for the DATEX II side:** Mike Drow, if he agrees (Rick will ask). The open questions at the end are for
  Rick and Mike.

## Why

DATEX II (the CEN 16157 series) chose APDS as the core of its parking model. For APX's data elements to join that
family they must follow DATEX II's modelling rules: the extension levels, the naming rules, extensible enumerations,
identity and versions, multilingual text, and a UML model kept in Enterprise Architect. This note records what APX
now does for each rule, what was sourced and what was inferred, and what is left for a decision.

## Sources

The CEN texts are paid. Everything below comes from public material; where a point is inferred rather than quoted,
the note says so.

| # | Source | Used for |
|---|---|---|
| S1 | DATEX II modelling methodology, the public text of EN 16157-1: <https://docs.datex2.eu/levels/expert/modellingmethodology/> | Levels A, B and C; the `D2LevelBExtension` stereotype; the Level B container limit; `extensionName` and `extensionVersion`; naming rules; `_extended` and `_extendedValue`; the UML profile (`D2Class`, `D2Identifiable`, `D2VersionedIdentifiable`, `D2ModelRoot`, `D2Enumeration`, `D2Datatype`, `D2Attribute`, `D2Relation`, `D2Package`); `Reference` and `VersionedReference` |
| S2 | Free preview of SIST EN 16157-1:2019: <https://cdn.standards.iteh.ai/samples/62523/86e0f1df9d3f4538b6b109b34abe63ac/SIST-EN-16157-1-2019.pdf> | That S1 matches the standard's clauses (§6.3 naming, clause 8 extension rules) |
| S3 | DATEX II extension guide: <https://docs.datex2.eu/levels/expert/extensionguide/> and <https://docs.datex2.eu/v3.4/extensions/index.html> | Level C is "not inferior" to Level B; extensions exchanged as XMI |
| S4 | DATEX II modellers' page: <https://docs.datex2.eu/v3.4/modellers/> | Singular class names; no redundant endings (Data, Record, Information, Related); the `Enum` suffix is precedent, not a rule |
| S5 | DATEX II model downloads (v3.7): <https://docs.datex2.eu/downloads/modelv37/> | The model is kept in Enterprise Architect (`.qea`) and modules ship as XMI for import |
| S6 | DATEX II profiling guide: <https://docs.datex2.eu/levels/expert/profilingguide/> | A profile only restricts; the Webtool writes XMI for Enterprise Architect |
| S7 | CEN/TS 16157-15:2026, JSON Schema mapping (BSI listing): <https://knowledge.bsigroup.com/products/intelligent-transport-systems-datex-ii-data-exchange-specifications-for-traffic-management-and-information-json-schema-mapping> | Schemas are generated from the UML model, now also as JSON Schema 2020-12 |
| S8 | CEN/TS 16157-13:2025, Status, fault and quality requirements (BSI listing): <https://knowledge.bsigroup.com/products/intelligent-transport-systems-datex-ii-data-exchange-specifications-for-traffic-management-and-information-status-fault-and-quality-requirements> | Title and scope only |
| S9 | DATEX II fault and status namespace: <https://docs.datex2.eu/levels/mastering/faultstatus/> | DevicePublication, StatusPublication, FaultPublication; DeviceFault with a fault type |
| S10 | DATEX II v3.7 schemas, as copied in a public third-party repository (for example `DATEXII_3_Common.xsd` in <https://github.com/tmfg/digitraffic-road>) | `MultilingualString` with `lang`; the Common `Fault`; `EquipmentOrSystemFaultTypeEnum`. Third-party copy: to be confirmed against the official download |
| S11 | DATEX II Exchange 2020: <https://docs.datex2.eu/exchange-2020/rationale/> and <https://docs.datex2.eu/exchange-2020/annex/> | The exchange patterns (B8) |
| S12 | CEN/TS 16157-9:2020 (BSI listing): <https://knowledge.bsigroup.com/products/intelligent-transport-systems-datex-ii-data-exchange-specifications-for-traffic-management-and-information-traffic-signal-management-publications-dedicated-to-the-urban-environment> | That Part 9 is traffic signals, not exchange |
| S13 | DATEX II and APDS: <https://datex2.eu/2020/10/06/datex-ii-has-chosen-apds-as-core-for-its-parkingdata-standard/> | DATEX II puts APDS at the core of its parking model |

**Two corrections to the plan.** The plan named CEN/TS 16157-9 as the exchange part. Part 9 is "Traffic signal
management publications dedicated to the urban environment" (S12); DATEX II exchange is CEN/ISO TS 19468 (platform
independent) and ISO/TS 14827-4 (platform specific) (S11). And the root stereotype is `D2ModelRoot`, not
`D2ModelBase` (S1).

## What changes

| # | Rule | Change in APX | Where |
|---|---|---|---|
| B2 | Extension levels A, B, C (S1) | Every class, member, enumeration and code list has a level. The rules live in one module, `tools/apx-docs/levels.mjs`; the few exceptions are in `spec/uml/datex-alignment.yaml` with reasons. Every enumeration in `spec/proposals/` now states its `level` (classes already did). Both Data Dictionaries show a Level column; the UML model tags each element. The decoration `apds-ext:apx:device@1.0` is now bound in the `Extensions` schema like every other decoration (part A described it but did not bind it). | Part 10 §10.3 |
| B3 | Naming (S1, S2, S4) | Audit of every class, member, enumeration and literal, in `spec/uml/datex-audit.md` §2. No name APX owns breaks a "shall" rule, so **nothing is renamed**. `npm test` now fails if a new name breaks one. | Part 10 §10.5 |
| B4 | Extensible enumerations (S1) | Each registry maps onto the DATEX II extensible enumeration: entries are the literals, an implementer's own list plays the part of `_extended` with `_extendedValue`. Table of all 28 registries with their enumeration names. | Part 11 §11.5 |
| B5 | Identity and versions (S1) | Audit in `datex-audit.md` §4. One additive gap fixed: `Device` gains an optional read-only `version`, the version of its APDS element, so a Device can be the target of a VersionedReference. | Part 10 §10.4, Part 6 §6.9 rule 1 |
| B6 | Multilingual text (S10) | Audit in `datex-audit.md` §5. Rule for new members: names and labels use APDS `MultilingualString`. No existing member changes type. | Part 10 §10.4 |
| B1 | UML model in Enterprise Architect (S5, S6, S7) | New generator `tools/build-uml.mjs` writes `spec/uml/apx-data-elements.xmi` (XMI 2.1) with packages, classes, attributes with types and multiplicities, enumerations and literals, associations, and generalizations to APDS classes as references. `npm run uml:build`; `npm run uml:check` is in `npm test` and CI. | Part 10 §10.6, `spec/uml/README.md` |
| B7 | Status and fault (S8, S9, S10) | Mapping table below only. No spec change. | This note |
| B8 | Exchange (S11) | Short comparison below only. No spec change. | This note |

### B2: how the levels fall

| Level | What it covers in APX | Count today |
|---|---|---|
| A | APDS 4.1 classes, datatypes and enumerations used as published | 204 APDS elements |
| B | The 17 decorations bound in `Extensions`, the classes they alone use (device attribute blocks, `AttributeRead`, `SessionClosure`, `SessionReadBinding`), `EquipmentRecord` (specialises SupplementalEquipment), the `Extensions` container and `CodeListValue`; 12 registries | 27 classes |
| C | Every other APX class: resources, requests, responses and their parts; 16 registries | 135 classes |

In `spec/proposals/`, 103 elements are Level B and 24 Level C. The Level C ones are the classes and enumerations of the
two new domains, Enforcement and Operations, as before.

### B3: naming audit summary

- **Shall rules** (S1, S2): UpperCamelCase for classes, datatypes, enumerations and packages; lowerCamelCase for
  attributes and association ends; letters and digits only; an acronym capitalised as a word.
  - Names APX owns that break one: **none**. Renamed with an alias: **none**.
  - Two names break the acronym rule but are APDS 4.1's own spelling, which APX keeps under the APDS-first rule:
    `transactionID` (APX `PaymentRecord`, from APDS `Payment`) and `rateTableID` (from APDS `RateTable`). For a
    gentle suggestion to APDS rather than an APX rename.
- **Should rules** (S1, S4), left for decision, every one listed in `datex-audit.md` §2:
  - acronyms (28 names, such as `LprRead`, `UiLaunch`, `evseId`, `maxPowerKw`, `macAddresses`);
  - plural class names (14, such as `BarrierGateAttributes`, `ExternalIdentifiers`, `SubscriptionFilters`);
  - the redundant ending `Record` (7, such as `PaymentRecord`, `CredentialRecord`, `DisplayRecord`).
- **Inferred convention:** literals in lowerCamelCase. Kept on purpose: `HS256` (a JOSE identifier), topic names and
  conformance class identifiers (their form is set by Parts 8 and 3). Left for decision: the 16 UI surface names
  (`session.detail` and so on).
- **Unnamed elements:** the OpenAPI has 142 inline enumerations and many inline structures without a name. The UML
  model names them from owner and path (`DeviceStatusConsumablesKindEnum`). Naming them in the OpenAPI changes no
  wire format; left for decision.

Why nothing was renamed: the brief allowed a rename only where a sourced rule clearly requires it. The only "shall"
findings are APDS's own names, where APX's prime directive (APDS first) points the other way. Every "should" finding
would rename a member implementers already use, for a rule that is advice; that is a choice for Rick and Mike.

### B5 and B6: what was fixed and what was not

- **Fixed:** `Device.version` (optional, read-only). The Device's `id` is its APDS element's id; the element is
  versioned in APDS, so the Device can now say which version it describes.
- **Not fixed, for decision:**
  - Eight classes carry an `id` but no `version` (for example `EventEnvelope`, `PaymentRecord`, `AccessEvent`,
    `CameraView`). They are records written once, which DATEX II allows as `D2Identifiable`; the question is only
    whether any of them changes after it is written.
  - APX links with APDS `Reference`, which has no version; DATEX II and APDS both offer `VersionedReference`.
    Part 10 §10.4 now says new members that must name a version use it.
  - Six names or labels are plain strings: `ValidationProvider.name`, `ValidationProgram.name`,
    `EnforcementPolicy.name`, `PlateList.name`, `RatePolicy.displayName` and `PaymentDetail.rateSold.name`.
    A multilingual form would have to be a new member beside each, which Part 10 §10.2 discourages
    (no parallel constructs), or wait for `/v2`. Notes, device text and people's own names stay strings.

### B1: the UML model

- **Form.** XMI 2.1 with the OMG UML 2.1 namespaces, stereotypes applied as `thecustomprofile` elements and ids in the
  `EAID_`/`EAPK_` form, as Enterprise Architect writes them. Ids are derived from each element's path, so a rebuild is
  stable and a diff shows only real changes.
- **Content.** 49 packages, 382 classes, 256 enumerations, 27 datatypes and about 2,200 attributes and association
  ends. The run checks that the file is well-formed XML, that every APX class and enumeration, every code list and
  every proposed class and enumeration is in it, and that every id it refers to exists.
- **Direction.** The plan says the UML becomes the source of the data elements, as in DATEX II. For 0.18.0 the UML is
  generated from the OpenAPI, which stays normative (Part 0 §0.5). Turning the direction round needs Enterprise
  Architect in the loop and is an open question below.
- **Not yet confirmed:** the Enterprise Architect import. Someone with a licence needs to try it (`spec/uml/README.md`).

### B7: device states against the public status and fault concepts

CEN/TS 16157-13 is not public, so none of its names are used. The table maps APX `deviceState` values (registry
`apx-device-states`) onto the concepts the public DATEX II material describes: a device, its status, and faults with
a fault type (S9), and the v3.7 enumeration `EquipmentOrSystemFaultTypeEnum` (S10). **Every row is to be checked
against CEN/TS 16157-13.**

| APX `deviceState` | Meaning in APX | Public DATEX II concept | Note |
|---|---|---|---|
| `available` | Working and ready | Status: in operation, no fault | To be checked against CEN/TS 16157-13 |
| `occupied` | Working and serving a vehicle or transaction | Status: in operation, no fault | No public fault concept; APX-specific use state. To be checked against CEN/TS 16157-13 |
| `inoperative` | Not operating, planned (maintenance, closed hours) | Status: not in operation, planned | To be checked against CEN/TS 16157-13 |
| `outOfService` | Taken out of service by the operator | Fault type `outOfService` (S10) | Same word; DATEX II uses it as a fault type. To be checked against CEN/TS 16157-13 |
| `fault` | Reports an error | A `DeviceFault` with a fault type (S9); `notWorking`, `workingIncorrectly` or `workingIntermittently` (S10) | APX `fault.code` and `fault.displayText` are the device's own code and text, not a fault type. To be checked against CEN/TS 16157-13 |
| `unknown` | Cannot be determined | No public equivalent found; a quality concept is named in the title of Part 13 (S8) | To be checked against CEN/TS 16157-13 |

`DeviceStatus.fault.since` and `lastCommunication` sit near the Common `Fault.faultLastUpdateTime` (S10).
`maintenanceMode` and the consumable levels have no public counterpart found.

### B8: exchange

DATEX II exchange is CEN/ISO TS 19468 and ISO/TS 14827-4, not CEN/TS 16157-9 (S11, S12). Its patterns are snapshot
pull, snapshot push, simple push and stateful push, with subscriptions, incremental delivery, sessions and keep-alive
messages (S11). APX delivery lines up in broad terms:

| DATEX II (S11) | APX |
|---|---|
| Snapshot pull | `GET` on the APDS-native routes and APX resources, and ordinary list pages |
| Incremental ("only what changed") | The change feed, `mode=change` (Part 5 §5.2), and `apx.*` events |
| Simple push | Webhooks (Part 8) |
| Stateful push with a session | Server-sent events, resumed with `Last-Event-ID` (Part 8) |
| Subscription | `ApxEventSubscription` (Part 8) |
| Keep-alive | SSE `: keep-alive` comment lines (Part 8) |

No change is made. APX's API stays its own binding of the data elements. Offering APX exchange to DATEX II would
mean a profile of TS 19468, which is a separate decision.

## Compatibility

- Additive only. Against `origin/feat/0.18-device-model`, the bundle gains two things: the `Extensions` property
  `apds-ext:apx:device@1.0` and `Device.version`. Nothing is removed or retyped.
- No deprecation is added, so Part 3 §3.2 is unchanged.
- The Data Dictionaries gain a column and a line per enumeration and code list. The APX Data Dictionary now also
  finds registries named without backticks in descriptions, so 15 code lists that said "not referenced" now name
  the members that use them.

## Open questions for Rick and Mike Drow

1. Do the levels fall where DATEX II reviewers would put them? In particular: is the APX companion API rightly
   Level C, and is a decoration in the APDS `extensions` container a fair Level B, given that DATEX II expresses
   Level B as `_<class>Extension` elements and `D2LevelBExtension` generalizations?
2. The two APDS spellings `transactionID` and `rateTableID`: raise them with APDS as a gentle suggestion?
3. The "should" findings: rename any of the acronyms (`Lpr`, `Ui`, `Ev`, `Kw`), plural class names or `Record`
   endings with aliases in a later 0.x, or keep them?
4. Name the 142 inline enumerations (and the inline structures) in the OpenAPI, using the generated names?
5. Should any of the eight `id`-only classes be versioned?
6. The six plain-string names: add multilingual members beside them, or wait for `/v2`?
7. Should APX move links to APDS `VersionedReference` where a version matters (in `/v2`)?
8. Should the UML model become the source for the data elements, with the OpenAPI schemas generated from it, as the
   plan proposed? That needs an Enterprise Architect seat and a JSON Schema mapping per CEN/TS 16157-15.
9. Who confirms the Enterprise Architect import, and with which version?
10. B7: once Part 13 can be read, adopt its status and fault names where they overlap (as new values or a mapping)?
11. B8: is there interest in profiling APX delivery against TS 19468?
