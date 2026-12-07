#!/usr/bin/env node
/**
 * Audits APX's data elements against the public DATEX II modelling rules
 * (plan items B2 to B6) and writes the result to spec/uml/datex-audit.md:
 *
 *   extension levels   how many elements are Level A, B and C
 *   naming             class, attribute, enumeration and literal names
 *                      against the DATEX II naming rules
 *   code lists         each APX registry in the DATEX II extensible
 *                      enumeration form
 *   identity           which classes are identifiable, and versioned
 *   multilingual text  human-readable text that is a plain string
 *
 * It reads the same model as the documents (spec/dist/apx-v1.yaml and
 * spec/proposals/). A "shall" naming rule broken by a member that is not
 * deprecated fails the run: a new name must conform, and an old one is
 * renamed with an alias (Part 3 §3.2).
 *
 *   node tools/audit-datex.mjs          write
 *   node tools/audit-datex.mjs --check  fail if the report is stale or a shall rule is broken
 */
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { loadModel } from './apx-docs/model.mjs';
import { loadAlignment, assignLevels, codeListEnumName, umlEnumName } from './apx-docs/levels.mjs';
import { table, code } from './apx-docs/md.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'spec', 'uml', 'datex-audit.md');
const CHECK = process.argv.includes('--check');
const M = 'https://docs.datex2.eu/levels/expert/modellingmethodology/';
const MODELLERS = 'https://docs.datex2.eu/v3.4/modellers/';

const UPPER = /^[A-Z][A-Za-z0-9]*$/;
const LOWER = /^[a-z][A-Za-z0-9]*$/;
const CAPS_RUN = /[A-Z]{2,}/;
// Acronyms written as words in APX names. "Id" is left out: APDS and
// DATEX II both use `id` as a name.
const ACRONYMS = new Set(['Lpr', 'Ev', 'Ui', 'Kw', 'Kwh', 'Ocpi', 'Ocpp', 'Evse', 'Mac', 'Url', 'Uri', 'Sms', 'Pos', 'Qr', 'Api', 'Pdf', 'Vin', 'Ocr', 'Ip', 'Jwt', 'Sse', 'Mtls', 'Sip', 'Ttl', 'Iso']);
const REDUNDANT = /(Data|Record|Information|Related)$/;
const TEXT_MEMBERS = new Set(['name', 'displayText', 'title', 'label', 'description', 'text', 'message', 'instructions', 'summary', 'caption', 'headline', 'reasonText', 'note', 'notes', 'comment', 'comments', 'shortName', 'displayName']);

const RULES = {
  N1: { text: 'Class, datatype, enumeration and package names are UpperCamelCase, letters and digits only.', strength: 'shall', source: `${M} (EN 16157-1 §6.3)` },
  N2: { text: 'Attribute and association end names are lowerCamelCase, letters and digits only.', strength: 'shall', source: `${M} (EN 16157-1 §6.3)` },
  N3: { text: 'An acronym in a name is capitalised as a word (Vms, not VMS).', strength: 'shall', source: M },
  N4: { text: 'Acronyms should be avoided.', strength: 'should', source: M },
  N5: { text: 'A class name denotes one instance (singular).', strength: 'should', source: MODELLERS },
  N6: { text: 'No redundant ending such as Data, Record, Information or Related.', strength: 'should', source: MODELLERS },
  N7: { text: 'Enumeration literals are lowerCamelCase.', strength: 'inferred', source: 'Practice in the DATEX II schemas (for example notWorking); no public rule found' },
  N8: { text: 'Every enumeration has a name of its own; APX inline enumerations and structures have none.', strength: 'shall', source: `${M} (every D2Enumeration and D2Class is a named UML element)` },
};

const words = (name) => name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').split(' ');

// Every member name the APDS 4.1 API document declares. APX reuses these
// names on purpose (Part 0 §0.2), so a finding on one is APDS's to settle.
function apdsMemberNames(model) {
  const names = new Set();
  const walk = (s) => {
    if (!s || typeof s !== 'object') return;
    if (s.properties) Object.keys(s.properties).forEach((k) => names.add(k));
    Object.values(s).forEach(walk);
  };
  walk(model.apds);
  return names;
}

function nameFindings(name, kind, where, deprecated) {
  const out = [];
  const add = (rule) => out.push({ name, kind, where, rule, deprecated });
  if (kind === 'class' || kind === 'enumeration') {
    if (!UPPER.test(name)) add('N1');
    if (kind === 'class' && /[^s]s$|[^s]ies$/.test(name) && !/(ss|us|is)$/.test(name)) add('N5');
    if (kind === 'class' && REDUNDANT.test(name)) add('N6');
  } else if (kind === 'member') {
    if (!LOWER.test(name)) add('N2');
  } else if (kind === 'literal' && !LOWER.test(name)) add('N7');
  if (kind !== 'literal' && CAPS_RUN.test(name)) add('N3');
  if (kind !== 'literal' && words(name).some((w) => ACRONYMS.has(w[0].toUpperCase() + w.slice(1)))) add('N4');
  return out;
}

function loadProposals() {
  const dir = join(ROOT, 'spec', 'proposals', 'apds-additions');
  return readdirSync(dir).filter((f) => f.endsWith('.yaml')).sort().map((f) => ({ file: f, ...yaml.load(readFileSync(join(dir, f), 'utf8')) }));
}

function naming(model, proposals, alignment) {
  const found = [];
  for (const c of model.classes) {
    found.push(...nameFindings(c.name, c.isEnum ? 'enumeration' : 'class', `APX ${c.name}`, false));
    for (const m of [...c.attributes, ...c.associations]) {
      const leaf = m.name.split('.').pop();
      if (leaf === '(any key)' || m.name.includes('apds-ext:')) continue;
      found.push(...nameFindings(leaf, 'member', `APX ${c.name}.${m.name}`, m.notes.includes('deprecated')));
    }
    for (const e of c.enumerations) for (const v of e.values) found.push(...nameFindings(v, 'literal', `APX ${e.name}`, false));
  }
  for (const r of Object.values(model.registries)) {
    const keptList = alignment.codeLists?.[r.name]?.literalsKept;
    for (const e of r.entries) {
      nameFindings(e.definedValue, 'literal', `code list ${r.name}`, false).forEach((f) => found.push(keptList ? { ...f, keptReason: keptList } : f));
    }
  }
  for (const d of proposals) for (const p of d.packages ?? []) {
    for (const c of p.classes ?? []) {
      found.push(...nameFindings(c.name, 'class', `proposal ${c.name}`, false));
      for (const a of [...(c.attributes ?? []), ...(c.associations ?? [])]) found.push(...nameFindings(a.name ?? a.end, 'member', `proposal ${c.name}`, false));
    }
    for (const e of p.enumerations ?? []) for (const v of e.values ?? []) found.push(...nameFindings(v.name, 'literal', `proposal ${e.name}`, false));
  }
  const kept = alignment.namingKept ?? {};
  const apdsNames = apdsMemberNames(model);
  for (const f of found) {
    if (f.keptReason) f.status = `Kept: ${String(f.keptReason).trim()}`;
    else if (kept[f.name]) f.status = `Kept: ${String(kept[f.name].reason).trim()}`;
    else if (f.kind === 'member' && apdsNames.has(f.name)) f.status = 'APDS 4.1 spells it this way; kept under the APDS-first rule (Part 0 §0.2). For decision, and for a suggestion to APDS';
    else if (RULES[f.rule].strength === 'shall') f.status = f.deprecated ? 'Deprecated member; its replacement conforms' : 'Must be renamed with an alias';
    else f.status = 'For decision';
  }
  return found;
}

function unnamed(model) {
  const enums = model.classes.flatMap((c) => c.enumerations.filter((e) => !e.named).map((e) => [e.name, umlEnumName(e)]));
  const structures = model.classes.flatMap((c) => c.attributes.filter((m) => /^Structure/.test(m.type)).map((m) => `${c.name}.${m.name}`));
  return { enums, structures };
}

function identity(model, levels) {
  return model.classes.filter((c) => !c.isEnum).flatMap((c) => {
    const names = new Set([...c.attributes, ...c.associations].map((m) => m.name));
    if (!names.has('id')) return [];
    const versioned = names.has('version');
    const finding = versioned ? 'Conforms: D2VersionedIdentifiable (id and version)'
      : 'D2Identifiable (id only). Conforms if it never changes once written; for decision otherwise';
    return [[code(c.name), levels.classLevel(c.name), versioned ? 'D2VersionedIdentifiable' : 'D2Identifiable', finding]];
  });
}

const LABELS = new Set(['name', 'displayName', 'shortName', 'title', 'label', 'caption', 'headline']);
const FROM_DEVICE = new Set(['displayText', 'text']);

// A name or label shown to people in many places is a candidate for a
// MultilingualString; free text one person wrote, or a device's own
// text, is in one language by nature.
function multilingual(model, levels) {
  return model.classes.flatMap((c) => c.attributes
    .filter((m) => TEXT_MEMBERS.has(m.name.split('.').pop()) && /^String$/.test(m.type) && !/definedValue/.test(m.definition))
    .map((m) => {
      const leaf = m.name.split('.').pop();
      const advice = /^(Account|AccountSearch)$/.test(c.name) || /customer\./.test(m.name) ? 'Keep: a person\'s or account holder\'s own name, which is not translated'
        : c.name === 'Problem' ? 'Keep: RFC 9457 defines it; the response language follows HTTP content negotiation'
          : LABELS.has(leaf) ? 'Candidate: a name or label people read in many places. For decision'
        : FROM_DEVICE.has(leaf) ? 'Keep: the text the device itself shows or logs, in its one language'
          : 'Keep: free text one person wrote, in the language they wrote it';
      return [code(`${c.name}.${m.name}`), levels.classLevel(c.name), m.definition, advice];
    }));
}

function multilingualDone(model) {
  return model.classes.flatMap((c) => c.attributes.filter((m) => /MultilingualString/.test(m.type)).map((m) => code(`${c.name}.${m.name}`)));
}

function render(model, proposals, alignment) {
  const levels = assignLevels(model, alignment);
  const count = (lv) => [...levels.classes.values()].filter((v) => v.level === lv).length;
  const members = (lv) => model.classes.filter((c) => levels.classLevel(c.name) === lv).reduce((n, c) => n + c.attributes.length + c.associations.length, 0);
  const enumCount = (lv) => model.enumerations.filter((e) => levels.enumLevel(e) === lv).length;
  const lists = Object.keys(model.registries).sort();
  const propItems = proposals.flatMap((d) => (d.packages ?? []).flatMap((p) => [...(p.classes ?? []), ...(p.enumerations ?? [])]));
  const found = naming(model, proposals, alignment);
  const { enums, structures } = unnamed(model);
  const out = ['<!-- Generated by tools/audit-datex.mjs from spec/dist/apx-v1.yaml, spec/proposals/ and spec/uml/datex-alignment.yaml. Do not edit by hand. -->', '',
    '# APX against the DATEX II modelling rules', '',
    'This report checks APX\'s data elements against the public DATEX II modelling rules. It is regenerated by `npm run uml:build` and checked by `npm test`. '
    + 'The reasons, sources and open questions are in the design note, `docs/planning/proposals/APX-datex-alignment-2026-12-07.md`. '
    + 'The CEN texts themselves are not public; where a rule here is inferred rather than quoted, the rule table says so.', ''];

  out.push('## 1. Extension levels (B2)', '',
    'Every APX class, member, enumeration and code list has a DATEX II extension level (APX Part 10 §10.3). The Data Dictionaries and the UML model show it per element.', '',
    table(['Level', 'APX classes', 'Their members', 'APX inline enumerations', 'Code lists', 'APDS proposals'], ['A', 'B', 'C'].map((lv) => [
      lv, lv === 'A' ? `${model.apdsUsed.length} APDS classes used` : count(lv), lv === 'A' ? 'n/a' : members(lv), enumCount(lv),
      lists.filter((r) => levels.codeListLevel(r) === lv).length, propItems.filter((p) => p.level === lv).length])), '',
    'Level B classes and why:', '',
    table(['Class', 'Why Level B'], [...levels.classes].filter(([, v]) => v.level === 'B').sort().map(([n, v]) => [code(n), v.reason])), '');

  out.push('## 2. Naming (B3)', '', 'The rules checked:', '',
    table(['Rule', 'What it says', 'Strength', 'Source'], Object.entries(RULES).map(([k, r]) => [k, r.text, r.strength, r.source])), '');
  const must = found.filter((f) => f.status.startsWith('Must'));
  const apdsShall = found.filter((f) => RULES[f.rule].strength === 'shall' && f.status.startsWith('APDS'));
  out.push(`**Names APX owns that break a "shall" rule:** ${must.length || 'none'}. `
    + `No class, attribute or association end that APX itself names, in the OpenAPI or in \`spec/proposals/\`, breaks N1, N2 or N3, so no member is renamed. `
    + `${apdsShall.length} names that do (${apdsShall.map((f) => code(f.name)).join(', ')}) are spelled as APDS 4.1 spells them and stay that way under the APDS-first rule; they are listed under N3 for decision. `
    + 'The `extensions` container keys, such as `apds-ext:apx:device@1.0`, are map keys whose form APDS defines, not attribute names, and are not checked. `npm test` fails if a new name breaks a shall rule.', '');
  const byRule = (rule) => found.filter((f) => f.rule === rule);
  for (const rule of ['N3', 'N4', 'N5', 'N6', 'N7']) {
    const rows = byRule(rule);
    const grouped = new Map();
    rows.forEach((f) => (grouped.get(f.name) ?? grouped.set(f.name, { f, where: [] }).get(f.name)).where.push(f.where));
    out.push(`### ${rule}: ${RULES[rule].text}`, '', rows.length ? `${grouped.size} distinct names.` : 'No findings.', '');
    if (rows.length) {
      out.push(table(['Name', 'Kind', 'Where (first three)', 'Status'], [...grouped.values()].sort((a, b) => (a.f.name < b.f.name ? -1 : 1))
        .map(({ f, where }) => [code(f.name), f.kind, where.slice(0, 3).join(', ') + (where.length > 3 ? ` and ${where.length - 3} more` : ''), f.status])), '');
    }
  }
  out.push(`### N8: ${RULES.N8.text}`, '',
    `The OpenAPI defines ${enums.length} enumerations and ${structures.length} structures inline, without a name of their own. JSON does not need one; a UML model does. `
    + 'The UML generator names each one from its owner and member path (an enumeration ends in `Enum`) and tags it `generatedName`. '
    + 'For decision: whether to give them these names in the OpenAPI as named schemas, which changes no wire format.', '',
    table(['Inline enumeration', 'Name in the UML model'], enums.map(([a, b]) => [code(a), code(b)])), '');

  out.push('## 3. Code lists as extensible enumerations (B4)', '',
    'Each APX registry maps onto the DATEX II extensible enumeration as set out in APX Part 11 §11.5: the registry\'s entries are the literals, and an implementer\'s own UserDefinedCodeList plays the part of the DATEX II `_extended` literal with its `_extendedValue`.', '',
    table(['Registry', 'DATEX II enumeration', 'Literals', 'Level'], lists.map((r) => [code(r), code(codeListEnumName(r, alignment)), model.registries[r].entries.length, levels.codeListLevel(r)])), '');

  out.push('## 4. Identity and versions (B5)', '',
    'DATEX II marks a class that others refer to as D2Identifiable (an `id`) or D2VersionedIdentifiable (an `id` and a `version`) and refers to it with a Reference or a VersionedReference, whose `version` is optional. '
    + 'APX resources carry the APDS `id` and `version` (Part 4 §4.1). APX refers to other elements with the APDS `Reference` (`id` and `className`), which has no version; the APDS `VersionedReference` would carry one.', '',
    table(['Class', 'Level', 'Stereotype in the UML model', 'Finding'], identity(model, levels)), '');

  const done = multilingualDone(model);
  out.push('## 5. Multilingual text (B6)', '',
    `DATEX II carries human-readable text as a MultilingualString (a value per language). APX has the APDS equivalent, \`MultilingualString\`, and already uses it in ${done.length} members: ${done.join(', ')}. `
    + 'The members below hold human-readable text as a plain string. Changing the type of an existing member is not additive, so a multilingual form would be a new member beside it, or wait for `/v2`. The recommendation column separates names and labels (candidates) from free text and device text (keep).', '',
    table(['Member', 'Level', 'Definition', 'Recommendation'], multilingual(model, levels)), '');
  return { text: out.join('\n'), must };
}

function main() {
  const model = loadModel(ROOT);
  const { text, must } = render(model, loadProposals(), loadAlignment(ROOT));
  const body = text.replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
  if (must.length) {
    console.error(`[datex-audit] ${must.length} name(s) break a DATEX II shall rule; rename with an alias (Part 3 §3.2):\n  ${must.map((f) => `${f.where}: ${f.name} (${f.rule})`).join('\n  ')}`);
    process.exit(1);
  }
  const current = existsSync(OUT) ? readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n') : '';
  if (current !== body) {
    if (CHECK) { console.error('[datex-audit] spec/uml/datex-audit.md is stale; run npm run uml:build'); process.exit(1); }
    writeFileSync(OUT, body);
  }
  console.log('[datex-audit] spec/uml/datex-audit.md up to date; no name breaks a DATEX II shall rule');
}

main();
