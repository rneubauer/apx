// Tests for the DATEX II level and naming helpers (node --test).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { codeListEnumName, camelPath, umlEnumName, assignLevels, loadAlignment } from './levels.mjs';
import { loadModel } from './model.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

test('a registry name becomes a singular UpperCamelCase enumeration ending in Enum', () => {
  assert.equal(codeListEnumName('apx-device-states', {}), 'DeviceStateEnum');
  assert.equal(codeListEnumName('apx-device-capabilities', {}), 'DeviceCapabilityEnum');
  assert.equal(codeListEnumName('apx-stay-compliance-statuses', {}), 'StayComplianceStatusEnum');
  assert.equal(codeListEnumName('apx-conformance-classes', {}), 'ConformanceClassEnum');
  assert.equal(codeListEnumName('apx-features', {}), 'FeatureEnum');
});

test('a name given in the alignment file wins', () => {
  assert.equal(codeListEnumName('apx-topics', { codeLists: { 'apx-topics': { enumeration: 'EventTopicEnum' } } }), 'EventTopicEnum');
});

test('member paths and inline enumerations get UpperCamelCase names of letters and digits', () => {
  assert.equal(camelPath('consumables.kind'), 'ConsumablesKind');
  assert.equal(camelPath('item.(any key)'), 'Item');
  assert.equal(umlEnumName({ named: false, owner: 'DeviceStatus', name: 'DeviceStatus.consumables.kind' }), 'DeviceStatusConsumablesKindEnum');
  assert.equal(umlEnumName({ named: true, owner: 'X', name: 'X' }), 'X');
});

test('levels: decorations are B, API resources C, APDS elements A', () => {
  const model = loadModel(ROOT);
  const levels = assignLevels(model, loadAlignment(ROOT));
  assert.equal(levels.classLevel('DeviceStatus'), 'B');
  assert.equal(levels.classLevel('DeviceDescription'), 'B');
  assert.equal(levels.classLevel('IntercomAttributes'), 'B', 'used only by a Level B class');
  assert.equal(levels.classLevel('EquipmentRecord'), 'B', 'specialises an APDS class');
  assert.equal(levels.classLevel('Command'), 'C');
  assert.equal(levels.classLevel('Device'), 'C');
  assert.equal(levels.classLevel('Session'), 'A');
  assert.equal(levels.codeListLevel('apx-device-states'), 'B');
  assert.equal(levels.codeListLevel('apx-command-types'), 'C');
});
