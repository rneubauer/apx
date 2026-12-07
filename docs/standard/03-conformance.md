# APX Part 3 — Conformance, Versioning, Governance

## 3.1 Conformance classes

APX functionality is partitioned into named conformance classes, registered
in `spec/registries/apx-conformance-classes.json`. An implementation:

1. MUST implement the APDS 4.1 routes required by each class it claims.
2. MUST advertise its supported classes in `/.well-known/apx-configuration`.
3. MUST satisfy every normative requirement (MUST/MUST NOT) that this
   standard maps to those classes.
4. MUST NOT partially implement a claimed class.

`apx-data` and `apx-events` are the **base classes**; every other class
builds on them. `apx-control`, `apx-alerts`, `apx-events-sse`,
`apx-discovery`, `apx-accounts`, `apx-payment-history`, `apx-lpr`,
`apx-reservations`, `apx-permits`, `apx-tolling`, `apx-resolution`
(requires `apx-control`), `apx-violations`, `apx-validations`,
`apx-credentials`, `apx-valet`, `apx-charging`, `apx-plate-lists`,
`apx-ui-launch`, `apx-site-config`, and `apx-mtls` are optional.

**Dependency table (normative).** A claimed class requires every class in
its row:

| Class | Requires |
|---|---|
| `apx-data`, `apx-events` | — (base; both required by every other class) |
| `apx-events-sse` | `apx-events` |
| `apx-control`, `apx-alerts`, `apx-discovery`, `apx-accounts`, `apx-lpr`, `apx-reservations`, `apx-permits`, `apx-tolling`, `apx-violations`, `apx-validations`, `apx-credentials`, `apx-valet` | base classes |
| `apx-payment-history` | `apx-accounts` |
| `apx-resolution` | `apx-control` |
| `apx-charging` | base classes; `apx-control` when the Part 23 §23.9 charger commands are offered |
| `apx-plate-lists` | base classes |
| `apx-ui-launch` | base classes; `apx-resolution` when the Part 25 §25.5 execution descriptor is offered |
| `apx-site-config` | base classes |
| `apx-mtls` | — (composable with any set) |

A claim that is not closed under this table is non-conforming; a client
reading one treats the dependent class as not offered (Part 16 §16.1).

**Vendor classes.** A vendor that defines its own conformance class (§3.3)
MUST name it `<vendor-ns>-<class>` (e.g. `acmecorp-loyalty`), where
`<vendor-ns>` is the namespace of its extension keys, and MUST NOT begin it
with `apx-`, which is reserved for classes in the registry. Vendor classes
MAY be advertised alongside APX classes in the bootstrap and discovery
documents (Part 16); clients MUST ignore classes they do not recognise.

The numbered requirements for each class, and the Implementation
Conformance Statement (ICS) template a certification body or implementer
fills in, are in **Annex A**.

## 3.1a Registration (normative)

Registration in the APX provider registry (Part 11 §11.4) is a
precondition of conformance to every class, base classes included.

1. Every APX implementation MUST be registered: a server, a data provider,
   and a client that pushes data into an APX implementation alike. An
   implementation run by an organisation that has no active entry in the
   registry does not conform to any class, whatever it implements.
2. The organisation's company entry is required, and it covers every
   implementation the organisation runs. Its `providerId` is the
   organisation's identity in APX (Part 4 §4.1b) and its `namespace` is
   the organisation's vendor namespace (§3.3), so one registration claims
   both. The organisation MAY add product entries, one per product, each
   with its own `providerId` and naming the company entry as its
   `parent`; they are optional, and a product entry shares the company's
   namespace (Part 11 §11.4). A product's implementations may then use
   the product's `providerId` in data instead of the company's.
3. A registration can be as small as a name: the required members are
   listed in Part 11 §11.4, and none of them asks for anything beyond who
   the organisation is and how to reach it.
4. Carrying the `providerId` in the data (the bootstrap `providerId`,
   `RecordInfo.provider`, and the event envelope `provider`) is OPTIONAL
   in this edition and SHOULD be done (Part 4 §4.2, Part 8 §8.2, Part 16
   §16.1). The same holds for the installation (the bootstrap
   `installationId`, `RecordInfo.installation`, and the envelope
   `installation`), which the installation generates and does not
   register (Part 4 §4.1b rule 1). A later edition is expected to make
   these members REQUIRED.

## 3.2 Versioning

- The APX major version is carried in the URL (`/v1`). APDS-native routes
  are versioned by APDS itself.
- Within a major version, all changes are **additive only**: new optional
  fields, new endpoints, new code-list entries, new conformance classes.
  Removing or re-typing anything requires a new major version.
- Event topics carry independent versions (`.v1`, `.v2`); a topic's payload
  contract never changes within its version.
- Each registry (UserDefinedCodeList) versions independently per APDS
  PkCommon rules: any entry addition increments the list version.
- The written standard is published in **editions**; an edition pins the set
  of module and registry versions it comprises.
- Deprecation: a feature marked deprecated remains functional for at least
  one further published edition AND 12 months, whichever is longer.
- A rename within `/v1` adds the new member, marks the old one
  `deprecated: true` in the OpenAPI with a note naming its replacement,
  and keeps the old one working, with the same value, for that window.
  Removal waits for a new major version.

**Deprecations in force.**

| Deprecated | Since | Replacement | Earliest removal |
|---|---|---|---|
| `EquipmentDetail`, the decoration `apds-ext:apx:equipment-detail@1.0` | 0.18.0 | `DeviceDescription`, `apds-ext:apx:device@1.0`, served in the `Device` (Part 6 §6.9) | `/v2` |
| `EquipmentDetail.role`, `DeviceDescription.role` | 0.18.0 | `deviceType`; `role` stays readable as a sub-type (Part 6 §6.9 rule 2) | `/v2` |
| `EquipmentDetail.builtInto`, `DeviceDescription.builtInto` | 0.18.0 | `parentDevice` (Part 6 §6.9 rule 4) | `/v2` |
| `apds-ext:apx:external-ids@1.0` on a device | 0.18.0 | `altDeviceIds` (Part 6 §6.9 rule 7); places and lanes keep the decoration | `/v2` |
| `LprReadDetail.movement` values `approaching`, `receding` | 0.12.0 | `toward`, `away` (Part 13 §13.3a(3)) | 1.0 |

"Earliest removal" is never sooner than the window above allows.

## 3.3 Rules for partner/vendor extensions (normative)

Companies extending APX (the "extension-of-the-extension" path):

1. Vendors MUST use their own namespace in extension keys:
   `apds-ext:<vendor-ns>:<class>@<M.m>`. The `apx` namespace is reserved for
   this standard. The namespace is the `namespace` of the vendor's entry in
   the provider registry (§3.1a, Part 11 §11.4), which is how a vendor
   claims it.
2. Vendors MUST NOT add unregistered keys outside an `extensions` container.
3. Vendor-specific endpoints MUST live under `/apx/x/<vendor-ns>/…`.
4. Vendor event topics MUST be prefixed `<vendor-ns>.` — never `apx.`.
5. Vendors MAY publish their own UserDefinedCodeLists and MAY reference APX
   lists via `ReferencedCodeListEntry`.
6. Implementations MUST preserve unknown `extensions` keys on round-trip
   (tolerant reader, faithful writer).
7. A vendor extension adopted by the working group is renamed into the `apx`
   namespace in the next edition, with the vendor key kept as a documented
   alias for one deprecation window.
8. **APDS reconciliation (the other direction).** When APDS itself
   standardizes a concept APX occupies (e.g. native payment events or an
   actuation surface in a future APDS release), the APDS construct WINS:
   the next APX edition adopts it verbatim per the prime directive, marks
   the APX construct deprecated per §3.2's deprecation window, and
   documents the migration. APX is a proving ground for APDS, never a
   competitor — this clause is the mechanism.

## 3.4 Publication

The normative artifacts of an APX edition are: the bundled OpenAPI
document, the APX data-profile overlay
(`spec/openapi/overlays/apx-data-overlay.yaml`, whose application to the
bundle produces the effective API description — Part 0 §0.5), the registry
JSON files, Parts 0–22 of this written standard, and Annex A (conformance
requirements and ICS template).

Each edition names that set exactly, by checksum, in **`spec/edition.json`**:
the bundle and every overlay, each registry with its version, the vendored
APDS release and its checksum, the Parts, and the conformance classes. The
manifest is generated from the artifacts themselves and CI fails if it goes
stale, so an edition is a fixed set of files rather than the state of a
branch. Cite it when proposing adoption.

The provider registry (`spec/providers/apx-providers.json`, Part 11
§11.4) is published with the standard but is not pinned by an edition:
it is a live list of who implements APX, and a registration never waits
for an edition.

The documentation overlays (`apx-docs-overlay.yaml`,
`apx-examples-overlay.yaml`) appear in the manifest for completeness but are
**informative**, per Part 0 §0.5: they carry narrative and examples, not
contract. The spec tooling in `tools/` is supporting material, not
normative.

## 3.5 APDS version policy

APX pins exactly ONE APDS release per edition — currently 4.1, vendored
byte-identical, checksum-guarded, and commit-pinned in Part 1.

1. **When APDS ships a new release (4.2, 5.0…):** re-vendoring it is a new
   APX edition. The rebase diff runs through the same breaking-change gate
   as any change; APDS-caused breaking changes make the new edition a new
   APX major. §3.3(8) reconciliation applies to any APX construct the new
   APDS release absorbs.
2. **No in-band version negotiation.** A server implements one APDS
   version and advertises it as `apdsVersion` in
   `/.well-known/apx-configuration`; clients check the bootstrap document
   before first use. (OCPI-style `/versions` negotiation was considered
   and rejected: dual-mounting two APDS releases on one host doubles every
   implementation for a transition case better served by running the new
   edition on a new deployment and cutting over per Part 18.)
3. **Support window.** When a new edition ships, the prior edition remains
   published and its registries frozen; implementers get at least the
   §3.2 deprecation window (one edition AND 12 months) before any APX
   feature removed by reconciliation stops being valid to serve.
