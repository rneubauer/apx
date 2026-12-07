# ADR-0022: APX data elements follow the DATEX II modelling rules

## Status

Accepted.

## Date

2026-12-07; in the CHANGELOG under [Unreleased], for 0.18.0

## Context

DATEX II (the CEN 16157 series) chose APDS as the core of its parking model. For APX's data elements to join that
family they must follow its modelling rules: extension levels A, B and C, naming rules, extensible enumerations,
versioned identity, multilingual text, and a UML model kept in Enterprise Architect from which schemas are generated.
The project owner decided on 2026-12-07 to do all of it in 0.18.0, with Enterprise Architect as the UML tool because
DATEX II uses it.

APX already used the language of Levels B and C (Part 10 §10.3) but did not mark each element, and its data model
existed only as the OpenAPI document. The CEN texts are paid; the public DATEX II documentation carries the
methodology of EN 16157-1, which is what APX follows.

## Decision

- **Levels per element.** Every APX class, member, enumeration and code list has a level, derived by rules coded once
  (`tools/apx-docs/levels.mjs`), with exceptions and their reasons in `spec/uml/datex-alignment.yaml`. Every class and
  enumeration in `spec/proposals/` states its `level`. Both Data Dictionaries show it.
- **Names.** New names follow the DATEX II naming rules (Part 10 §10.5), and `npm test` fails on a name APX owns that
  breaks a "shall" rule. No existing name is renamed: none that APX owns breaks a "shall" rule, the two that do are
  APDS 4.1's own spellings and stay under the APDS-first rule, and the "should" findings are left for decision.
- **Code lists.** Each registry maps onto the DATEX II extensible enumeration (Part 11 §11.5): its entries are the
  literals, and an implementer's own list plays the part of `_extended` with `_extendedValue`.
- **Identity and text.** `Device` gains an optional read-only `version`. New members that name a version use APDS
  `VersionedReference`, and new names and labels use APDS `MultilingualString` (Part 10 §10.4). Existing members keep
  their types.
- **UML model.** `tools/build-uml.mjs` generates `spec/uml/apx-data-elements.xmi`, XMI 2.1 with the DATEX II
  stereotypes, from the OpenAPI document, the registries and the proposals, and checks it in `npm test`. The OpenAPI
  document stays normative; the model is a view of it.
- **Status and fault (CEN/TS 16157-13) and exchange.** A mapping of `deviceState` to the public concepts, marked to be
  checked against Part 13, and a comparison of APX delivery with DATEX II exchange (CEN/ISO TS 19468, not CEN/TS
  16157-9 as first assumed), both in the design note. No spec change.
- The `apds-ext:apx:device@1.0` decoration is bound in the `Extensions` schema, as the other decorations are.

## Consequences

- Additive within `/v1`: the bundle gains `Device.version` and the `Extensions` binding of
  `apds-ext:apx:device@1.0`, nothing else.
- Contributors run `npm run uml:build` after changing the OpenAPI source, a registry or a proposal; CI fails if the
  model or the audit is stale.
- The open choices (renaming "should" findings, naming inline enumerations, multilingual members for six names,
  versioning id-only classes, making the UML the source) wait for Rick and a DATEX II reviewer, probably Mike Drow.
- The Enterprise Architect import is not yet confirmed; it needs someone with a licence.

## References

- Part 10 §10.3 to §10.6; Part 11 §11.5; Part 6 §6.9 rule 1
- `spec/uml/README.md`, `spec/uml/datex-audit.md`, `spec/uml/datex-alignment.yaml`
- Design note: `docs/planning/proposals/APX-datex-alignment-2026-12-07.md`
- CHANGELOG [Unreleased] (0.18.0)
