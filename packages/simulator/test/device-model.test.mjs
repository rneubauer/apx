/**
 * The Part 6 §6.9 device model and the §6.4a device messages: one Device
 * joining status and description, the deprecated aliases still served,
 * parent and child devices, the capability refusal, the history, metrics
 * and message routes, and the 0.18 command types.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { Simulator } from '../src/index.mjs';

const id = (prefix, n) => `${prefix}000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const LANE_2 = id('b2', 2);
const EXIT_GATE = id('c1', 2);
const PAY_STATION = id('c1', 3);
const LANE_DISPLAY = id('c1', 4);
const DISPENSER = id('c1', 6);
const CHARGER = id('c1', 60);
const CONNECTOR_1 = id('c1', 61);
const ref = (i, className = 'SupplementalEquipment') => ({ id: i, className });

let sim;
let key = 0;
const call = (method, path, body, { token = 'default', headers = {} } = {}) =>
  sim.request(method, path, { body, token, headers: method === 'POST' && path === '/v1/commands' ? { 'idempotency-key': `dm-${(key += 1)}`, ...headers } : headers });
const slug = (res) => (typeof res.body?.type === 'string' ? res.body.type.split('/').pop() : null);
const inject = (body) => sim.request('POST', '/sim/inject', { body });
const command = (commandType, target, extra = {}) => call('POST', '/v1/commands', { commandType, target: ref(target), ...extra });

beforeEach(() => {
  sim = new Simulator({ world: 'apx-control' });
  sim.clock.set('2026-09-24T18:00:00Z');
});

test('a Device joins the 0.17 status members with what the device is, and lists the commands it accepts', async () => {
  const r = await call('GET', `/v1/devices/${EXIT_GATE}`);
  assert.equal(r.status, 200);
  const d = r.body;
  assert.equal(d.id, EXIT_GATE);
  assert.deepEqual(d.device, ref(EXIT_GATE), 'the DeviceStatus members are unchanged');
  assert.equal(d.deviceState, 'available');
  assert.equal(d.deviceType, 'barrierGate');
  assert.equal(d.role, 'gate', 'the deprecated role is still served beside deviceType');
  assert.deepEqual(d.capabilities, ['openGate', 'closeGate', 'setState', 'restart']);
  assert.deepEqual(d.acceptedCommands.sort(), ['closeGate', 'closeLane', 'courtesyExit', 'holdGateOpen', 'restartDevice', 'setDeviceState', 'vendGate']);
  assert.equal(d.networkAddress, '10.20.4.17:8443');
  assert.equal(d.credentialRef, 'lakeside/gate-02');
  assert.doesNotMatch(JSON.stringify(d), /password|secret|token/i, 'a device carries no secret');
  const readOnly = await call('GET', `/v1/devices/${EXIT_GATE}`, undefined, { token: '<apx.control:read>' });
  assert.deepEqual(readOnly.body.acceptedCommands, [], 'a caller that may execute nothing is offered nothing');
  const plain = await call('GET', `/v1/devices/${LANE_DISPLAY}`);
  assert.equal(plain.body.acceptedCommands, undefined, 'no capabilities declared, no acceptedCommands');
  const byType = await call('GET', '/v1/devices?deviceType=paymentKiosk');
  assert.deepEqual(byType.body.data.map((x) => x.id), [PAY_STATION]);
  const byCapability = await call('GET', '/v1/devices?capability=issueTicket');
  assert.deepEqual(byCapability.body.data.map((x) => x.id), [DISPENSER]);
  assert.deepEqual(sim.contractViolations, []);
});

test('parent and child devices: a charger lists its connectors, each names its parent and its connector index', async () => {
  const charger = (await call('GET', `/v1/devices/${CHARGER}`)).body;
  assert.equal(charger.deviceType, 'evCharger');
  assert.deepEqual(charger.childDevices.map((c) => c.id), [CONNECTOR_1, id('c1', 62)]);
  const children = (await call('GET', `/v1/devices?parentDevice=${CHARGER}`)).body.data;
  assert.equal(children.length, 2);
  assert.deepEqual(children[0].parentDevice, ref(CHARGER));
  assert.deepEqual(children[0].builtInto, ref(CHARGER), 'the deprecated builtInto names the same device');
  assert.equal(children[0].connectorIndex, 1);
  assert.deepEqual(sim.contractViolations, []);
});

test('a device that declares capabilities refuses a command that needs one it lacks; one that declares none is not checked', async () => {
  const before = (await call('GET', '/v1/commands')).body.meta.total;
  const refused = await command('captureImage', EXIT_GATE);
  assert.equal(refused.status, 422);
  assert.equal(slug(refused), 'capability-not-supported');
  assert.equal((await call('GET', '/v1/commands')).body.meta.total, before, 'nothing was created or dispatched');
  assert.equal((await command('vendGate', EXIT_GATE)).status, 202, 'a command it has the capability for goes through');
  const unchecked = await command('captureImage', LANE_DISPLAY);
  assert.equal(unchecked.status, 202, 'no capabilities member, no check (additive)');
  assert.equal((await call('POST', '/v1/commands', { commandType: 'vendGate', target: ref(LANE_2, 'VehicularAccess') }, { headers: { 'idempotency-key': 'lane' } })).status, 202, 'a lane target is not checked');
});

test('the 0.18 command types: closeGate releases a hold, issueTicket and captureImage carry their result, activateCharger needs minutes or kWh', async () => {
  const hold = await call('POST', '/v1/commands', { commandType: 'holdGateOpen', target: ref(LANE_2, 'VehicularAccess') }, { headers: { 'idempotency-key': 'hold' } });
  sim.clock.advance('PT61S'); // this world dispatches a hold after a minute
  assert.equal((await call('GET', `/v1/commands/${hold.body.id}`)).body.status, 'executing');
  await command('closeGate', EXIT_GATE);
  sim.clock.advance('PT5S');
  const released = (await call('GET', `/v1/commands/${hold.body.id}`)).body;
  assert.equal(released.status, 'succeeded');
  assert.match(released.statusHistory.at(-1).detail, /closeGate/);

  const ticket = await command('issueTicket', DISPENSER);
  sim.clock.advance('PT5S');
  const issued = (await call('GET', `/v1/commands/${ticket.body.id}`)).body;
  assert.equal(issued.status, 'succeeded');
  assert.match(issued.result.ticketNumber, /^T-\d+/);
  assert.equal(issued.result.session.className, 'Session');

  const still = await command('captureImage', LANE_DISPLAY);
  sim.clock.advance('PT5S');
  assert.match((await call('GET', `/v1/commands/${still.body.id}`)).body.result.image, /^https:\/\//);

  assert.equal(slug(await command('activateCharger', CONNECTOR_1, { parameters: { minutes: 30, kWh: 5 } })), 'invalid-request');
  assert.equal(slug(await command('activateCharger', CONNECTOR_1, { parameters: {} })), 'invalid-request');
  assert.equal(slug(await command('activateCharger', CONNECTOR_1, { parameters: { kWh: -1 } })), 'invalid-request');
  assert.equal((await command('activateCharger', CONNECTOR_1, { parameters: { kWh: 10, connectorIndex: 1 } })).status, 202);
  assert.deepEqual(sim.contractViolations, []);
});

test('commands carry the session, credential, right and observation they act for, as links only', async () => {
  const r = await command('vendGate', EXIT_GATE, { session: ref(id('c4', 1), 'Session'), observation: ref(id('f3', 1), 'Observation') });
  assert.equal(r.status, 202);
  assert.deepEqual(r.body.session, ref(id('c4', 1), 'Session'));
  assert.deepEqual(r.body.observation, ref(id('f3', 1), 'Observation'));
});

test('history: a state change closes the open period and opens the next; from and to keep the overlapping ones', async () => {
  const first = (await call('GET', `/v1/devices/${PAY_STATION}/history`)).body.data;
  assert.equal(first.length, 2);
  assert.equal(first[0].deviceState, 'fault');
  assert.equal(first[0].end, undefined, 'the period in progress has no end');
  assert.equal(first[1].end, '2026-09-24T17:17:40Z');
  sim.clock.set('2026-09-24T18:30:00Z');
  await inject({ kind: 'deviceState', device: PAY_STATION, state: 'available' });
  const after = (await call('GET', `/v1/devices/${PAY_STATION}/history`)).body.data;
  assert.equal(after.length, 3);
  assert.deepEqual([after[0].deviceState, after[0].start, after[0].end], ['available', '2026-09-24T18:30:00Z', undefined]);
  assert.equal(after[1].end, '2026-09-24T18:30:00Z', 'the fault period is closed when the next opens');
  const window = (await call('GET', `/v1/devices/${PAY_STATION}/history?from=2026-09-24T18:00:00Z&to=2026-09-24T18:10:00Z`)).body.data;
  assert.deepEqual(window.map((p) => p.deviceState), ['fault']);
  assert.equal((await call('GET', `/v1/devices/${id('c1', 255)}/history`)).status, 404);
  assert.deepEqual(sim.contractViolations, []);
});

test('metrics: named counters with value, unit and period, narrowed by name and window', async () => {
  const all = (await call('GET', `/v1/devices/${EXIT_GATE}/metrics`)).body.data;
  assert.deepEqual(all.map((m) => m.name).sort(), ['availability', 'gateVends']);
  const vends = (await call('GET', `/v1/devices/${EXIT_GATE}/metrics?name=gateVends`)).body.data;
  assert.deepEqual(vends.map(({ value, unit }) => ({ value, unit })), [{ value: 412, unit: 'count' }]);
  await inject({ kind: 'deviceMetric', device: EXIT_GATE, name: 'gateVends', value: 37, start: '2026-09-24T00:00:00Z', end: '2026-09-24T18:00:00Z' });
  const recent = (await call('GET', `/v1/devices/${EXIT_GATE}/metrics?name=gateVends&from=2026-09-24T06:00:00Z`)).body.data;
  assert.deepEqual(recent.map((m) => m.value), [37]);
  assert.deepEqual(sim.contractViolations, []);
});

test('messages: one query across events, status, metrics and logs; an alert is an event about its device', async () => {
  sim.clock.set('2026-09-24T18:05:00Z');
  await inject({ kind: 'deviceFault', device: EXIT_GATE, code: 'B7', displayText: 'arm sensor disagrees' });
  const all = (await call('GET', `/v1/devices/${EXIT_GATE}/messages`)).body.data;
  assert.deepEqual([...new Set(all.map((m) => m.messageType))].sort(), ['event', 'metric', 'status']);
  const events = (await call('GET', `/v1/devices/${EXIT_GATE}/messages?type=event`)).body.data;
  const alert = events.find((m) => m.event.type === 'apx.alert.raised.v1');
  assert.ok(alert, 'the deviceFault alert is an event message of the device');
  assert.deepEqual(alert.event.device, ref(EXIT_GATE));
  assert.equal(alert.event.messageType, 'event');
  const state = sim.events.outbox.map((r) => r.envelope).find((e) => e.type === 'apx.control.device.state.v1');
  assert.equal(state.messageType, 'status', 'a state change is a status message');
  const logs = (await call('GET', `/v1/devices/${PAY_STATION}/messages?type=log`)).body.data;
  assert.deepEqual(logs.map((m) => m.log.level), ['warning', 'error']);
  const bounded = (await call('GET', `/v1/devices/${PAY_STATION}/messages?type=log,status&from=2026-09-24T17:17:39Z&to=2026-09-24T18:00:00Z`)).body.data;
  assert.deepEqual(bounded.map((m) => m.messageType), ['status', 'log']);
  assert.equal(slug(await call('GET', `/v1/devices/${PAY_STATION}/messages?type=chatter`)), 'invalid-request');
  assert.deepEqual(sim.contractViolations, []);
});

test('a host that does not offer deviceMessages does not serve the message routes', async () => {
  sim = new Simulator({ world: 'apx-site-config' });
  assert.equal(slug(await call('GET', `/v1/devices/${EXIT_GATE}/history`)), 'target-not-found');
  assert.equal(slug(await call('GET', `/v1/devices/${EXIT_GATE}/messages`)), 'target-not-found');
});

test('the deprecated equipment detail is still served, and the device decoration beside it agrees', async () => {
  sim = new Simulator({ world: 'apx-site-config' });
  sim.clock.set('2026-10-18T09:00:00Z');
  const intercom = (await call('GET', `/v1/equipment/${id('c1', 5)}`)).body;
  const detail = intercom.extensions['apds-ext:apx:equipment-detail@1.0'];
  const device = intercom.extensions['apds-ext:apx:device@1.0'];
  assert.equal(detail.role, 'intercom');
  assert.equal(device.deviceType, 'intercom', 'every role maps onto one device type');
  assert.deepEqual(device.parentDevice, detail.builtInto, 'parentDevice names what builtInto names');
  assert.deepEqual(device.builtInto, detail.builtInto);
  const asDevice = (await call('GET', `/v1/devices/${id('c1', 5)}`)).body;
  assert.equal(asDevice.deviceType, 'intercom');
  assert.deepEqual(asDevice.parentDevice, detail.builtInto);
  const parent = (await call('GET', `/v1/devices/${detail.builtInto.id}`)).body;
  assert.ok(parent.childDevices.some((c) => c.id === id('c1', 5)), 'the host lists the device built into it');
  assert.deepEqual(sim.contractViolations, []);
});
