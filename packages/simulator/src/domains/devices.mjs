/**
 * The Part 6 §6.9 device model and the §6.4a device messages: one
 * `Device` per piece of hardware (its live status from `sim.control`
 * joined with what it is, from the world and from the Part 26 equipment
 * decorations), the capability check commands go through, and the
 * history, metrics and message routes.
 *
 * Collections: deviceHistory (one status period per row; `_device`),
 * deviceMetrics (`_device`), deviceLogs (`_device`).
 *
 * World sections read: devices[] (the members of DeviceDescription beside
 * the control fields: deviceType, customType, capabilities, parentDevice,
 * owner, maintainer, operatingTimes, altDeviceIds, accessMethod,
 * credentialRef, networkAddress, connectorIndex and the type attribute
 * blocks; `history[]` of earlier periods), deviceMetrics[] and
 * deviceLogs[] (wire shape, `device` an id or a Reference).
 */
import { registryValues, registryDescription } from '../kernel/spec.mjs';
import { fail } from '../kernel/problems.mjs';
import { paginate, refOf, isRef, mls, parseInstant, wire } from './common.mjs';

const MESSAGE_TYPES = ['event', 'status', 'metric', 'log'];
const FEATURE = 'deviceMessages';
const STATE_TOPIC = 'apx.control.device.state.v1';

// Members a world device may carry that belong to DeviceDescription.
const DESCRIPTION_MEMBERS = [
  'deviceType', 'customType', 'role', 'manufacturer', 'model', 'serialNumber', 'firmwareVersion', 'softwareVersion',
  'macAddresses', 'installedAt', 'area', 'level', 'parentDevice', 'builtInto', 'connectorIndex', 'controls', 'capabilities',
  'owner', 'maintainer', 'operatingTimes', 'altDeviceIds', 'accessMethod', 'credentialRef', 'networkAddress',
  'cameraAttributes', 'intercomAttributes', 'barrierGateAttributes', 'displayAttributes', 'evChargerAttributes',
];
const REFERENCE_MEMBERS = { parentDevice: 'SupplementalEquipment', builtInto: 'SupplementalEquipment', owner: 'Organisation' };

/** "… Roles: a, b." / "… Commands: a, b." in a registry entry → the listed values. */
const listed = (description, label) => {
  const m = String(description ?? '').match(new RegExp(`${label}: ([A-Za-z, ]+)\\.`));
  return m ? m[1].split(',').map((s) => s.trim()).filter(Boolean) : [];
};

/** apx-equipment-roles value → apx-device-types value, as the device-type registry publishes it (Part 6 §6.9 rule 2). */
export const ROLE_TYPE = Object.fromEntries(
  registryValues('apx-device-types').flatMap((t) => listed(registryDescription('apx-device-types', t), 'Roles').map((r) => [r, t]))
);

/** apx-command-types value → the apx-device-capabilities value it needs (Part 6 §6.9 rule 5). */
export const COMMAND_CAPABILITY = Object.fromEntries(
  registryValues('apx-device-capabilities').flatMap((c) => listed(registryDescription('apx-device-capabilities', c), 'Commands').map((t) => [t, c]))
);

const asRef = (v, className) => (v == null ? undefined : isRef(v) ? v : refOf(v, className));
const deviceIdOf = (v) => (isRef(v) ? v.id : v);
const overlaps = (start, end, fromMs, toMs) => {
  if (fromMs !== undefined && end && Date.parse(end) < fromMs) return false;
  if (toMs !== undefined && Date.parse(start) >= toMs) return false;
  return true;
};
const newestFirst = (key) => (a, b) => (a[key] < b[key] ? 1 : a[key] > b[key] ? -1 : 0);

export default {
  name: 'devices',
  register(sim) {
    const history = () => sim.store.collection('deviceHistory');
    const metrics = () => sim.store.collection('deviceMetrics');
    const logs = () => sim.store.collection('deviceLogs');
    const devices = () => sim.control.devices();

    // ---------- seeding ----------

    sim.seed((world) => {
      for (const d of world.devices ?? []) {
        const own = Object.fromEntries(DESCRIPTION_MEMBERS.filter((k) => d[k] !== undefined).map((k) => [k, REFERENCE_MEMBERS[k] ? asRef(d[k], REFERENCE_MEMBERS[k]) : d[k]]));
        if (devices().has(d.id) && Object.keys(own).length) devices().update(d.id, (x) => ({ ...x, _description: own }), { bump: false });
        for (const p of d.history ?? []) history().insert({ ...p, device: refOf(d.id, 'SupplementalEquipment'), _device: d.id });
        const current = devices().get(d.id);
        if (current) {
          history().insert({
            device: refOf(d.id, 'SupplementalEquipment'),
            deviceState: current.deviceState,
            start: current.stateChangedTime ?? world.clock?.start,
            ...(current.fault ? { fault: { code: current.fault.code, ...(current.fault.displayText ? { displayText: current.fault.displayText } : {}) } } : {}),
            _device: d.id,
          });
        }
      }
      for (const m of world.deviceMetrics ?? []) {
        const id = deviceIdOf(m.device);
        metrics().insert({ ...m, device: refOf(id, 'SupplementalEquipment'), _device: id });
      }
      for (const l of world.deviceLogs ?? []) {
        const id = deviceIdOf(l.device);
        logs().insert({ ...l, device: refOf(id, 'SupplementalEquipment'), _device: id });
      }
    });

    // A state change closes the open period and opens the next (Part 6 §6.4a).
    sim.hooks.on('device.state', ({ device }) => {
      const now = device.stateChangedTime ?? sim.clock.now();
      for (const open of history().find((p) => p._device === device.id && !p.end)) history().update(open.id, (p) => ({ ...p, end: now }), { bump: false });
      history().insert({
        device: refOf(device.id, 'SupplementalEquipment'),
        deviceState: device.deviceState,
        start: now,
        ...(device.fault && ['fault', 'inoperative', 'outOfService'].includes(device.deviceState) ? { fault: { code: device.fault.code, ...(device.fault.displayText ? { displayText: device.fault.displayText } : {}) } } : {}),
        ...(typeof device.maintenanceMode === 'boolean' ? { maintenanceMode: device.maintenanceMode } : {}),
        _device: device.id,
      });
    });

    // ---------- the device model (§6.9) ----------

    /** What a device is: its Part 26 equipment decorations, overlaid by the world's own description, with the 0.17 aliases kept. */
    const describe = (id) => {
      const d = devices().get(id);
      const merged = { ...(sim.siteconfig?.deviceDescriptionOf?.(id) ?? {}), ...(d?._description ?? {}) };
      if (!merged.deviceType && merged.role && ROLE_TYPE[merged.role]) merged.deviceType = ROLE_TYPE[merged.role];
      if (merged.parentDevice && !merged.builtInto) merged.builtInto = merged.parentDevice;
      if (merged.builtInto && !merged.parentDevice) merged.parentDevice = merged.builtInto;
      if (!merged.name && d?.name) merged.name = typeof d.name === 'string' ? mls(d.name) : d.name;
      return merged;
    };

    const parentOf = (id) => describe(id).parentDevice?.id;

    const childrenOf = (id) => {
      const ids = new Set([...devices().all().map((x) => x.id), ...(sim.siteconfig?.equipment().all().map((x) => x.id) ?? [])]);
      return [...ids].filter((x) => x !== id && parentOf(x) === id).sort().map((x) => refOf(x, 'SupplementalEquipment'));
    };

    const acceptedFor = (ctx, capabilities) => {
      if (!ctx.principal.has('apx.control:execute')) return [];
      return registryValues('apx-command-types').filter((c) => COMMAND_CAPABILITY[c] && capabilities.includes(COMMAND_CAPABILITY[c]));
    };

    const deviceView = (ctx, d) => {
      const desc = describe(d.id);
      const children = childrenOf(d.id);
      const version = sim.siteconfig?.equipment().get(d.id)?.version;
      return {
        id: d.id,
        ...(Number.isInteger(version) ? { version } : {}),
        ...sim.control.deviceStatus(d),
        ...desc,
        ...(children.length ? { childDevices: children } : {}),
        ...(Array.isArray(desc.capabilities) ? { acceptedCommands: acceptedFor(ctx, desc.capabilities) } : {}),
      };
    };

    /** Part 6 §6.9 rule 5: a device that declares capabilities refuses a command that needs one it lacks. */
    const checkCapability = (node, commandType) => {
      if (node?.kind !== 'device') return;
      const capabilities = describe(node.id).capabilities;
      const needed = COMMAND_CAPABILITY[commandType];
      if (!Array.isArray(capabilities) || !needed || capabilities.includes(needed)) return;
      fail('capability-not-supported', `${commandType} needs the capability ${needed}; device ${node.id} declares ${capabilities.join(', ') || 'none'}. Nothing was dispatched.`);
    };

    const requireGranted = (ctx, places) => {
      for (const id of places) {
        if (!ctx.principal.hasGrant || !ctx.hierarchy.covers(ctx.principal.places, id)) fail('insufficient-grant', `Place ${id} is not in the token's apx_places grant.`);
      }
    };

    const visibleDevice = (ctx, id) => {
      const d = devices().get(id);
      if (!d) fail('target-not-found', `No SupplementalEquipment ${id} visible to this credential.`);
      if (!ctx.principal.hasGrant || !ctx.hierarchy.covers(ctx.principal.places, d.id)) {
        fail('insufficient-grant', `SupplementalEquipment ${d.id} is at place ${d._place}, outside the token's apx_places grant.`);
      }
      return d;
    };

    sim.on('get-apx-v1-devices', (ctx) => {
      const places = ctx.query.list('place');
      requireGranted(ctx, places);
      const q = (k) => ctx.query.get(k);
      const rows = devices()
        .find((d) => {
          if (!ctx.principal.hasGrant || !ctx.hierarchy.covers(ctx.principal.places, d.id)) return false;
          if (places.length && !places.some((p) => ctx.hierarchy.within(d.id, p))) return false;
          if (q('deviceState') && d.deviceState !== q('deviceState')) return false;
          if (q('deviceType') && describe(d.id).deviceType !== q('deviceType')) return false;
          if (q('capability') && !(describe(d.id).capabilities ?? []).includes(q('capability'))) return false;
          if (q('parentDevice') && parentOf(d.id) !== q('parentDevice')) return false;
          return true;
        })
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((d) => deviceView(ctx, d));
      return paginate(ctx, rows);
    });

    sim.on('get-apx-v1-devices-id', (ctx) => deviceView(ctx, visibleDevice(ctx, ctx.params.id)));

    // ---------- device messages (§6.4a) ----------

    const requireFeature = () => {
      if (!(sim.world.features ?? []).includes(FEATURE)) fail('target-not-found', `This host does not offer the ${FEATURE} feature (Part 6 §6.4a).`);
    };

    const windowOf = (ctx) => ({ fromMs: parseInstant(ctx.query.get('from'), 'from'), toMs: parseInstant(ctx.query.get('to'), 'to') });

    const periodsOf = (id, { fromMs, toMs }) =>
      history()
        .find((p) => p._device === id && overlaps(p.start, p.end, fromMs, toMs))
        .sort(newestFirst('start'))
        .map(({ device, deviceState, start, end, fault, maintenanceMode }) => ({
          device,
          deviceState,
          start,
          ...(end ? { end } : {}),
          ...(fault ? { fault } : {}),
          ...(typeof maintenanceMode === 'boolean' ? { maintenanceMode } : {}),
        }));

    const metricsOf = (id, { fromMs, toMs }, name) =>
      metrics()
        .find((m) => m._device === id && (!name || m.name === name) && overlaps(m.start, m.end, fromMs, toMs))
        .sort(newestFirst('end'))
        .map(wire)
        .map(({ id: _id, version: _v, recordInfo: _r, ...m }) => m);

    /** Events published about the device: alerts on it, its state changes, anything whose subject it is. */
    const eventsOf = (id) =>
      sim.events.outbox
        .map((r) => r.envelope)
        .filter((e) => e.device?.id === id || e.subject?.id === id || e.data?.source?.device?.id === id);

    sim.on('get-apx-v1-devices-id-history', (ctx) => {
      requireFeature();
      const d = visibleDevice(ctx, ctx.params.id);
      return paginate(ctx, periodsOf(d.id, windowOf(ctx)));
    });

    sim.on('get-apx-v1-devices-id-metrics', (ctx) => {
      requireFeature();
      const d = visibleDevice(ctx, ctx.params.id);
      return paginate(ctx, metricsOf(d.id, windowOf(ctx), ctx.query.get('name')));
    });

    sim.on('get-apx-v1-devices-id-messages', (ctx) => {
      requireFeature();
      const d = visibleDevice(ctx, ctx.params.id);
      const types = ctx.query.list('type');
      const bad = types.find((t) => !MESSAGE_TYPES.includes(t));
      if (bad) fail('invalid-request', `type ${bad} is not one of ${MESSAGE_TYPES.join(', ')}.`, { errors: [{ pointer: '?type', detail: 'unknown message type' }] });
      const want = new Set(types.length ? types : MESSAGE_TYPES);
      const { fromMs, toMs } = windowOf(ctx);
      const inWindow = (t) => (fromMs === undefined || Date.parse(t) >= fromMs) && (toMs === undefined || Date.parse(t) < toMs);
      const device = refOf(d.id, 'SupplementalEquipment');
      const out = [];
      if (want.has('event')) {
        for (const e of eventsOf(d.id)) {
          if (e.type === STATE_TOPIC) continue; // a state change is the status period below, not a second message
          out.push({ messageType: 'event', time: e.time, device, event: e });
        }
      }
      if (want.has('status')) for (const p of periodsOf(d.id, {})) out.push({ messageType: 'status', time: p.start, device, status: p });
      if (want.has('metric')) for (const m of metricsOf(d.id, {})) out.push({ messageType: 'metric', time: m.end, device, metric: m });
      if (want.has('log')) {
        for (const l of logs().find((x) => x._device === d.id)) {
          const { time, level, code, text: line, session, credential, assignedRight, observation } = l;
          out.push({ messageType: 'log', time, device, log: { level, ...(code ? { code } : {}), text: line }, ...(session ? { session } : {}), ...(credential ? { credential } : {}), ...(assignedRight ? { assignedRight } : {}), ...(observation ? { observation } : {}) });
        }
      }
      return paginate(ctx, out.filter((m) => inWindow(m.time)).sort(newestFirst('time')));
    });

    // ---------- injectors ----------

    sim.injector('deviceMetric', ({ device, name, value, unit = 'count', start, end }) => {
      if (!devices().has(device)) throw new Error(`no device ${device}`);
      if (!name || typeof value !== 'number') throw new Error('deviceMetric needs name and a numeric value');
      const row = metrics().insert({ device: refOf(device, 'SupplementalEquipment'), name, value, unit, start: start ?? sim.clock.now(), end: end ?? sim.clock.now(), _device: device });
      return wire(row);
    });
    sim.injector('deviceLog', ({ device, level = 'info', code, text, time }) => {
      if (!devices().has(device)) throw new Error(`no device ${device}`);
      if (!text) throw new Error('deviceLog needs text');
      const row = logs().insert({ device: refOf(device, 'SupplementalEquipment'), level, ...(code ? { code } : {}), text, time: time ?? sim.clock.now(), _device: device });
      return wire(row);
    });

    sim.devices = { describe, deviceView, checkCapability, childrenOf, ROLE_TYPE, COMMAND_CAPABILITY };
  },
};
