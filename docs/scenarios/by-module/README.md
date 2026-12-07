# APX vetting scenarios, by module

The worked scenarios one folder up tell 32 end-to-end stories. This
folder is the test bench underneath them: **426 scenarios**, one set per
conformance class, written to find the places the spec could not say what
a real deployment needs. Every request and response in them is checked
against the bundled spec (`spec/dist/apx-v1.json`), and what the spec
could not express is recorded, module by module, as a finding. Most
findings have since been fixed in the spec; the Status column of each
findings table says how.

## Modules

| Module | Scenarios | Operations | Responses | Annex A rows | Findings |
|---|---|---|---|---|---|
| [`apx-accounts`](apx-accounts/scenarios.md) (incl. `apx-payment-history`) | 27 | 12/14 | 76/95 | 8/12 | [14](apx-accounts/findings.md) |
| [`apx-alerts`](apx-alerts/scenarios.md) | 23 | 5/5 | 30/31 | 6/8 | [9](apx-alerts/findings.md) |
| [`apx-control`](apx-control/scenarios.md) | 32 | 11/11 | 45/60 | 21/22 | [10](apx-control/findings.md) |
| [`apx-credentials`](apx-credentials/scenarios.md) | 26 | 11/11 | 71/73 | 6/6 | [11](apx-credentials/findings.md) |
| [`apx-data`](apx-data/scenarios.md) | 36 | 35/40 | 202/234 | 11/13 | [16](apx-data/findings.md) |
| [`apx-discovery`](apx-discovery/scenarios.md) (incl. `apx-mtls`) | 17 | 2/3 | 6/10 | 8/8 | [14](apx-discovery/findings.md) |
| [`apx-events`](apx-events/scenarios.md) (incl. `apx-events-sse`) | 24 | 7/7 | 41/41 | 9/10 | [17](apx-events/findings.md) |
| [`apx-lpr`](apx-lpr/scenarios.md) | 35 | 4/7 | 25/43 | 6/11 | [19](apx-lpr/findings.md) |
| [`apx-permits`](apx-permits/scenarios.md) | 15 | 2/2 | 13/13 | 2/3 | [12](apx-permits/findings.md) |
| [`apx-reservations`](apx-reservations/scenarios.md) | 25 | 3/3 | 21/21 | 3/3 | [16](apx-reservations/findings.md) |
| [`apx-resolution`](apx-resolution/scenarios.md) | 32 | 16/16 | 79/97 | 12/12 | [14](apx-resolution/findings.md) |
| [`apx-site-config`](apx-site-config/scenarios.md) | 14 | 12/12 | 44/73 | 14/14 | [7](apx-site-config/findings.md) |
| [`apx-tolling`](apx-tolling/scenarios.md) | 24 | 8/8 | 52/53 | 3/3 | [14](apx-tolling/findings.md) |
| [`apx-ui-launch`](apx-ui-launch/scenarios.md) | 9 | 5/5 | 24/30 | 9/9 | [4](apx-ui-launch/findings.md) |
| [`apx-valet`](apx-valet/scenarios.md) | 25 | 12/12 | 78/79 | 8/8 | [16](apx-valet/findings.md) |
| [`apx-validations`](apx-validations/scenarios.md) | 25 | 17/17 | 105/107 | 8/8 | [13](apx-validations/findings.md) |
| [`apx-violations`](apx-violations/scenarios.md) | 37 | 22/24 | 133/155 | 18/18 | [17](apx-violations/findings.md) |
| **total** | **426** | | | **164/208** | **233** |

*Operations* and *Responses* count the routes and declared status codes
each module's scenarios exercise; the total of the Annex A column
includes the APX-CORE rows (12 of 20 cited) and leaves out `apx-charging`
and `apx-plate-lists`, which have no module folder yet. `apx-ui-launch`
(Part 25) and `apx-site-config` (Part 26) were written with their Parts in
2026-10 and cover every Annex A row of theirs; the field gaps found in
the same work (comms points on the resolve request, approvals, receipt
re-send, device faults and consumables, the new commands, alert types and
interaction outcomes) are the last scenarios of the control, resolution,
alerts, accounts, discovery and reservations modules. The 0.16
additions (stay grace, display records, stay compliance) are VIO-37,
SCF-12–13 and DATA-35–36, which cite every Annex A row they add. The
0.18 device model is CTL-28–31 and SCF-14 (APX-CTL-19 to 22, APX-SCF-14);
APX-LPR-12 waits with the other LPR rows. The rows not yet
cited — mostly those added in 0.13.0 and in the unreleased gap work
(`npm run vetting` lists them) — get scenarios in the next round, together
with the [150 proposed operational cases](../proposed/README.md) under
triage. Several are already shown in the worked scenarios one folder up
(28–32), whose routes the simulator does not replay yet. Module names
with a second hyphen (`apx-ui-launch`, `apx-site-config`) are run by path:
`npm run vetting -- docs/scenarios/by-module/apx-ui-launch/scenarios.md`.
[`findings.md`](findings.md) is the consolidated plan the 0.11.0 fixes
were built from, grouped by fix; [`apx-scenarios.xlsx`](apx-scenarios.xlsx)
is the same suite as a spreadsheet.

## Run it

```sh
npm run vetting                    # every module
npm run vetting -- apx-credentials # one module
```

For every request/response pair the runner checks that the method and
path resolve to one operation; query keys are declared and required ones
present; the request body validates (readOnly members not required); the
status is declared; the response body validates against that status's
schema; a problem body's `status` matches and its `type` is registered in
Part 12 at that status; and a `commandType` is registered. It then reports
per-module coverage: operations, response codes, Annex A rows, command
types, and problem types.

A marker `gap=F-<MOD>-NN` says "this is a known spec gap, see findings":
a failure there is reported as a gap rather than an error, and once the
spec is fixed the runner says the marker can come out. One gap is open
today (F-RSV-02). Findings that mention `run.mjs` refer to this runner
before it moved into the repository as `tools/vetting-scenarios.mjs`.

## How each module was written

Derived from the spec first, then operator stories on top:

1. every Annex A row for the class gets a passing and a refusing scenario;
2. every operation and every response code it declares appears somewhere;
3. every state machine walks its legal transitions and tries the illegal ones;
4. every command type and registry entry appears;
5. the cross-cutting cases repeat: missing scope, out-of-grant target,
   idempotency replay, stale version, unknown extension keys;
6. then the ones that happen at 2 am.

Each scenario has a kind: `happy`, `refusal`, `lifecycle`, `security`, or
`edge`. Findings marked "(upstream APDS)" concern the vendored APDS 4.1
document; they are filed with APDS as errata and worked around in APX's
overlay (Part 1 §1.3).

## Marker grammar

```
<!-- apx:module apx-control tag=Control ics=CTL -->     once, at the top
<!-- apx:scenario CTL-01 kind=happy ics=APX-CTL-01,APX-CTL-03 -->
<!-- apx:request POST /v1/commands?place=… -->          next ```json is the body (optional)
<!-- apx:request POST /v1/commands invalid -->          body is deliberately malformed
<!-- apx:response 202 -->                               next ```json is the response
<!-- apx:validate MatchCandidate at /matchCandidates/0 -->   stackable; also under a response marker
```

All people, companies, plates, cards, and identifiers are synthetic.
