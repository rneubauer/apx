# APX Part 10 — Extensibility

APX is built to be extended the same way it extends APDS.

## 10.1 The three sanctioned mechanisms

1. **Extensions container** (Part 4 §4.3) — arbitrary structured additions to
   any APX resource or APDS entity, namespaced and versioned
   (`apds-ext:<ns>:<class>@<M.m>`).
2. **UserDefinedCodeLists** (Part 11) — open vocabularies. Where an APX field
   is typed `CodeListValue`, implementers MAY add values by publishing their
   own list; they MUST NOT overload APX-registered values with different
   semantics.
3. **New domains** — a new spec module + conformance class + scope family +
   topic prefix, added without touching existing files (this is how
   reservations, permits, and tolling were added to APX itself).

## 10.2 What extension MUST NOT do

- Change the semantics of an existing field, path, topic, or code-list entry.
- Add required fields to existing schemas.
- Introduce parallel constructs for things APDS or APX already models
  (identity, timestamps, money, references, place hierarchy…).
- Squat the `apx` namespace or `apx.` topic prefix (reserved; see Part 3
  §3.3 for the full vendor rules and the adoption path into `apx`).

## 10.3 Extension levels (normative)

APX uses the extension levels of DATEX II, which the APDS Information
Model also uses. The DATEX II modelling methodology (EN 16157-1, public
text at <https://docs.datex2.eu/levels/expert/modellingmethodology/>)
defines them; in APX they mean:

| Level | DATEX II definition | In APX |
|---|---|---|
| **A** | Both systems use the same, predefined model, without extensions. | An APDS 4.1 class, datatype or enumeration used as published. A profile that only restricts (the PARCS Starter Profile) stays Level A. |
| **B** | A valid instance of the extended model is always a valid instance of the core model. | A decoration in the APDS `extensions` container; an APX class that specialises an APDS class; a member the APX overlay adds to an APDS class; a class used only by these; new values for an APDS enumeration. A plain APDS reader ignores all of it. |
| **C** | An extension that a system unaware of it cannot work with. | The APX resources, requests and responses (commands, alerts, subscriptions, discovery and the operational modules), which APDS readers never see. They refer to APDS elements and never restate them. |

Rules:

1. Every APX data element has exactly one level: each class, attribute,
   association end, enumeration and code list in the APX Data
   Dictionary, and each class and enumeration in `spec/proposals/`.
2. For the elements of the OpenAPI document the level is derived, in
   this order: a decoration bound in the `Extensions` schema is B; a
   class that specialises an APDS class is B; a class used only by
   Level B classes is B; any other APX class is C; an APDS element is A.
   Members and inline enumerations take the level of their class. A code
   list is B when a Level B member carries it and C otherwise. The rules
   are coded once, in `tools/apx-docs/levels.mjs`; an exception is
   written, with its reason, in `spec/uml/datex-alignment.yaml`.
3. Each class and enumeration in `spec/proposals/` states its `level`.
   New values for an APDS enumeration are always B.
4. The level is published per element: a **Level** column in both Data
   Dictionaries, the tag `extensionLevel` in the UML model (§10.6), and a
   count in `spec/uml/datex-audit.md`. In the UML model a Level B
   specialisation or enumeration extension is a generalization with the
   stereotype `D2LevelBExtension`, as DATEX II models it.
5. A Level B element stays Level B within `/v1`: it is never made
   required on an APDS element, and an APX class is never made a
   component of an APDS class other than through the `extensions`
   container. DATEX II states the same limit: classes from a Level B
   extension do not become components of existing containers in the core
   model.

APX declares `extensionName: apx` and `extensionVersion` in the OpenAPI
`info` block per the Information Model's extension declaration rule,
which matches the DATEX II rule that an extended model gives its name and
version in two properties of those names.

## 10.4 Identity, references and text (normative)

1. **Identity.** A class that other records refer to carries an `id`
   (DATEX II `D2Identifiable`), and, when it changes after it is first
   written, a `version` as well (`D2VersionedIdentifiable`). Every APX
   resource carries both (Part 4 §4.1). The `Device` carries the `id`
   and, since 0.18.0, the optional read-only `version` of its APDS
   element (Part 6 §6.9 rule 1). The UML model gives each class the
   stereotype that matches its members.
2. **References.** APX refers to other elements with the APDS
   `Reference` (`id` and `className`). DATEX II also has a
   `VersionedReference`, whose `version` is optional, and APDS defines
   one. A new member that must name one version of its target uses the
   APDS `VersionedReference`; existing members keep `Reference`.
3. **Text people read.** A new member that holds a name or label people
   read, in more than one place or language, uses the APDS
   `MultilingualString`, the counterpart of the DATEX II multilingual
   string. Free text one person writes (a note) and text a device shows
   or logs stay plain strings. Existing plain-string names are listed in
   `spec/uml/datex-audit.md` §5; changing their type is not additive, so
   any change waits for a decision and is made as Part 3 §3.2 sets out.

## 10.5 Names (normative)

New APX names follow the DATEX II naming rules (EN 16157-1 §6.3):

1. Class, datatype, enumeration and package names are UpperCamelCase,
   and attribute and association end names are lowerCamelCase, both of
   letters and digits only.
2. An acronym is written as a word: `Vms`, not `VMS`; `transactionId`,
   not `transactionID`.
3. Acronyms SHOULD be avoided, class names SHOULD be singular, and a
   name SHOULD NOT end in a redundant word such as `Data`, `Record`,
   `Information` or `Related`.
4. Enumeration values are lowerCamelCase. (No public DATEX II text
   states this; it is how the DATEX II schemas are written.)
5. A name APDS 4.1 already uses is kept as APDS spells it, under the
   APDS-first rule (Part 0 §0.2), even where it breaks rule 2.
6. A rename within `/v1` adds the new name and deprecates the old one
   (Part 3 §3.2).

`npm test` fails when a name APX owns breaks rule 1 or 2. The audit of
the existing names, with the ones left for decision, is
`spec/uml/datex-audit.md` §2.

## 10.6 The UML model (informative)

DATEX II keeps its model in UML, in Enterprise Architect, and publishes
modules as XMI for import into it
(<https://docs.datex2.eu/downloads/modelv37/>). APX publishes its data
elements the same way: `spec/uml/apx-data-elements.xmi`, an XMI 2.1 file
generated by `npm run uml:build` from the bundled OpenAPI document, the
registries and `spec/proposals/`, and checked by `npm test`.

- It holds three packages: `APX` (one package per module, plus
  `CodeLists` and `Datatypes`), `ApdsAdditions` (the elements in
  `spec/proposals/`) and `APDS` (the APDS 4.1 elements the others use,
  as names only).
- It uses the stereotypes of the DATEX II UML profile: `D2Package`,
  `D2Class`, `D2Identifiable`, `D2VersionedIdentifiable`,
  `D2Enumeration`, `D2Datatype`, `D2Attribute`, `D2Relation` and
  `D2LevelBExtension`.
- An enumeration or structure the OpenAPI defines inline gets a name
  made from its owner and member path (an enumeration ends in `Enum`)
  and the tag `generatedName`.
- The OpenAPI document stays normative (Part 0 §0.5). The UML model is a
  view generated from it, so that the data elements can be reviewed and
  imported where DATEX II models are kept. Importing it into Enterprise
  Architect has not yet been confirmed by someone with a licence.
