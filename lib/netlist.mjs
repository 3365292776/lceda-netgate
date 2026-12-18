// JLCEDA Pro netlist parsing + authoritative pin-level comparison.
// Netlist source: eda.sch_Netlist.getNetlist('JLCEDA') / eda.pcb_Net.getNetlist('JLCEDA').
// Actual shape (v2.0.0, client 4.1.128): { version, projectId, components: { <internalId>: { props, pinInfoMap } }, ... }
// components is a DICTIONARY keyed by internal ids (e.g. gge1), not an array.

export class NetlistFormatError extends Error {
  constructor(message) {
    super(message);
    this.name = 'NetlistFormatError';
  }
}

function cmp(a, b) {
  return String(a).localeCompare(String(b), 'en', { numeric: true, sensitivity: 'variant' });
}

/** Normalize a net name: trim, strip repeated outer single quotes (e.g. "'H1_COM0'" -> "H1_COM0"), empty -> null. */
export function normalizeNetName(raw) {
  if (raw === null || raw === undefined) return null;
  let s = String(raw).trim();
  while (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) {
    s = s.slice(1, -1).trim();
  }
  if (s === '') return null;
  return s;
}

function strOrNull(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

export function parseJlcNetlist(text, side) {
  const label = side === 'schematic' ? '原理图网表' : 'PCB 网表';
  if (typeof text !== 'string' || text.trim() === '') {
    throw new NetlistFormatError(`${label}为空（API 未返回字符串或长度为 0）`);
  }
  let json;
  try {
    json = JSON.parse(text);
  } catch (e) {
    throw new NetlistFormatError(`${label}不是合法 JSON：${e.message}`);
  }
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    throw new NetlistFormatError(`${label}顶层不是对象`);
  }
  const compsRaw = json.components;
  if (!compsRaw || typeof compsRaw !== 'object' || Array.isArray(compsRaw)) {
    throw new NetlistFormatError(`${label}缺少 components 字段，或 components 不是对象（实际类型：${Array.isArray(compsRaw) ? 'array' : typeof compsRaw}）`);
  }
  const compIds = Object.keys(compsRaw);
  if (compIds.length === 0) {
    throw new NetlistFormatError(`${label}的 components 为空（0 个器件）`);
  }

  const components = new Map();
  const pins = new Map();
  const netsMap = new Map();

  for (const cid of compIds) {
    const c = compsRaw[cid];
    if (!c || typeof c !== 'object') throw new NetlistFormatError(`${label}器件 ${cid} 数据不是对象`);
    const props = c.props && typeof c.props === 'object' ? c.props : {};
    const refdes = strOrNull(props.Designator);
    if (!refdes) throw new NetlistFormatError(`${label}存在缺少 Designator 的器件（内部 id=${cid}）`);
    if (components.has(refdes)) throw new NetlistFormatError(`${label}存在重复位号 ${refdes}`);
    const pinInfoMap = c.pinInfoMap;
    if (!pinInfoMap || typeof pinInfoMap !== 'object' || Array.isArray(pinInfoMap)) {
      throw new NetlistFormatError(`${label}器件 ${refdes} 缺少 pinInfoMap`);
    }

    const comp = {
      id: cid,
      refdes,
      name: strOrNull(props.Name),
      value: strOrNull(props.Value),
      footprint: strOrNull(props.Footprint),
      pins: []
    };

    for (const [pk, pv] of Object.entries(pinInfoMap)) {
      const p = pv && typeof pv === 'object' ? pv : {};
      const pinNo = strOrNull(p.number) || String(pk);
      const key = `${refdes}.${pinNo}`;
      if (pins.has(key)) throw new NetlistFormatError(`${label}存在重复引脚标识 ${key}（引脚号在器件内不唯一）`);
      const net = normalizeNetName(p.net);
      const pinObj = { key, refdes, pin: pinNo, name: strOrNull(p.name), net };
      pins.set(key, pinObj);
      comp.pins.push(pinObj);
      if (net !== null) {
        if (!netsMap.has(net)) netsMap.set(net, []);
        netsMap.get(net).push(key);
      }
    }
    comp.pins.sort((a, b) => cmp(a.pin, b.pin));
    components.set(refdes, comp);
  }

  const nets = new Map();
  for (const [net, list] of netsMap) nets.set(net, list.slice().sort(cmp));

  const singleEnded = [];
  for (const [net, list] of nets) {
    if (list.length === 1) singleEnded.push({ net, pin: list[0] });
  }
  singleEnded.sort((a, b) => cmp(a.net, b.net));

  let pinsWithNet = 0;
  for (const p of pins.values()) if (p.net !== null) pinsWithNet++;

  return {
    side,
    version: json.version !== undefined ? json.version : null,
    projectId: json.projectId !== undefined ? json.projectId : null,
    components,
    pins,
    nets,
    singleEnded,
    stats: {
      components: components.size,
      refdes: components.size,
      pins: pins.size,
      pinsWithNet,
      pinsWithoutNet: pins.size - pinsWithNet,
      nets: nets.size,
      singleEndedNets: singleEnded.length
    }
  };
}

/**
 * Authoritative pin-level comparison between schematic netlist and PCB netlist.
 * Diff types: net (pin membership differs), pin (pin exists on one side only), component (refdes on one side only).
 */
export function compareNetlists(sch, pcb) {
  const diffs = [];

  for (const refdes of [...new Set([...sch.components.keys(), ...pcb.components.keys()])].sort(cmp)) {
    const a = sch.components.get(refdes);
    const b = pcb.components.get(refdes);
    if (a && !b) {
      diffs.push({
        kind: 'component', id: `component:${refdes}`, type: 'Component', object: refdes, onlyIn: 'schematic',
        schPins: a.pins.length, pcbPins: null, detail: `器件 ${refdes} 仅存在于原理图网表（${a.pins.length} 个引脚）`
      });
      continue;
    }
    if (!a && b) {
      diffs.push({
        kind: 'component', id: `component:${refdes}`, type: 'Component', object: refdes, onlyIn: 'pcb',
        schPins: null, pcbPins: b.pins.length, detail: `器件 ${refdes} 仅存在于 PCB 网表（${b.pins.length} 个引脚）`
      });
      continue;
    }
    const aPinSet = new Set(a.pins.map((p) => p.pin));
    const bPinSet = new Set(b.pins.map((p) => p.pin));
    for (const pin of [...new Set([...aPinSet, ...bPinSet])].sort(cmp)) {
      if (aPinSet.has(pin) && !bPinSet.has(pin)) {
        diffs.push({
          kind: 'pin', id: `pin:${refdes}.${pin}`, type: 'Pin', object: `${refdes}.${pin}`, onlyIn: 'schematic',
          detail: `引脚 ${refdes}.${pin} 仅存在于原理图网表`
        });
      } else if (!aPinSet.has(pin) && bPinSet.has(pin)) {
        diffs.push({
          kind: 'pin', id: `pin:${refdes}.${pin}`, type: 'Pin', object: `${refdes}.${pin}`, onlyIn: 'pcb',
          detail: `引脚 ${refdes}.${pin} 仅存在于 PCB 网表`
        });
      }
    }
  }

  for (const net of [...new Set([...sch.nets.keys(), ...pcb.nets.keys()])].sort(cmp)) {
    const a = sch.nets.get(net) || [];
    const b = pcb.nets.get(net) || [];
    const aSet = new Set(a);
    const bSet = new Set(b);
    const onlyInSchematic = a.filter((p) => !bSet.has(p));
    const onlyInPcb = b.filter((p) => !aSet.has(p));
    if (onlyInSchematic.length === 0 && onlyInPcb.length === 0) continue;
    let onlyIn = 'both';
    if (a.length === 0) onlyIn = 'pcb';
    else if (b.length === 0) onlyIn = 'schematic';
    const ev = [];
    if (onlyInSchematic.length) ev.push(`仅原理图: ${onlyInSchematic.join(', ')}`);
    if (onlyInPcb.length) ev.push(`仅 PCB: ${onlyInPcb.join(', ')}`);
    diffs.push({
      kind: 'net', id: `net:${net}`, type: 'NET', object: net, onlyIn,
      net1: a, net2: b, onlyInSchematic, onlyInPcb,
      detail: `网络 ${net} 引脚成员不一致（${ev.join('；')}）`
    });
  }

  const order = { net: 0, pin: 1, component: 2 };
  diffs.sort((x, y) => (order[x.kind] - order[y.kind]) || cmp(x.object, y.object));

  const byKind = { net: 0, pin: 0, component: 0 };
  for (const d of diffs) byKind[d.kind]++;
  return { diffs, counts: { net: byKind.net, pin: byKind.pin, component: byKind.component, total: diffs.length } };
}
