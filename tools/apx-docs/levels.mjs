/**
 * DATEX II extension levels (A, B, C) for every APX data element, and the
 * DATEX II form of each APX code list. Shared by the Data Dictionary
 * renderer and the UML generator so that both say the same thing.
 *
 * The rules (Part 10 §10.3) are applied in order; the hand-written file
 * spec/uml/datex-alignment.yaml may override a class with a reason.
 *
 *   A  an APDS 4.1 class, datatype or enumeration used as published.
 *   B  an APX element that a plain APDS reader can ignore: a decoration in
 *      the APDS `extensions` container, a specialisation of an APDS class,
 *      a member the APX overlay adds to an APDS class, or a class used only
 *      by such elements.
 *   C  an APX element with no place in an APDS payload: an API resource,
 *      request or response of APX's own.
 */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import yaml from 'js-yaml';

export const LEVELS = {
  A: 'Level A: APDS 4.1 used as published',
  B: 'Level B: extends APDS; an APDS reader ignores it',
  C: 'Level C: new; outside APDS payloads',
};

/**
 * Reads spec/uml/datex-alignment.yaml, the hand-written part of the DATEX II alignment.
 *
 * @param {string} root The repository root.
 * @returns {object} The parsed file, or an empty object when it is missing.
 */
export function loadAlignment(root) {
  const path = join(root, 'spec', 'uml', 'datex-alignment.yaml');
  return existsSync(path) ? yaml.load(readFileSync(path, 'utf8').replace(/\r\n/g, '\n')) ?? {} : {};
}

// The classes the APDS extensions container names as APX decorations.
function decorations(model) {
  const props = model.schemas.Extensions?.properties ?? {};
  return new Set(Object.values(props).map((p) => p.$ref?.split('/').pop()).filter(Boolean));
}

// For each APX class, the APX classes whose members refer to it.
function referrers(model) {
  const out = new Map();
  for (const c of model.classes) {
    for (const m of [...c.attributes, ...c.associations]) {
      const t = m.targetName;
      if (!t || model.isApds(t) || t === c.name) continue;
      (out.get(t) ?? out.set(t, new Set()).get(t)).add(c.name);
    }
    for (const p of c.parents) {
      const n = p.split('.').pop();
      if (!model.isApds(n)) (out.get(n) ?? out.set(n, new Set()).get(n)).add(c.name);
    }
  }
  return out;
}

/**
 * Assigns a DATEX II extension level to every APX class, member, enumeration and code list in the model.
 *
 * @param {object} model The model from loadModel().
 * @param {object} alignment The file from loadAlignment().
 * @returns {object} Lookups: classLevel(name), memberLevel(cls, member), enumLevel(enum), codeListLevel(name), apdsLevel(use), and `classes`, a Map of name to { level, reason }.
 */
export function assignLevels(model, alignment) {
  const overrides = alignment.levels ?? {};
  const deco = decorations(model);
  const refs = referrers(model);
  const classes = new Map();
  const apdsParent = (c) => c.parents.find((p) => model.isApds(p.split('.').pop()));
  for (const c of model.classes) {
    if (overrides[c.name]) classes.set(c.name, { level: overrides[c.name].level, reason: overrides[c.name].reason });
    else if (deco.has(c.name)) classes.set(c.name, { level: 'B', reason: 'decoration in the APDS extensions container' });
    else if (apdsParent(c)) classes.set(c.name, { level: 'B', reason: `specialises APDS ${apdsParent(c)}` });
  }
  // A class used only by Level B classes is part of their extension.
  let changed = true;
  while (changed) {
    changed = false;
    for (const c of model.classes) {
      if (classes.has(c.name)) continue;
      const users = [...(refs.get(c.name) ?? [])];
      if (!users.length || !users.every((u) => classes.get(u)?.level === 'B')) continue;
      classes.set(c.name, { level: 'B', reason: `used only by Level B ${users.sort().join(', ')}` });
      changed = true;
    }
  }
  for (const c of model.classes) if (!classes.has(c.name)) classes.set(c.name, { level: 'C', reason: 'APX resource, request or response' });

  const classLevel = (name) => classes.get(name)?.level ?? (model.isApds(name) ? 'A' : 'C');
  const enumLevel = (e) => classLevel(e.owner);
  const codeListUsers = new Map();
  for (const c of model.classes) {
    for (const m of [...c.attributes, ...c.associations]) for (const r of m.registries) (codeListUsers.get(r) ?? codeListUsers.set(r, new Set()).get(r)).add(classLevel(c.name));
  }
  // A code list carried by any Level B member travels in APDS payloads.
  const codeListLevel = (name) => alignment.codeLists?.[name]?.level ?? ((codeListUsers.get(name) ?? new Set()).has('B') ? 'B' : 'C');
  const apdsLevel = (use) => (use.added.length ? 'A (APX adds Level B members)' : 'A');
  return { classes, classLevel, memberLevel: (cls) => classLevel(cls.name), enumLevel, codeListLevel, apdsLevel };
}

/**
 * The DATEX II enumeration name for an APX code list: `apx-device-states` becomes `DeviceStateEnum`.
 * A name given in spec/uml/datex-alignment.yaml under `codeLists` wins.
 *
 * @param {string} registry The registry name, for example "apx-device-states".
 * @param {object} alignment The file from loadAlignment().
 * @returns {string} The UpperCamelCase enumeration name ending in Enum.
 */
export function codeListEnumName(registry, alignment) {
  const given = alignment.codeLists?.[registry]?.enumeration;
  if (given) return given;
  const words = registry.replace(/^apx-/, '').split('-');
  const last = words.length - 1;
  const w = words[last];
  words[last] = /ies$/.test(w) ? w.replace(/ies$/, 'y') : /(ss|us)es$/.test(w) ? w.replace(/es$/, '') : w.replace(/([^s])s$/, '$1');
  return `${words.map((w) => w[0].toUpperCase() + w.slice(1)).join('')}Enum`;
}

/**
 * A member path in UpperCamelCase: "consumables.kind" becomes "ConsumablesKind".
 *
 * @param {string} path A dotted member path.
 * @returns {string} The path as one UpperCamelCase word, letters and digits only.
 */
export function camelPath(path) {
  return path.split('.').filter((p) => p && p !== '(any key)').map((p) => p.replace(/[^A-Za-z0-9]/g, '')).filter(Boolean)
    .map((p) => p[0].toUpperCase() + p.slice(1)).join('');
}

/**
 * The UML name of an enumeration the OpenAPI defines inline on a member:
 * owner and member path in UpperCamelCase, ending in Enum
 * (DeviceStatus.consumables.kind becomes DeviceStatusConsumablesKindEnum).
 *
 * @param {object} e An enumeration from the model.
 * @returns {string} The name; a named enumeration keeps its own.
 */
export function umlEnumName(e) {
  return e.named ? e.name : `${e.owner}${camelPath(e.name.slice(e.owner.length + 1))}Enum`;
}
