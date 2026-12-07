# Proposed additions to the APDS data model

This folder is the single source for the data elements and enumerations
APX offers to the APDS data model (ISO TS 5206-1). It contains data only:
no routes, scopes, delivery or command workflow. Those stay in the APX
API, the extension specification built on APDS, outside ISO.

Only entries marked `ask: minimal` are requested of APDS. Today that is
one entry: the five `EquipmentTypeEnum` values in `place.yaml`. Every
other entry is an APX extension offered for later adoption, which APX
already carries and does not need in APDS to operate. The generated
documents put the request first and the rest in an informative annex
(design note: `docs/planning/proposals/APX-apds-minimal-ask-2026-11-13.md`).

The committee documents in [`docs/apds-submission/`](../../docs/apds-submission/README.md)
are generated from these files by `node tools/build-apds-submission.mjs`.
Run it with `--check` to fail when the generated documents are stale, as
`npm test` does.

## Files

| File | What it holds |
| --- | --- |
| `apds-additions/<domain>.yaml` | The proposed classes, attributes, associations and enumerations for one APDS domain |
| `apds-4.1-vocabulary.json` | Names only (packages, classes, datatypes, enumeration values) from the APDS 4.1 Data Dictionary, used to check that every type resolves and that nothing proposed already exists |
| `../../docs/apds-submission/src/*.md` | Hand-written prose (overview, information-model narrative, use cases) stitched into the generated documents |

## Format

The fields mirror the columns of the APDS 4.1 Data Dictionary, so the
generated tables read like APDS's own.

```yaml
domain: Session            # APDS domain, or a new one (Enforcement, Operations)
order: 6                   # position in the documents
summary: >-                # one paragraph: what this domain adds and why
  ...
packages:
  - name: Session          # APDS UML package (existing) or a new package
    location: D2Payload/Extension/Parking/Session
    status: existing       # existing | new
    classes:
      - name: SessionClosure        # UpperCamelCase
        change: new                 # new | extend (extend = add to an existing APDS class)
        designation: Session closure
        definition: How and why a Session ended.
        stereotype: D2Class         # D2Class | D2Identifiable | D2VersionedIdentifiable
        abstract: false
        parent: null                # specialization parent, e.g. Session.Segment
        level: B                    # DATEX II / APDS extension level: B (compatible) or C
        tier: 1                     # 1 propose now, 2 proven in APX, 3 for discussion
        apx: SessionClosure (APX Part 5 §5.8)
        rationale: One sentence on what this lets two parties exchange.
        attributes:
          - name: endReason         # lowerCamelCase
            designation: End reason
            definition: Why the Session ended.
            multiplicity: 0..1      # m..n, n may be *
            type: Session.SessionEndReasonEnum
        associations:
          - end: closure
            designation: Closure
            definition: Closure for the associated Session
            multiplicity: 0..1
            target: Session.SessionClosure
    enumerations:
      - name: SessionEndReasonEnum
        change: new                 # new | extend (extend = add values to an existing APDS enumeration)
        level: B                    # B or C; extend is always B. B when only Level B classes use it
        designation: Session end reason
        definition: Why a Session ended.
        tier: 1
        ask: minimal                # optional; marks one of the few entries requested of APDS
        apx: registry apx-session-end-reasons
        rationale: ...
        values:
          - name: exitObserved
            designation: Exit observed
            definition: An exit observation closed the Session.
```

Rules the generator enforces:

- Every `type` and `target` is `Domain.Name`. As in the APDS Data
  Dictionary, the prefix is the domain (`Place`, `Right`, `Session`,
  `Observation`, `PkCommon`, … or a proposed domain such as `Enforcement`),
  not the sub-package. `Name` is an APDS 4.1
  datatype, class or enumeration (per the vocabulary) or something proposed
  in this folder. A reference may name its target class in parentheses, as
  APDS does: `PkCommon.VersionedReference (Right.AssignedRight)`.
- `change: new` names must not already exist in APDS 4.1. `change: extend`
  names must exist, and their new attributes or values must not.
- Multiplicities match `m..n`. Names use the APDS casing rules.
- Each proposed name is defined once across all files.
- Every class and enumeration has a `level`, its DATEX II extension
  level (APX Part 10 §10.3): `B` or `C`. New values for an APDS
  enumeration are always `B`. Attributes and association ends take the
  level of their class. The generated Data Dictionary shows the level in
  every table, and `tools/build-uml.mjs` writes it into the UML model.
- `ask`, when present, is `minimal`, and only on a Tier 1 entry. Leave it
  out for everything offered for later. Adding `ask` to an entry widens
  the request to APDS, so it needs a maintainer's approval.
