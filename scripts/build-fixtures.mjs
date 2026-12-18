#!/usr/bin/env node
// 自制最小工程夹具生成器（NetgateMini）
// 说明：
// - 本脚本不依赖任何第三方工程，全部记录由本文件按 lceda-pro `doc format` 的格式说明自行拼装。
// - 生成后可用 `lceda-pro format validate --file <doc>` 自检。
// - 用法：node scripts/build-fixtures.mjs [--out fixtures/projects]
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const NAMESPACE = 'lceda-netgate/mini-fixture/v1';
const CLIENT = idOf('client');

const NOW = new Date();
const NOW_MS = NOW.getTime();
const EDIT_VERSION = '4.1.128';
const STAMP = `${NOW.getFullYear()}-${pad2(NOW.getMonth() + 1)}-${pad2(NOW.getDate())} ${pad2(NOW.getHours())}:${pad2(NOW.getMinutes())}:${pad2(NOW.getSeconds())}`;

/** 从命名空间派生稳定的 16 位十六进制 id（夹具可复现） */
function idOf(name) {
  return createHash('sha256').update(`${NAMESPACE}:${name}`).digest('hex').slice(0, 16);
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

const IDS = {
  board: idOf('board'),
  sch: idOf('sch'),
  sheet: idOf('sheet'),
  pcb: idOf('pcb'),
  symRes: idOf('sym-res'),
  symCap: idOf('sym-cap'),
  fpRes: idOf('fp-res'),
  fpCap: idOf('fp-cap'),
  devRes: idOf('dev-res'),
  devCap: idOf('dev-cap'),
};
const OWNER_UUID = createHash('sha256').update(`${NAMESPACE}:owner`).digest('hex').slice(0, 32);

/** 极简记录写出器：一行一条 JSON，外壳 || 载荷 | */
class Stream {
  constructor() {
    this.lines = [];
    this.ticket = 0;
  }
  next() {
    return ++this.ticket;
  }
  push(type, body, id) {
    const head = { type, ticket: this.next() };
    if (id !== undefined) head.id = id;
    const payload = body === undefined ? '' : JSON.stringify(body);
    this.lines.push(`${JSON.stringify(head)}||${payload}|`);
  }
  /** DOCHEAD 没有 id 字段，单独写 */
  docHead(docType, uuid) {
    const t = this.next();
    const head = { type: 'DOCHEAD', ticket: t };
    const body = {
      docType,
      client: CLIENT,
      uuid,
      updateTime: NOW_MS,
      version: String(NOW_MS),
      editVersion: EDIT_VERSION,
      user: {},
    };
    this.lines.push(`${JSON.stringify(head)}||${JSON.stringify(body)}|`);
  }
  text() {
    return this.lines.join('\n') + '\n';
  }
}

function jsonName(name, uuid) {
  return JSON.stringify({ name, uuid: uuid || '', source: '' });
}

// ---------------------------------------------------------------------------
// 器件库文档（符号 / 封装 / 器件）——全部为自制通用图形与命名，不含任何供应商数据
// ---------------------------------------------------------------------------

const LIB = {
  res: {
    key: 'res',
    symbolTitle: 'NG_RES',
    symbolUuid: IDS.symRes,
    footprintTitle: 'NG_RES0603',
    footprintUuid: IDS.fpRes,
    deviceUuid: IDS.devRes,
    prefix: 'R',
    description: 'netgate self-made fixture: generic 2-pin resistor',
    footprintDescription: 'netgate self-made fixture: 2-pad chip footprint (resistor)',
    padCenters: [-30, 30],
    padWidth: 30,
    padHeight: 34,
  },
  cap: {
    key: 'cap',
    symbolTitle: 'NG_CAP',
    symbolUuid: IDS.symCap,
    footprintTitle: 'NG_CAP0603',
    footprintUuid: IDS.fpCap,
    deviceUuid: IDS.devCap,
    prefix: 'C',
    description: 'netgate self-made fixture: generic 2-pin capacitor',
    footprintDescription: 'netgate self-made fixture: 2-pad chip footprint (capacitor)',
    padCenters: [-30, 30],
    padWidth: 30,
    padHeight: 34,
  },
};

function symbolAttr(partId, key, value, extra = {}) {
  return {
    partId,
    groupId: '',
    locked: false,
    zIndex: 1,
    parentId: '',
    key,
    value,
    keyVisible: false,
    valueVisible: false,
    x: null,
    y: null,
    rotation: 0,
    color: null,
    fillColor: null,
    fontFamily: null,
    fontSize: null,
    strikeout: false,
    underline: false,
    italic: false,
    fontWeight: false,
    align: 'LEFT_BOTTOM',
    version: '2.0',
    yAxisDirection: 'up',
    ...extra,
  };
}

function emitSymbolDoc(s, lib) {
  const partId = `${lib.symbolTitle}.1`;
  s.docHead('SYMBOL', lib.symbolUuid);
  s.push('META', {
    title: lib.symbolTitle,
    description: lib.description,
    tags: ['netgate-fixture'],
    docType: 2,
    source: '',
  }, 'META');
  s.push('CANVAS', { originX: 0, originY: 0, yAxisDirection: 'up' }, 'CANVAS');
  s.push('PART', { BBOX: [-10, -4, 10, 4], title: partId }, partId);

  // 符号自身属性
  s.push('ATTR', symbolAttr(partId, 'Symbol', lib.symbolTitle, { zIndex: 1 }), 'e1');
  s.push('ATTR', symbolAttr(partId, 'Designator', `${lib.prefix}?`, { zIndex: 2 }), 'e2');

  // 引脚：pin1 左端（-20, 0）旋转角 0；pin2 右端（+20, 0）旋转角 180
  const pin = (pid, num, x, rot, z) => {
    s.push('PIN', {
      partId,
      groupId: '',
      locked: false,
      zIndex: z,
      display: true,
      x,
      y: 0,
      length: 10,
      rotation: rot,
      color: null,
      pinShape: 'NONE',
      yAxisDirection: 'up',
    }, pid);
    s.push('ATTR', {
      ...symbolAttr(partId, 'Pin Name', num, { parentId: pid, zIndex: z + 1 }),
      x: x + (x < 0 ? 15 : -15),
      y: -4.9,
      align: x < 0 ? 'LEFT_BOTTOM' : 'RIGHT_BOTTOM',
    }, `${pid}_name`);
    s.push('ATTR', {
      ...symbolAttr(partId, 'Pin Number', num, { parentId: pid, zIndex: z + 2 }),
      x: x + (x < 0 ? 5 : -5),
      y: -0.9,
      align: x < 0 ? 'LEFT_BOTTOM' : 'RIGHT_BOTTOM',
    }, `${pid}_num`);
    s.push('ATTR', {
      ...symbolAttr(partId, 'Pin Type', 'Undefined', { parentId: pid, zIndex: z + 3 }),
      x,
      y: 0,
    }, `${pid}_type`);
  };
  pin('e3', '1', -20, 0, 3);
  pin('e7', '2', 20, 180, 7);

  s.push('RECT', {
    partId,
    groupId: '',
    locked: false,
    zIndex: 11,
    dotX1: -10,
    dotY1: -4,
    dotX2: 10,
    dotY2: 4,
    radiusX: 0,
    radiusY: 0,
    rotation: 0,
    strokeColor: null,
    strokeStyle: null,
    fillColor: null,
    strokeWidth: null,
    fillStyle: null,
    yAxisDirection: 'up',
  }, 'e11');
}

function emitFootprintDoc(s, lib) {
  s.docHead('FOOTPRINT', lib.footprintUuid);
  s.push('META', {
    title: lib.footprintTitle,
    description: lib.footprintDescription,
    tags: ['netgate-fixture'],
    source: '',
  }, 'META');
  s.push('CANVAS', {
    originX: 0,
    originY: 0,
    unit: 'mm',
    gridXSize: 10,
    gridYSize: 10,
    snapXSize: 0.03937,
    snapYSize: 0.03937,
    gridType: 'NONE',
    multiGridType: 'NONE',
    highlightValue: 0.5,
    layerBrightness: 'NORMAL',
  }, 'CANVAS');
  // 两个焊盘：pad1 局部 id=p1，pad2 局部 id=p2
  ['1', '2'].forEach((num, i) => {
    s.push('PAD', {
      groupId: 0,
      netName: '',
      layerId: 1,
      num,
      centerX: lib.padCenters[i],
      centerY: 0,
      padAngle: 0,
      hole: null,
      defaultPad: { padType: 'RECT', width: lib.padWidth, height: lib.padHeight, radius: 0 },
      specialPad: [],
      padOffsetX: 0,
      padOffsetY: 0,
      relativeAngle: 0,
      plated: true,
      padType: 'NORMAL',
      topSolderExpansion: null,
      bottomSolderExpansion: null,
      topPasteExpansion: null,
      bottomPasteExpansion: null,
      locked: false,
      zIndex: i + 1,
      connectMode: null,
      spokeSpace: null,
      spokeWidth: null,
      spokeAngle: null,
      padLen: 0,
    }, `p${num}`);
  });
  // 封装标注
  const fpAttr = (id, key, value, zIndex) => {
    s.push('ATTR', {
      groupId: 0,
      parentId: '',
      layerId: 3,
      x: null,
      y: null,
      key,
      value,
      keyVisible: false,
      valueVisible: false,
      fontFamily: 'default',
      fontSize: 45,
      strokeWidth: 6,
      bold: false,
      italic: false,
      origin: 'LEFT_BOTTOM',
      angle: 0,
      reverse: false,
      expansion: 0,
      mirror: false,
      locked: false,
      zIndex,
    }, id);
  };
  fpAttr('f1', 'Footprint', lib.footprintTitle, 10);
  fpAttr('f2', 'Designator', `${lib.prefix}?`, 11);
}

function emitDeviceDoc(s, lib) {
  s.docHead('DEVICE', lib.deviceUuid);
  s.push('META', {
    title: lib.symbolTitle,
    tags: ['netgate-fixture'],
    source: '',
    images: [],
    attributes: {
      Name: lib.symbolTitle,
      Designator: `${lib.prefix}?`,
      Symbol: lib.symbolUuid,
      Footprint: lib.footprintUuid,
      SymbolName: jsonName(lib.symbolTitle, lib.symbolUuid),
      FootprintName: jsonName(lib.footprintTitle, lib.footprintUuid),
      Description: lib.description,
      'Add into BOM': 'yes',
      'Convert to PCB': 'yes',
    },
  }, 'META');
}

/** 在文档流中依次写出：两个符号、两个封装、两个器件 */
function emitLibraryDocs(s) {
  emitSymbolDoc(s, LIB.res);
  emitSymbolDoc(s, LIB.cap);
  emitFootprintDoc(s, LIB.res);
  emitFootprintDoc(s, LIB.cap);
  emitDeviceDoc(s, LIB.res);
  emitDeviceDoc(s, LIB.cap);
}

// ---------------------------------------------------------------------------
// 原理图页
// ---------------------------------------------------------------------------

// 坐标单位 0.01 inch；元件 rotation=0 时：pin1 在 (x-20, y)，pin2 在 (x+20, y)
const SCH_COMPONENTS = [
  { ref: 'R1', lib: LIB.res, x: 100, y: 100 },
  { ref: 'R2', lib: LIB.res, x: 260, y: 100 },
  { ref: 'C1', lib: LIB.cap, x: 180, y: 220 },
];

// 基线拓扑（3 器件并联在 N1 / N2 两个三引脚网络之间，无单端网络）：
//   N1: R1.1, R2.1, C1.1      N2: R1.2, R2.2, C1.2
// 各网络的走线（折线顶点数组），端点/途经点必须落在引脚坐标上
const SCH_NETS_BASE = [
  { name: 'N1', points: [[240, 100], [240, 160], [160, 160], [160, 220], [120, 220], [120, 160], [60, 160], [60, 100], [80, 100]] },
  { name: 'N2', points: [[120, 100], [120, 60], [280, 60], [280, 100], [300, 100], [300, 260], [200, 260], [200, 220]] },
];

// T3 场景：把 C1 的两个引脚从 N1 / N2 拆出，成为两个单端网络（N3 仅 C1.1；N4 仅 C1.2）
const SCH_NETS_SPLIT = [
  { name: 'N1', points: [[240, 100], [240, 160], [60, 160], [60, 100], [80, 100]] },
  { name: 'N2', points: [[120, 100], [120, 60], [280, 60], [280, 100]] },
  { name: 'N3', points: [[160, 220], [160, 190]] },
  { name: 'N4', points: [[200, 220], [200, 190]] },
];

function pageAttr(parentId, key, value, extra = {}) {
  return {
    x: null,
    y: null,
    rotation: null,
    color: null,
    fontFamily: null,
    fontSize: null,
    fontWeight: null,
    italic: null,
    underline: null,
    strikeout: null,
    align: null,
    value,
    keyVisible: null,
    valueVisible: null,
    key,
    fillColor: null,
    parentId,
    zIndex: 1,
    locked: false,
    yAxisDirection: 'up',
    ...extra,
  };
}

function buildSchPage(nets) {
  const s = new Stream();
  emitLibraryDocs(s);
  s.docHead('SCH_PAGE', IDS.sheet);
  s.push('META', { title: 'P1', schematic: IDS.sch, source: '', zIndex: 1 }, 'META');
  s.push('CANVAS', { originX: 0, originY: 0, yAxisDirection: 'up' }, 'CANVAS');

  let z = 100;
  for (const c of SCH_COMPONENTS) {
    const compId = idOf(`comp-${c.ref}`);
    const partId = `${c.lib.symbolTitle}.1`;
    s.push('COMPONENT', {
      partId,
      x: c.x,
      y: c.y,
      rotation: 0,
      isMirror: false,
      attrs: {
        Devices: '[]',
        Footprints: '[]',
        DeviceName: null,
        FootprintName: null,
        pinClass: {},
        differentialPairClass: {},
        Symbols: '[]',
      },
      zIndex: z++,
      yAxisDirection: 'up',
    }, compId);
    s.push('ATTR', pageAttr(compId, 'Symbol', c.lib.symbolUuid, { rotation: 0, zIndex: 1 }), idOf(`attr-${c.ref}-symbol`));
    s.push('ATTR', pageAttr(compId, 'Device', c.lib.deviceUuid, { zIndex: -2 }), idOf(`attr-${c.ref}-device`));
    s.push('ATTR', pageAttr(compId, 'Unique ID', `gge${z}`, { zIndex: 0 }), idOf(`attr-${c.ref}-uid`));
    s.push('ATTR', pageAttr(compId, 'Footprint', c.lib.footprintUuid, { zIndex: -1 }), idOf(`attr-${c.ref}-fp`));
    s.push('ATTR', pageAttr(compId, 'Designator', c.ref, {
      x: c.x + (c.lib.prefix === 'C' ? 15 : 10),
      y: c.y,
      rotation: 0,
      valueVisible: true,
      align: 'LEFT_BOTTOM',
      zIndex: 2,
    }), idOf(`attr-${c.ref}-des`));
    s.push('ATTR', pageAttr(compId, 'Name', c.lib.symbolTitle, {
      x: c.x + 10,
      y: c.y - 10,
      rotation: 0,
      valueVisible: true,
      align: 'LEFT_BOTTOM',
      zIndex: 3,
    }), idOf(`attr-${c.ref}-name`));
  }

  let wz = 110;
  for (const net of nets) {
    const wireId = idOf(`wire-${net.name}`);
    s.push('WIRE', { groupId: '', locked: false, zIndex: wz++ }, wireId);
    for (let i = 0; i + 1 < net.points.length; i++) {
      const [sx, sy] = net.points[i];
      const [ex, ey] = net.points[i + 1];
      s.push('LINE', {
        lineGroup: wireId,
        startX: sx,
        startY: sy,
        endX: ex,
        endY: ey,
        strokeColor: null,
        strokeStyle: null,
        fillColor: null,
        strokeWidth: null,
        fillStyle: null,
        yAxisDirection: 'up',
      }, idOf(`line-${net.name}-${i}`));
    }
    const [lx, ly] = net.points[0];
    s.push('ATTR', {
      groupId: '',
      locked: false,
      zIndex: wz,
      parentId: wireId,
      key: 'NET',
      value: net.name,
      keyVisible: false,
      valueVisible: true,
      x: lx,
      y: ly,
      rotation: 0,
      color: null,
      fillColor: null,
      fontFamily: null,
      fontSize: null,
      strikeout: null,
      underline: null,
      italic: null,
      fontWeight: null,
      align: null,
      yAxisDirection: 'up',
    }, idOf(`attr-net-${net.name}`));
  }
  return s.text();
}

// ---------------------------------------------------------------------------
// PCB 页
// ---------------------------------------------------------------------------

const PCB_COMPONENTS = [
  { ref: 'R1', lib: LIB.res, x: 100, y: -100 },
  { ref: 'R2', lib: LIB.res, x: 220, y: -100 },
  { ref: 'C1', lib: LIB.cap, x: 160, y: -200 },
];

// PCB 侧焊盘网络（padNet）；pad 局部 id 为 p1 / p2
// 基线：N1 = R1.1, R2.1, C1.1；N2 = R1.2, R2.2, C1.2
const PCB_PADS_BASE = [
  { ref: 'R1', pad: '1', net: 'N1' },
  { ref: 'R1', pad: '2', net: 'N2' },
  { ref: 'R2', pad: '1', net: 'N1' },
  { ref: 'R2', pad: '2', net: 'N2' },
  { ref: 'C1', pad: '1', net: 'N1' },
  { ref: 'C1', pad: '2', net: 'N2' },
];

function buildPcb(padOverrides, extraNets) {
  const s = new Stream();
  emitLibraryDocs(s);
  s.docHead('PCB', IDS.pcb);
  s.push('META', { title: 'PCB1', parent: '', source: '', board: IDS.board, zIndex: null }, 'META');
  s.push('CANVAS', {
    originX: 0,
    originY: 0,
    unit: 'mil',
    gridXSize: 5,
    gridYSize: 5,
    snapXSize: 5,
    snapYSize: 5,
    altSnapXSize: 1,
    altSnapYSize: 1,
    gridType: 'OUTLETS',
    multiGridType: 'NONE',
    multiGridRatio: 5,
    highlightValue: 0.5,
    layerBrightness: 'NORMAL',
  }, 'CANVAS');

  const pads = PCB_PADS_BASE.map((p) => {
    const key = `${p.ref}.${p.pad}`;
    return { ...p, net: key in padOverrides ? padOverrides[key] : p.net };
  });
  const netNames = [...new Set([...pads.map((p) => p.net), ...(extraNets || [])])].filter(Boolean).sort();

  for (const name of netNames) {
    s.push('NET', {
      netType: null,
      specialColor: null,
      retLine: true,
      differentialName: null,
      isPositiveNet: false,
      equalLengthGroupName: null,
    }, `["NET",${JSON.stringify(name)}]`);
  }

  let z = 100;
  for (const c of PCB_COMPONENTS) {
    const compId = idOf(`pcb-comp-${c.ref}`);
    const ownPads = pads.filter((p) => p.ref === c.ref);
    // 先写该器件的 PAD_NET
    for (const p of ownPads) {
      s.push('PAD_NET', {
        partitionId: '',
        padNet: p.net,
        padLen: null,
        propagationDelay: null,
        attrsMap: {},
      }, `["PAD_NET",${JSON.stringify(compId)},${JSON.stringify(p.pad)},${JSON.stringify(`p${p.pad}`)}]`);
    }
    const pinSwapInfo = {};
    for (const p of ownPads) {
      pinSwapInfo[`${compId}p${p.pad}`] = { pinClass: '', differentialPairClass: '' };
    }
    s.push('COMPONENT', {
      partitionId: '',
      groupId: 0,
      layerId: 1,
      x: c.x,
      y: c.y,
      angle: 0,
      attrs: {
        'Reuse Block': '',
        'Group ID': '',
        'Channel ID': `$1I${z}`,
        'Unique ID': `gge${z}`,
        DeviceName: jsonName(c.lib.symbolTitle, c.lib.deviceUuid),
      },
      locked: false,
      zIndex: -1,
      specialColor: null,
      pinSwap: false,
      pinSwapInfo,
      footprintPrimitives: true,
    }, compId);
    const attr = (suffix, key, value, zIndex) => {
      s.push('ATTR', {
        partitionId: '',
        groupID: 0,
        parentId: compId,
        layerId: 3,
        x: key === 'Designator' ? c.x - 20 : null,
        y: key === 'Designator' ? c.y + 15 : null,
        key,
        value,
        keyVisible: false,
        valueVisible: key === 'Designator',
        fontFamily: 'default',
        fontSize: 45,
        strokeWidth: 6,
        bold: 0,
        italic: 0,
        origin: 'LEFT_BOTTOM',
        angle: 0,
        reverse: false,
        expansion: 0,
        mirror: false,
        locked: false,
        zIndex,
        specialColor: null,
      }, `${compId}${suffix}`);
    };
    attr('_fp', 'Footprint', c.lib.footprintUuid, 15);
    attr('_des', 'Designator', c.ref, 16);
    attr('_dev', 'Device', c.lib.deviceUuid, -1);
    z += 4;
  }
  return s.text();
}

// ---------------------------------------------------------------------------
// 工程容器文件（eprj3 / ecfg）
// ---------------------------------------------------------------------------

function buildEprj3() {
  return JSON.stringify({
    name: 'NetgateMini',
    owner_uuid: OWNER_UUID,
    creator_uuid: OWNER_UUID,
    created_at: STAMP,
    updated_at: STAMP,
    modifier_uuid: OWNER_UUID,
    content: 'Self-made minimal fixture for lceda-netgate acceptance tests',
    archive: false,
    cbb_project: 0,
    thumb: '',
    ticket: 1,
    g_ticket: 1,
    boards: [],
    block_symbol_attrs_groups: {},
    default_sheet: IDS.sheet,
    branch_uuid: '',
    pcb_count: 0,
    format: 'folder',
    profile: {
      boards: { [IDS.board]: { uuid: IDS.board, title: 'Board1', zIndex: 1 } },
      schematics: {
        [IDS.sch]: {
          uuid: IDS.sch,
          name: 'Schematic1',
          board: IDS.board,
          source: '',
          version: String(NOW_MS),
          updateTime: NOW_MS,
        },
      },
      sheets: {
        [IDS.sheet]: {
          uuid: IDS.sheet,
          title: 'P1',
          schematic_uuid: IDS.sch,
          zIndex: 1,
          source: '',
          version: String(NOW_MS),
          updateTime: NOW_MS,
        },
      },
      pcbs: {
        [IDS.pcb]: {
          uuid: IDS.pcb,
          title: 'PCB1',
          board: IDS.board,
          parent_uuid: '',
          source: '',
          version: String(NOW_MS),
          updateTime: NOW_MS,
        },
      },
      panels: {},
      blockSymbols: {},
      owner: { uuid: OWNER_UUID },
      simSchematics: {},
      simulations: {},
    },
    config: {
      defaultSheet: IDS.sheet,
      settings: {
        UNIVERSAL: {
          dataType: 'UNIVERSAL',
          data: {
            allowLibRename: true,
            defaultNetName: true,
            wireMultipleNet: true,
            netFlagCrossLayerConnection: true,
            netLabelCrossPageConnection: true,
            busGenerateNetClass: true,
            relevanceDisplayRow: 'SINGLE',
            relevanceBelongSchPage: 'NAME',
            relevanceLocation: 'ZONE',
            multipartCrossLayer: true,
            nonElectronicAddIntoBom: false,
            nonElectronicUpdatePcb: false,
          },
        },
      },
    },
  }, null, 2); // 注意：eprj3 末尾不写换行，与编辑器落盘格式一致（否则首次打开会被重写，指纹变化）
}

function buildSchCfg() {
  const lines = [];
  const t = 1;
  lines.push(`${JSON.stringify({ type: 'DOCHEAD', ticket: t })}||${JSON.stringify({
    docType: 'SCH',
    client: CLIENT,
    uuid: IDS.sch,
    updateTime: NOW_MS,
    version: String(NOW_MS),
    editVersion: EDIT_VERSION,
    user: {},
  })}|`);
  lines.push(`${JSON.stringify({ type: 'META', ticket: t, id: 'META' })}||${JSON.stringify({
    title: 'Schematic1',
    source: '',
    board: IDS.board,
    zIndex: null,
  })}|`);
  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// 写出
// ---------------------------------------------------------------------------

function writeProject(outRoot, name, files) {
  const dir = path.join(outRoot, name, 'NetgateMini');
  fs.mkdirSync(path.join(dir, 'sch', 'Schematic1'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'pcb'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'NetgateMini.eprj3'), files.eprj3, 'utf8');
  fs.writeFileSync(path.join(dir, 'sch', 'Schematic1', 'Schematic1.ecfg'), files.ecfg, 'utf8');
  fs.writeFileSync(path.join(dir, 'sch', 'Schematic1', 'P1.esch2'), files.sch, 'utf8');
  fs.writeFileSync(path.join(dir, 'pcb', 'PCB1.epcb2'), files.pcb, 'utf8');
  return dir;
}

export const VARIANTS = {
  // T1 基线：两侧完全一致，无单端网络
  't1-mini': { sch: 'base', padOverrides: {}, extraNets: [] },
  // T2 纯普通网表差异：PCB 焊盘 C1.1 由 N1 改到 N2（N1 仍 2 引脚、N2 变 4 引脚，两侧均无单端网络）
  't2-netdiff': { sch: 'base', padOverrides: { 'C1.1': 'N2' }, extraNets: [] },
  // T3a 仅单端且两侧一致、不在差异中：C1 两引脚拆为单端 N3 / N4，PCB 同步改
  't3a-single-warn': {
    sch: 'split',
    padOverrides: { 'C1.1': 'N3', 'C1.2': 'N4' },
    extraNets: ['N3', 'N4'],
  },
  // T3b 单端网络出现在网表差异中：仅原理图拆出单端 N3 / N4，PCB 保持基线
  't3b-single-block': { sch: 'split', padOverrides: {}, extraNets: [] },
};

export function buildAll(outRoot) {
  const result = {};
  for (const [name, v] of Object.entries(VARIANTS)) {
    const files = {
      eprj3: buildEprj3(),
      ecfg: buildSchCfg(),
      sch: buildSchPage(v.sch === 'split' ? SCH_NETS_SPLIT : SCH_NETS_BASE),
      pcb: buildPcb(v.padOverrides, v.extraNets),
    };
    result[name] = writeProject(outRoot, name, files);
  }
  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  let out = path.join(ROOT, 'fixtures', 'projects');
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out' && args[i + 1]) out = path.resolve(args[i + 1]);
  }
  fs.mkdirSync(out, { recursive: true });
  const r = buildAll(out);
  console.log(JSON.stringify({ out, projects: r, ids: IDS, generatedAt: NOW.toISOString() }, null, 2));
}
