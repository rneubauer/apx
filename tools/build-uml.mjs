#!/usr/bin/env node
/**
 * Builds spec/uml/apx-data-elements.xmi: APX's data elements as a UML
 * model in XMI 2.1, the exchange form Enterprise Architect imports
 * (DATEX II keeps its model in Enterprise Architect; plan item B1).
 *
 * It holds three top-level packages:
 *
 *   APX            one package per APX module (the classes, attributes,
 *                  associations and enumerations of the APX Data
 *                  Dictionary, from spec/dist/apx-v1.yaml), plus
 *                  CodeLists (each registry as an extensible enumeration)
 *                  and Datatypes
 *   ApdsAdditions  the data elements in spec/proposals/apds-additions/
 *   APDS           the APDS 4.1 classes, datatypes and enumerations the
 *                  other two use, as references only: names, no members
 *
 * Every class and enumeration carries its DATEX II extension level
 * (tools/apx-docs/levels.mjs) as a tagged value. Unnamed structures and
 * inline enumerations in the OpenAPI get a generated UpperCamelCase name
 * (owner + member path, enumerations ending in Enum) and the tag
 * `generatedName`.
 *
 *   node tools/build-uml.mjs          write
 *   node tools/build-uml.mjs --check  fail if the file is stale, not
 *                                     well-formed, or misses an element
 */
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import yaml from 'js-yaml';
import { loadModel, MODULES } from './apx-docs/model.mjs';
import { loadAlignment, assignLevels, codeListEnumName, camelPath } from './apx-docs/levels.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'spec', 'uml');
const OUT = join(OUT_DIR, 'apx-data-elements.xmi');
const CHECK = process.argv.includes('--check');
const PROFILE_NS = 'http://www.sparxsystems.com/profiles/thecustomprofile/1.0';
const REFERENCE_TYPES = new Set(['Reference', 'VersionedReference']);
const APX_DATATYPES = {
  String: 'A sequence of characters.',
  Integer: 'A whole number.',
  Decimal: 'A decimal number.',
  Boolean: 'true or false.',
  DateTime: 'An instant, written per RFC 3339 with a UTC offset.',
  Date: 'A calendar date, written per RFC 3339 (full-date).',
  Duration: 'A duration, written per ISO 8601.',
  Uuid: 'A universally unique identifier per RFC 9562.',
  Url: 'A URI per RFC 3986.',
  Email: 'An e-mail address.',
  Object: 'Any JSON object; its content is set by the referenced specification or by an extension.',
};

const errors = [];

// ---------- ids ----------

const seenIds = new Map();
function id(prefix, key) {
  const h = createHash('sha1').update(key).digest('hex').toUpperCase();
  const out = `${prefix}_${h.slice(0, 8)}_${h.slice(8, 12)}_${h.slice(12, 16)}_${h.slice(16, 20)}_${h.slice(20, 32)}`;
  if (seenIds.has(out) && seenIds.get(out) !== key) errors.push(`id collision: ${key} and ${seenIds.get(out)}`);
  seenIds.set(out, key);
  return out;
}

// ---------- the model as UML elements ----------
//
// Element: { kind: 'class'|'enum'|'datatype', key, name, pkg, stereotype,
//   definition, tags, attributes: [{ name, type (key), lower, upper,
//   definition, tags, association }], literals: [{ name, definition }],
//   generals: [key], abstract }

const elements = new Map();
const packages = new Map(); // key -> { key, name, parent, definition }

function addPackage(key, name, parent, definition) {
  if (!packages.has(key)) packages.set(key, { key, name, parent, definition });
  return key;
}

function addElement(el) {
  if (elements.has(el.key)) { errors.push(`element defined twice: ${el.key}`); return elements.get(el.key); }
  // levelB: the generals reached by a DATEX II Level B extension
  // (stereotype D2LevelBExtension on the generalization).
  const full = { attributes: [], literals: [], generals: [], levelB: new Set(), tags: {}, abstract: false, definition: '', ...el };
  elements.set(el.key, full);
  return full;
}

// APDS names, by name only: one stub per name, in the domain first seen.
function apdsStub(qualified, kind = 'class') {
  const [domain, name] = qualified.includes('.') ? qualified.split('.') : ['PkCommon', qualified];
  const key = `APDS::${name}`;
  if (!elements.has(key)) {
    addPackage(`APDS::${domain}`, domain, 'APDS', `APDS 4.1 ${domain} elements used by APX, as references only.`);
    addElement({ kind, key, name, pkg: `APDS::${domain}`, stereotype: kind === 'enum' ? 'D2Enumeration' : kind === 'datatype' ? 'D2Datatype' : 'D2Class',
      definition: `APDS 4.1 ${qualified}. Defined in the APDS 4.1 Data Dictionary; shown here as a reference only.`, tags: { extensionLevel: 'A', source: 'APDS 4.1' } });
  }
  return key;
}

function apxDatatype(name) {
  const key = `APX::Datatypes::${name}`;
  if (!elements.has(key)) {
    addElement({ kind: 'datatype', key, name, pkg: 'APX::Datatypes', stereotype: 'D2Datatype', definition: APX_DATATYPES[name] ?? `${name}.`, tags: {} });
  }
  return key;
}

// ---------- APX (from the OpenAPI model) ----------

function apxModel(model, levels, alignment) {
  addPackage('APX', 'APX', null, 'The APX data elements, one package per APX module, generated from spec/dist/apx-v1.yaml.');
  addPackage('APX::Datatypes', 'Datatypes', 'APX', 'How APX names the JSON types of its members.');
  addPackage('APX::CodeLists', 'CodeLists', 'APX', 'The APX registries (Part 11), each as an extensible enumeration in the DATEX II form (Part 11 §11.5).');
  addPackage('APDS', 'APDS', null, 'The APDS 4.1 elements APX uses or extends, as references only.');
  const pkgOf = Object.fromEntries(MODULES.map((m) => [m.dir, `APX::${m.pkg}`]));
  MODULES.forEach((m) => addPackage(`APX::${m.pkg}`, m.pkg, 'APX', `${m.title} (APX ${m.part}).`));
  const apxKey = (name) => `${pkgOf[model.classes.find((c) => c.name === name)?.dir] ?? 'APX::Common'}::${name}`;
  const classNames = new Set(model.classes.map((c) => c.name));

  // Code lists first, so members can be typed with them.
  const codeListKey = {};
  for (const reg of Object.values(model.registries).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const name = codeListEnumName(reg.name, alignment);
    const key = `APX::CodeLists::${name}`;
    codeListKey[reg.name] = key;
    addElement({ kind: 'enum', key, name, pkg: 'APX::CodeLists', stereotype: 'D2Enumeration',
      definition: `The APX registry ${reg.name} as an extensible enumeration. The registry file spec/registries/${reg.name}.json is the source of the values; an implementer extends it with its own UserDefinedCodeList (Part 11 §11.1(4)), the counterpart of a DATEX II extended value.`,
      tags: { extensionLevel: levels.codeListLevel(reg.name), codeList: reg.name, extensible: 'true' },
      literals: reg.entries.map((e) => ({ name: e.definedValue, definition: e.entryDescription })) });
  }

  for (const c of [...model.classes].sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const level = levels.classLevel(c.name);
    const key = apxKey(c.name);
    const pkg = pkgOf[c.dir];
    const base = { extensionLevel: level, levelReason: levels.classes.get(c.name)?.reason, source: `spec/openapi/domains/${c.dir}/schemas.yaml#/${c.name}` };
    if (c.isEnum) {
      addElement({ kind: 'enum', key, name: c.name, pkg, stereotype: 'D2Enumeration', definition: c.definition, tags: base,
        literals: c.enumerations[0].values.map((v) => ({ name: v })) });
      continue;
    }
    const kind = c.kind === 'datatype' ? 'datatype' : 'class';
    const names = new Set([...c.attributes, ...c.associations].map((m) => m.name));
    const stereotype = kind === 'datatype' ? 'D2Datatype' : names.has('id') && names.has('version') ? 'D2VersionedIdentifiable' : names.has('id') ? 'D2Identifiable' : 'D2Class';
    const el = addElement({ kind, key, name: c.name, pkg, stereotype, definition: c.definition, tags: { ...base, apxKind: c.kind } });
    el.generals = c.parents.map((p) => {
      const n = p.split('.').pop();
      if (classNames.has(n) && !model.isApds(n)) return apxKey(n);
      const stub = apdsStub(p);
      if (level === 'B') el.levelB.add(stub);
      return stub;
    });
    addMembers(model, c, el, levels, { apxKey, codeListKey, classNames });
  }
}

// Inline enumerations of a class, by the member path they belong to.
function inlineEnums(c) {
  return new Map(c.enumerations.filter((e) => !e.named).map((e) => [e.name.slice(c.name.length + 1), e]));
}

function addMembers(model, c, el, levels, ctx) {
  const level = levels.classLevel(c.name);
  const members = [...c.attributes, ...c.associations];
  const enums = inlineEnums(c);
  // Structures: every prefix of a member path becomes a generated class.
  const prefixes = [...new Set(members.flatMap((m) => {
    const parts = m.name.split('.');
    return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join('.'));
  }))].filter((p) => !p.includes('(any key)'));
  const holder = new Map([['', el]]);
  for (const p of prefixes.sort()) {
    const plain = `${c.name}${camelPath(p)}`;
    // A generated name never takes the name of a named APX class.
    const name = ctx.classNames.has(plain) ? `${plain}Structure` : plain;
    holder.set(p, addElement({ kind: 'class', key: `${el.pkg}::${name}`, name, pkg: el.pkg, stereotype: 'D2Class',
      definition: `A member structure of ${c.name}: ${c.name}.${p}.`, tags: { extensionLevel: level, generatedName: 'true', apxPath: `${c.name}.${p}` } }));
  }
  for (const m of members) {
    const parts = m.name.split('.');
    const leaf = parts.pop();
    const owner = holder.get(parts.join('.')) ?? el;
    const nested = holder.get(m.name);
    let type;
    let association = m.association;
    const tags = {};
    if (nested) {
      type = nested.key;
      association = true;
      if (!/^Structure/.test(m.type)) {
        const t = resolveApxType(model, m, enums, el, ctx, tags);
        if (t && !nested.generals.includes(t)) nested.generals.push(t);
      }
    } else {
      type = resolveApxType(model, m, enums, el, ctx, tags);
      if (REFERENCE_TYPES.has(m.targetName)) association = false;
    }
    m.notes.forEach((n) => { tags[n.replace(/-([a-z])/g, (_, x) => x.toUpperCase())] = 'true'; });
    owner.attributes.push({ name: leaf, type, ...multiplicity(m.multiplicity), definition: m.definition, association, tags });
  }
  // Prefixes with no member of their own (the items of a list schema).
  for (const p of prefixes) {
    if (members.some((m) => m.name === p)) continue;
    const parts = p.split('.');
    const leaf = parts.pop();
    const owner = holder.get(parts.join('.')) ?? el;
    owner.attributes.push({ name: leaf, type: holder.get(p).key, lower: '0', upper: '*', definition: `The items of ${c.name}.`, association: true, tags: {} });
  }
}

function multiplicity(text) {
  const [lower, upper] = String(text).split('..');
  return { lower, upper };
}

function resolveApxType(model, m, enums, el, ctx, tags) {
  const type = m.type;
  if (m.registries.length) tags.codeList = m.registries.join(' ');
  const enumMatch = type.match(/^(.+) \(enumeration\)$/);
  if (enumMatch) {
    const e = enums.get(m.name) ?? [...enums.values()].find((x) => x.name === enumMatch[1]);
    if (!e) { errors.push(`${el.name}.${m.name}: enumeration ${enumMatch[1]} not found`); return apxDatatype('String'); }
    const name = `${el.name}${camelPath(m.name)}Enum`;
    const key = `${el.pkg}::${name}`;
    if (!elements.has(key)) {
      addElement({ kind: 'enum', key, name, pkg: el.pkg, stereotype: 'D2Enumeration', definition: e.definition,
        tags: { extensionLevel: el.tags.extensionLevel, generatedName: 'true', apxPath: e.name }, literals: e.values.map((v) => ({ name: v })) });
    }
    return key;
  }
  const fixed = type.match(/^String \(fixed value "(.*)"\)$/);
  if (fixed) { tags.fixedValue = fixed[1]; return apxDatatype('String'); }
  const first = type.replace(/ \(code list [^)]*\)$/, '');
  if (m.registries.length === 1 && /^String$/.test(first)) return ctx.codeListKey[m.registries[0]];
  if (/ or /.test(first)) tags.alternatives = first;
  const t = first.split(' or ')[0];
  if (/^Map of /.test(t)) { tags.apxType = t; return apxDatatype('Object'); }
  if (/^Structure/.test(t)) return apxDatatype('Object');
  if (APX_DATATYPES[t]) return apxDatatype(t);
  if (t === 'Any') return apxDatatype('Object');
  const q = t.match(/^([A-Za-z]+)\.([A-Za-z0-9]+)$/);
  if (!q) { errors.push(`${el.name}.${m.name}: type "${type}" not understood`); return apxDatatype('Object'); }
  const name = q[2];
  if (model.isApds(name)) {
    const s = model.apds[name] ?? {};
    return apdsStub(t, Array.isArray(s.enum) ? 'enum' : s.type && s.type !== 'object' && !s.properties && !s.allOf ? 'datatype' : 'class');
  }
  if (!ctx.classNames.has(name)) { errors.push(`${el.name}.${m.name}: unknown class ${name}`); return apxDatatype('Object'); }
  return ctx.apxKey(name);
}

// ---------- ApdsAdditions (from spec/proposals) ----------

function proposalModel() {
  const dir = join(ROOT, 'spec', 'proposals', 'apds-additions');
  addPackage('ApdsAdditions', 'ApdsAdditions', null, 'The data elements APX describes in the APDS form (spec/proposals/apds-additions). Only the EquipmentTypeEnum values are requested of APDS; the rest are APX extensions offered for later adoption.');
  const docs = readdirSync(dir).filter((f) => f.endsWith('.yaml')).sort().map((f) => ({ file: f, ...yaml.load(readFileSync(join(dir, f), 'utf8')) }));
  const apdsDatatypes = new Set(JSON.parse(readFileSync(join(ROOT, 'spec', 'proposals', 'apds-4.1-vocabulary.json'), 'utf8')).datatypes);
  const proposed = new Map();
  for (const d of docs) for (const p of d.packages ?? []) {
    for (const c of p.classes ?? []) proposed.set(c.name, `ApdsAdditions::${p.name}::${c.name}`);
    for (const e of p.enumerations ?? []) proposed.set(e.name, `ApdsAdditions::${p.name}::${e.name}`);
  }
  const typeKey = (where, type) => {
    const m = String(type).match(/^([A-Z][A-Za-z0-9]*)\.([A-Z][A-Za-z0-9]*)(?: \(([A-Z][A-Za-z0-9]*)\.([A-Z][A-Za-z0-9]*)\))?$/);
    if (!m) { errors.push(`${where}: type "${type}" not understood`); return apxDatatype('Object'); }
    if (proposed.has(m[2])) return proposed.get(m[2]);
    return apdsStub(`${m[1]}.${m[2]}`, /Enum$/.test(m[2]) ? 'enum' : apdsDatatypes.has(m[2]) ? 'datatype' : 'class');
  };
  for (const d of docs) for (const p of d.packages ?? []) {
    const pkg = addPackage(`ApdsAdditions::${p.name}`, p.name, 'ApdsAdditions', `${p.location} (${p.status === 'new' ? 'new package' : 'existing APDS package'}).`);
    for (const c of p.classes ?? []) {
      const tags = { extensionLevel: c.level, tier: String(c.tier), change: c.change, apx: c.apx, source: `spec/proposals/apds-additions/${d.file}` };
      const el = addElement({ kind: 'class', key: proposed.get(c.name), name: c.name, pkg, stereotype: c.stereotype ?? 'D2Class',
        definition: c.definition, abstract: Boolean(c.abstract), tags });
      // Additions to an APDS class: a Level B extension of it.
      if (c.change === 'extend') {
        const stub = apdsStub(`${d.domain}.${c.name}`);
        el.generals.push(stub);
        el.levelB.add(stub);
      }
      if (c.parent) el.generals.push(typeKey(`${c.name}.parent`, c.parent));
      for (const a of c.attributes ?? []) {
        const ref = String(a.type).match(/\(([A-Za-z]+\.[A-Za-z0-9]+)\)$/);
        el.attributes.push({ name: a.name, type: typeKey(`${c.name}.${a.name}`, a.type), ...multiplicity(a.multiplicity), definition: a.definition,
          association: false, tags: { extensionLevel: c.level, ...(ref ? { referenceTarget: ref[1] } : {}) } });
      }
      for (const a of c.associations ?? []) {
        el.attributes.push({ name: a.end, type: typeKey(`${c.name}.${a.end}`, a.target), ...multiplicity(a.multiplicity), definition: a.definition,
          association: true, tags: { extensionLevel: c.level } });
      }
    }
    for (const e of p.enumerations ?? []) {
      const tags = { extensionLevel: e.level, tier: String(e.tier), change: e.change, apx: e.apx, source: `spec/proposals/apds-additions/${d.file}` };
      if (e.ask) tags.ask = e.ask;
      const el = addElement({ kind: 'enum', key: proposed.get(e.name), name: e.name, pkg, stereotype: 'D2Enumeration', definition: e.definition, tags,
        literals: (e.values ?? []).map((v) => ({ name: v.name, definition: v.definition })) });
      // New values for an APDS enumeration: a Level B extension of it.
      if (e.change === 'extend') {
        const stub = apdsStub(`${d.domain}.${e.name}`, 'enum');
        el.generals.push(stub);
        el.levelB.add(stub);
      }
    }
  }
  return docs;
}

// ---------- XMI ----------

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  .replace(/\r?\n/g, '&#10;').replace(/\t/g, '&#9;').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
const attrs = (o) => Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => ` ${k}="${esc(v)}"`).join('');

function comment(owner, text, pad) {
  if (!text) return [];
  return [`${pad}<ownedComment${attrs({ 'xmi:type': 'uml:Comment', 'xmi:id': id('EAID', `${owner}#comment`), body: text })}>`,
    `${pad}  <annotatedElement xmi:idref="${id('EAID', owner)}"/>`, `${pad}</ownedComment>`];
}

function multiplicityXml(owner, lower, upper, pad) {
  return [`${pad}<lowerValue${attrs({ 'xmi:type': 'uml:LiteralInteger', 'xmi:id': id('EAID', `${owner}#lower`), value: lower })}/>`,
    `${pad}<upperValue${attrs({ 'xmi:type': 'uml:LiteralUnlimitedNatural', 'xmi:id': id('EAID', `${owner}#upper`), value: upper })}/>`];
}

function elementXml(el, pad, assocs) {
  const xmiType = { class: 'uml:Class', enum: 'uml:Enumeration', datatype: 'uml:DataType' }[el.kind];
  const out = [`${pad}<packagedElement${attrs({ 'xmi:type': xmiType, 'xmi:id': id('EAID', el.key), name: el.name, visibility: 'public', isAbstract: el.abstract ? 'true' : undefined })}>`];
  out.push(...comment(el.key, el.definition, `${pad}  `));
  for (const g of el.generals) {
    out.push(`${pad}  <generalization${attrs({ 'xmi:type': 'uml:Generalization', 'xmi:id': id('EAID', `${el.key}->${g}`), general: id('EAID', g) })}/>`);
  }
  for (const a of el.attributes) {
    const pk = `${el.key}.${a.name}`;
    const assoc = a.association ? id('EAID', `${pk}#association`) : undefined;
    out.push(`${pad}  <ownedAttribute${attrs({ 'xmi:type': 'uml:Property', 'xmi:id': id('EAID', pk), name: a.name, visibility: 'public', association: assoc, aggregation: a.association && !elements.get(a.type)?.key.startsWith('APDS::') ? 'composite' : undefined })}>`);
    out.push(`${pad}    <type xmi:idref="${id('EAID', a.type)}"/>`, ...multiplicityXml(pk, a.lower, a.upper, `${pad}    `), ...comment(pk, a.definition, `${pad}    `), `${pad}  </ownedAttribute>`);
    if (assoc) assocs.push({ id: assoc, end: id('EAID', pk), owner: el.key, pk });
  }
  for (const l of el.literals) {
    const lk = `${el.key}=${l.name}`;
    out.push(`${pad}  <ownedLiteral${attrs({ 'xmi:type': 'uml:EnumerationLiteral', 'xmi:id': id('EAID', lk), name: l.name })}>`, ...comment(lk, l.definition, `${pad}    `), `${pad}  </ownedLiteral>`);
  }
  out.push(`${pad}</packagedElement>`);
  return out;
}

function associationXml(a, pad) {
  const other = id('EAID', `${a.pk}#source`);
  return [`${pad}<packagedElement${attrs({ 'xmi:type': 'uml:Association', 'xmi:id': a.id, visibility: 'public' })}>`,
    `${pad}  <memberEnd xmi:idref="${a.end}"/>`, `${pad}  <memberEnd xmi:idref="${other}"/>`,
    `${pad}  <ownedEnd${attrs({ 'xmi:type': 'uml:Property', 'xmi:id': other, visibility: 'public', association: a.id })}>`,
    `${pad}    <type xmi:idref="${id('EAID', a.owner)}"/>`, ...multiplicityXml(`${a.pk}#source`, '0', '*', `${pad}    `),
    `${pad}  </ownedEnd>`, `${pad}</packagedElement>`];
}

function packageXml(pkg, pad) {
  const assocs = [];
  const out = [`${pad}<packagedElement${attrs({ 'xmi:type': 'uml:Package', 'xmi:id': id('EAPK', pkg.key), name: pkg.name, visibility: 'public' })}>`];
  out.push(...comment(`pkg:${pkg.key}`, pkg.definition, `${pad}  `).map((l) => l.replace(id('EAID', `pkg:${pkg.key}`), id('EAPK', pkg.key))));
  for (const child of [...packages.values()].filter((p) => p.parent === pkg.key).sort((a, b) => (a.name < b.name ? -1 : 1))) out.push(...packageXml(child, `${pad}  `));
  for (const el of [...elements.values()].filter((e) => e.pkg === pkg.key).sort((a, b) => (a.name < b.name ? -1 : 1))) out.push(...elementXml(el, `${pad}  `, assocs));
  for (const a of assocs) out.push(...associationXml(a, `${pad}  `));
  out.push(`${pad}</packagedElement>`);
  return out;
}

function stereotypeXml() {
  const out = [];
  const tagName = (k) => k.replace(/[^A-Za-z0-9_]/g, '');
  for (const p of [...packages.values()].sort((a, b) => (a.key < b.key ? -1 : 1))) {
    out.push(`  <thecustomprofile:D2Package${attrs({ base_Package: id('EAPK', p.key) })}/>`);
  }
  for (const el of [...elements.values()].sort((a, b) => (a.key < b.key ? -1 : 1))) {
    const base = el.kind === 'enum' ? 'base_Enumeration' : el.kind === 'datatype' ? 'base_DataType' : 'base_Class';
    const tags = Object.fromEntries(Object.entries(el.tags).map(([k, v]) => [tagName(k), v]));
    out.push(`  <thecustomprofile:${el.stereotype}${attrs({ [base]: id('EAID', el.key), ...tags })}/>`);
    for (const g of [...el.levelB].sort()) out.push(`  <thecustomprofile:D2LevelBExtension${attrs({ base_Generalization: id('EAID', `${el.key}->${g}`) })}/>`);
    for (const a of el.attributes) {
      if (a.association) out.push(`  <thecustomprofile:D2Relation${attrs({ base_Association: id('EAID', `${el.key}.${a.name}#association`) })}/>`);
      const t = Object.fromEntries(Object.entries(a.tags).map(([k, v]) => [tagName(k), v]));
      if (Object.keys(t).length) out.push(`  <thecustomprofile:D2Attribute${attrs({ base_Property: id('EAID', `${el.key}.${a.name}`), ...t })}/>`);
    }
  }
  return out;
}

function render(version) {
  const roots = [...packages.values()].filter((p) => !p.parent).sort((a, b) => (a.name < b.name ? -1 : 1));
  return ['<?xml version="1.0" encoding="UTF-8"?>',
    `<!-- Generated by tools/build-uml.mjs from spec/dist/apx-v1.yaml, spec/registries/ and spec/proposals/. Do not edit by hand. APX ${esc(version)}. -->`,
    `<xmi:XMI xmi:version="2.1" xmlns:uml="http://schema.omg.org/spec/UML/2.1" xmlns:xmi="http://schema.omg.org/spec/XMI/2.1" xmlns:thecustomprofile="${PROFILE_NS}">`,
    '  <xmi:Documentation exporter="APX tools/build-uml.mjs" exporterVersion="1.0"/>',
    `  <uml:Model xmi:type="uml:Model" xmi:id="${id('EAPK', 'model')}" name="APX data elements" visibility="public">`,
    ...roots.flatMap((p) => packageXml(p, '    ')),
    '  </uml:Model>',
    ...stereotypeXml(),
    '</xmi:XMI>', ''].join('\n');
}

// ---------- checks ----------

/**
 * A strict well-formedness check for the XML this script writes: one root,
 * balanced and properly nested tags, quoted attributes, no duplicate
 * attribute, and no bare "<" or "&" in text or attribute values.
 *
 * @param {string} xml The document.
 * @returns {string[]} Problems found; empty when well formed.
 */
export function wellFormed(xml) {
  const problems = [];
  const stack = [];
  let roots = 0;
  const body = xml.replace(/^<\?xml[^?]*\?>\s*/, '').replace(/<!--[\s\S]*?-->/g, '');
  const token = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[A-Za-z_][\w:.-]*="[^"<]*")*)\s*(\/?)>|([^<]+)/g;
  let pos = 0;
  for (const m of body.matchAll(token)) {
    if (m.index !== pos) { problems.push(`unparsable markup at offset ${pos}`); break; }
    pos = m.index + m[0].length;
    if (m[5] !== undefined) {
      if (/&(?!(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(m[5])) problems.push(`bare & in text at offset ${m.index}`);
      if (m[5].trim() && !stack.length) problems.push('text outside the root element');
      continue;
    }
    const [, close, name, attrText, selfClose] = m;
    const names = [...attrText.matchAll(/([A-Za-z_][\w:.-]*)="([^"]*)"/g)];
    const dup = names.map((a) => a[1]).filter((a, i, all) => all.indexOf(a) !== i);
    if (dup.length) problems.push(`<${name}> repeats ${dup.join(', ')}`);
    names.filter((a) => /&(?!(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(a[2])).forEach((a) => problems.push(`bare & in ${name}@${a[1]}`));
    if (close) {
      const open = stack.pop();
      if (open !== name) { problems.push(`</${name}> closes <${open}>`); break; }
    } else if (!selfClose) {
      if (!stack.length) roots++;
      stack.push(name);
    } else if (!stack.length) roots++;
  }
  if (pos !== body.length) problems.push(`unparsable markup at offset ${pos}`);
  if (stack.length) problems.push(`unclosed <${stack.join('>, <')}>`);
  if (roots !== 1) problems.push(`${roots} root elements`);
  return problems;
}

function coverage(xml, model, docs) {
  const missing = [];
  const has = (type, name) => xml.includes(`xmi:type="${type}"`) && new RegExp(`xmi:type="${type}" xmi:id="[^"]+" name="${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`).test(xml);
  for (const c of model.classes) {
    const type = c.isEnum ? 'uml:Enumeration' : c.kind === 'datatype' ? 'uml:DataType' : 'uml:Class';
    if (!has(type, c.name)) missing.push(`APX ${c.name}`);
  }
  for (const c of model.classes) for (const e of c.enumerations.filter((x) => !x.named)) {
    const path = e.name.slice(c.name.length + 1);
    if (!has('uml:Enumeration', `${c.name}${camelPath(path)}Enum`)) missing.push(`APX enumeration ${e.name}`);
  }
  for (const r of Object.keys(model.registries)) if (!xml.includes(`codeList="${r}"`)) missing.push(`code list ${r}`);
  for (const d of docs) for (const p of d.packages ?? []) {
    for (const c of p.classes ?? []) if (!has('uml:Class', c.name)) missing.push(`proposal ${c.name}`);
    for (const e of p.enumerations ?? []) if (!has('uml:Enumeration', e.name)) missing.push(`proposal ${e.name}`);
  }
  // Every type reference resolves to an element in the file.
  const defined = new Set([...xml.matchAll(/xmi:id="([^"]+)"/g)].map((m) => m[1]));
  const dangling = [...new Set([...xml.matchAll(/(?:xmi:idref|general|association|base_[A-Za-z]+)="([^"]+)"/g)].map((m) => m[1]))].filter((x) => !defined.has(x));
  return [...missing.map((m) => `missing ${m}`), ...dangling.slice(0, 10).map((d) => `dangling reference ${d}`)];
}

function main() {
  const model = loadModel(ROOT);
  const alignment = loadAlignment(ROOT);
  const levels = assignLevels(model, alignment);
  apxModel(model, levels, alignment);
  const docs = proposalModel();
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const xml = render(pkg.version);
  errors.push(...wellFormed(xml).map((p) => `not well formed: ${p}`), ...coverage(xml, model, docs));
  if (errors.length) {
    console.error(`[uml] ${errors.length} problem(s):\n  ${errors.slice(0, 40).join('\n  ')}`);
    process.exit(1);
  }
  const current = existsSync(OUT) ? readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n') : '';
  if (CHECK && current !== xml) {
    console.error('[uml] spec/uml/apx-data-elements.xmi is stale; run npm run uml:build');
    process.exit(1);
  }
  if (!CHECK && current !== xml) { mkdirSync(OUT_DIR, { recursive: true }); writeFileSync(OUT, xml); }
  const count = (k) => [...elements.values()].filter((e) => e.kind === k).length;
  console.log(`[uml] ${packages.size} packages, ${count('class')} classes, ${count('enum')} enumerations, ${count('datatype')} datatypes, `
    + `${[...elements.values()].reduce((n, e) => n + e.attributes.length, 0)} attributes and association ends; well formed; every APX and proposed class and enumeration present`);
}

main();
