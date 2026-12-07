# tools/apx-docs

Shared code for the generated document sets: `docs/apx-specification/` and
`docs/apds-submission/`. These modules are imported by the scripts in
[`tools/`](../README.md). Nothing here runs on its own.

- `model.mjs`: reads the bundled OpenAPI document and builds the model the documents come from: modules (one per `spec/openapi/domains/` folder), classes, members, enumerations, code lists and operations.
- `data-dictionary.mjs`: renders 03 Data Dictionary in the layout of the APDS 4.1 Data Dictionary.
- `information-model.mjs`: renders 02 Information Model: the hand-written module text, then a class diagram and tables made from the OpenAPI document.
- `interface.mjs`: renders 05 Interface Specification: every operation and webhook, grouped as the API reference groups them.
- `levels.mjs`: the DATEX II extension level (A, B or C) of every element, and the DATEX II enumeration name of each code list (APX Part 10 §10.3, Part 11 §11.5). Used by the Data Dictionary, `build-uml.mjs` and `audit-datex.mjs`.
- `levels.test.mjs`: tests for `levels.mjs`, run by `npm run uml:check`.
- `md.mjs`: small Markdown helpers (table cells, rows, tables) used by the renderers.
- `print.mjs`: page furniture shared by the renderers: wordmark, stylesheet, Mermaid theme, HTML wrapper, and a minimal Chrome client that prints a page to PDF.
- `apx-wordmark.png`: the wordmark image used by `print.mjs`.
