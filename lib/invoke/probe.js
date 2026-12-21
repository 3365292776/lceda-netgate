// lceda-netgate probe: runs inside the JLCEDA Pro editor via `lceda-pro invoke --code-file`.
// This file is NOT imported by Node. Keep it self-contained (no require/import/process).
// Returns a JSON string containing real API responses; all verdict logic lives in Node (lib/).
const PROBE_VERSION = '1.0.0';
const cliArgs = (typeof __CLI__ !== 'undefined' && __CLI__ && __CLI__.args && typeof __CLI__.args === 'object') ? __CLI__.args : {};
const skipActivation = cliArgs.skipActivation === true;
const betaMode = (cliArgs.betaMode === 'file' || cliArgs.betaMode === 'off' || cliArgs.betaMode === 'uuid') ? cliArgs.betaMode : 'uuid';

const out = {
  probeVersion: PROBE_VERSION,
  startedAt: new Date().toISOString(),
  args: { skipActivation, betaMode },
  project: null,
  docs: { schematics: [], pages: [], pcbs: [] },
  activation: { mode: skipActivation ? 'skipped' : 'open-and-wait', schematic: null, pcb: null },
  netlists: { schematic: null, pcb: null },
  bom: { schematic: null, pcb: null },
  betaFiles: { schematic: null, pcb: null },
  beta: null,
  steps: [],
  fatal: null
};

function errInfo(e) {
  return {
    name: (e && e.name) || 'Error',
    message: (e && e.message) || String(e),
    code: e && e.code !== undefined ? e.code : undefined,
    stackHead: String((e && e.stack) || '').split('\n').slice(0, 3).join(' | ').slice(0, 700)
  };
}

async function attempt(name, fn) {
  const t0 = Date.now();
  try {
    const value = await fn();
    out.steps.push({ name, ok: true, ms: Date.now() - t0 });
    return { ok: true, value };
  } catch (e) {
    const info = errInfo(e);
    out.steps.push({ name, ok: false, ms: Date.now() - t0, error: info });
    return { ok: false, error: info };
  }
}

async function fetchNetlist(kind) {
  const isSch = kind === 'schematic';
  const primary = () => (isSch ? eda.sch_Netlist.getNetlist('JLCEDA') : eda.pcb_Net.getNetlist('JLCEDA'));
  const fallback = () => (isSch
    ? eda.sch_ManufactureData.getNetlistFile('netgate_sch_netlist', 'JLCEDA')
    : eda.pcb_ManufactureData.getNetlistFile('netgate_pcb_netlist', 'JLCEDA'));
  const res = { source: null, fallbackUsed: false, ok: false, type: null, length: null, text: null, errors: [] };
  const tPrim = Date.now();
  try {
    const r = await primary();
    res.type = typeof r;
    if (typeof r === 'string' && r.length > 0) {
      res.source = 'getNetlist';
      res.ok = true;
      res.length = r.length;
      res.text = r;
      out.steps.push({ name: 'netlist-' + kind + '-primary', ok: true, ms: Date.now() - tPrim });
      return res;
    }
    const msg = 'getNetlist 返回空或非字符串（type=' + typeof r + '）';
    res.errors.push({ stage: 'primary', message: msg });
    out.steps.push({ name: 'netlist-' + kind + '-primary', ok: false, ms: Date.now() - tPrim, error: { name: 'EmptyNetlist', message: msg } });
  } catch (e) {
    const info = errInfo(e);
    res.errors.push({ stage: 'primary', name: info.name, message: info.message });
    out.steps.push({ name: 'netlist-' + kind + '-primary', ok: false, ms: Date.now() - tPrim, error: info });
  }
  const tFallback = Date.now();
  try {
    const f = await fallback();
    if (f && typeof f.text === 'function') {
      const t = await f.text();
      res.type = 'File';
      if (typeof t === 'string' && t.length > 0) {
        res.source = 'getNetlistFile(' + (f.name || '') + ').text()';
        res.fallbackUsed = true;
        res.ok = true;
        res.length = t.length;
        res.text = t;
        out.steps.push({ name: 'netlist-' + kind + '-fallback', ok: true, ms: Date.now() - tFallback });
        return res;
      }
      res.errors.push({ stage: 'fallback', message: 'getNetlistFile().text() 返回空' });
      out.steps.push({ name: 'netlist-' + kind + '-fallback', ok: false, ms: Date.now() - tFallback, error: { name: 'EmptyNetlistFile', message: 'getNetlistFile().text() 返回空' } });
    } else {
      const msg = 'getNetlistFile 返回 ' + (f === undefined ? 'undefined' : typeof f);
      res.errors.push({ stage: 'fallback', message: msg });
      out.steps.push({ name: 'netlist-' + kind + '-fallback', ok: false, ms: Date.now() - tFallback, error: { name: 'NoNetlistFile', message: msg } });
    }
  } catch (e) {
    const info = errInfo(e);
    res.errors.push({ stage: 'fallback', name: info.name, message: info.message });
    out.steps.push({ name: 'netlist-' + kind + '-fallback', ok: false, ms: Date.now() - tFallback, error: info });
  }
  return res;
}

async function fetchBom(kind) {
  const isSch = kind === 'schematic';
  const res = { ok: false, name: null, size: null, length: null, text: null, error: null };
  const t0 = Date.now();
  try {
    const f = isSch
      ? await eda.sch_ManufactureData.getBomFile('netgate_sch_bom', 'csv')
      : await eda.pcb_ManufactureData.getBomFile('netgate_pcb_bom', 'csv');
    if (!f || typeof f.text !== 'function') {
      res.error = 'getBomFile 返回 ' + (f === undefined ? 'undefined' : typeof f);
      out.steps.push({ name: 'bom-' + kind, ok: false, ms: Date.now() - t0, note: res.error });
      return res;
    }
    res.name = f.name || null;
    res.size = f.size !== undefined ? f.size : null;
    const t = await f.text();
    res.length = typeof t === 'string' ? t.length : null;
    if (typeof t === 'string' && t.length > 0) {
      res.ok = true;
      res.text = t;
      out.steps.push({ name: 'bom-' + kind, ok: true, ms: Date.now() - t0 });
    } else {
      res.error = 'BOM 文本为空';
      out.steps.push({ name: 'bom-' + kind, ok: false, ms: Date.now() - t0, note: res.error });
    }
  } catch (e) {
    res.error = errInfo(e).message;
    out.steps.push({ name: 'bom-' + kind, ok: false, ms: Date.now() - t0, note: res.error });
  }
  return res;
}

async function captureBetaFile(kind) {
  const isSch = kind === 'schematic';
  try {
    const f = isSch
      ? await eda.sch_ManufactureData.getNetlistFile('netgate_beta_sch_net', 'JLCEDA')
      : await eda.pcb_ManufactureData.getNetlistFile('netgate_beta_pcb_net', 'JLCEDA');
    if (!f || typeof f.text !== 'function') {
      out.betaFiles[kind] = { ok: false, error: 'getNetlistFile 返回 ' + (f === undefined ? 'undefined' : typeof f) };
      return null;
    }
    out.betaFiles[kind] = { ok: true, name: f.name || null, size: f.size !== undefined ? f.size : null };
    return f;
  } catch (e) {
    out.betaFiles[kind] = { ok: false, error: errInfo(e).message };
    return null;
  }
}

function summarizeBeta(result) {
  const arr = Array.isArray(result) ? result : [];
  const typeCounts = {};
  let net1NonEmptyCount = 0;
  let net2NonEmptyCount = 0;
  let bothEmptyCount = 0;
  const items = arr.map((it) => {
    const t = it && it.type;
    typeCounts[String(t)] = (typeCounts[String(t)] || 0) + 1;
    const n1 = Array.isArray(it && it.net1) ? it.net1 : [];
    const n2 = Array.isArray(it && it.net2) ? it.net2 : [];
    if (n1.length) net1NonEmptyCount++;
    if (n2.length) net2NonEmptyCount++;
    if (!n1.length && !n2.length) bothEmptyCount++;
    return { type: t, object: it && it.object, net1: n1, net2: n2 };
  });
  return {
    isArray: Array.isArray(result),
    itemCount: arr.length,
    typeCounts,
    net1NonEmptyCount,
    net2NonEmptyCount,
    bothEmptyCount,
    keysSeen: arr[0] && typeof arr[0] === 'object' ? Object.keys(arr[0]) : [],
    items
  };
}

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

try {
  // 0) the editor loads project data + project tree asynchronously after `open`.
  //    NOTE: DMT_Project.waitForReady() hung for >180s when called immediately after open in headless mode (实测),
  //    so we poll getReadyState() + metadata instead (max 10s), which is observable and bounded.
  let meta = null;
  let readyState = null;
  const tMeta = Date.now();
  let metaAttempts = 0;
  // Poll getReadyState() + metadata instead of waitForReady (which hung >180s immediately after open, 实测).
  // Bounded by overall 10s deadline; 150ms interval keeps first-ready latency low while staying API-friendly.
  while (metaAttempts === 0 || Date.now() - tMeta < 10000) {
    metaAttempts++;
    try {
      readyState = await eda.dmt_Project.getReadyState();
    } catch (e) {
      readyState = 'ERROR:' + ((e && e.message) || String(e));
    }
    try {
      const p = await eda.dmt_Project.getCurrentProjectInfo();
      const schs = await eda.dmt_Schematic.getAllSchematicsInfo();
      const pages = await eda.dmt_Schematic.getAllSchematicPagesInfo();
      const pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
      meta = { ok: true, value: { p, schs, pages, pcbs } };
      if (p && p.uuid && (pages || []).length > 0 && (pcbs || []).length > 0) break;
    } catch (e) {
      meta = { ok: false, error: errInfo(e) };
    }
    if (metaAttempts >= 120) break;
    await sleep(150);
  }
  out.projectReady = readyState === 'ready';
  out.readyState = readyState;
  out.metadataAttempts = metaAttempts;
  if (meta && meta.ok) out.steps.push({ name: 'metadata', ok: true, ms: Date.now() - tMeta, note: 'attempts=' + metaAttempts });
  else if (meta) out.steps.push({ name: 'metadata', ok: false, ms: Date.now() - tMeta, note: 'attempts=' + metaAttempts, error: meta.error });
  if (meta && meta.ok) {
    const { p, schs, pages, pcbs } = meta.value;
    out.project = { uuid: p && p.uuid, friendlyName: p && p.friendlyName, description: p && p.description };
    out.docs = {
      schematics: (schs || []).map((s) => ({ uuid: s.uuid, name: s.name, pages: (s.page || []).map((pg) => ({ uuid: pg.uuid, name: pg.name })) })),
      pages: (pages || []).map((pg) => ({ uuid: pg.uuid, name: pg.name, parentSchematicUuid: pg.parentSchematicUuid })),
      pcbs: (pcbs || []).map((x) => ({ uuid: x.uuid, name: x.name }))
    };
  }
  const schUuid = out.docs.schematics[0] ? out.docs.schematics[0].uuid : null;
  const schPageUuid = out.docs.pages[0] ? out.docs.pages[0].uuid : null;
  const pcbUuid = out.docs.pcbs[0] ? out.docs.pcbs[0].uuid : null;

  // 2) schematic phase
  if (!skipActivation && schPageUuid) {
    const r = await attempt('openSchematicPage', async () => {
      const tabId = await eda.dmt_EditorControl.openDocument(schPageUuid);
      const ready = await eda.dmt_EditorControl.waitForDocumentReady(schPageUuid, 60000);
      const cur = await eda.dmt_SelectControl.getCurrentDocumentInfo();
      return { tabId: tabId || null, ready: ready === true, current: cur ? { documentType: cur.documentType, uuid: cur.uuid, tabId: cur.tabId } : null };
    });
    out.activation.schematic = r.ok
      ? Object.assign({ ok: true, pageUuid: schPageUuid, schematicUuid: schUuid }, r.value)
      : { ok: false, pageUuid: schPageUuid, schematicUuid: schUuid, error: r.error };
  } else {
    out.activation.schematic = { ok: false, skipped: skipActivation, pageUuid: schPageUuid, schematicUuid: schUuid, error: skipActivation ? 'skipActivation=true（未打开/激活文档）' : '工程内没有原理图图页' };
  }

  const schNet = await fetchNetlist('schematic');
  out.netlists.schematic = schNet.ok
    ? { ok: true, source: schNet.source, fallbackUsed: schNet.fallbackUsed, length: schNet.length, text: schNet.text }
    : { ok: false, fallbackUsed: schNet.fallbackUsed, errors: schNet.errors };

  let schNetFile = null;
  if (betaMode === 'file') {
    schNetFile = await captureBetaFile('schematic');
  }
  out.bom.schematic = skipActivation
    ? { ok: false, skipped: true, error: 'skipActivation=true：未调用 getBomFile' }
    : await fetchBom('schematic');

  // 3) PCB phase
  if (!skipActivation && pcbUuid) {
    const r = await attempt('openPcb', async () => {
      const tabId = await eda.dmt_EditorControl.openDocument(pcbUuid);
      const ready = await eda.dmt_EditorControl.waitForDocumentReady(pcbUuid, 60000);
      const cur = await eda.dmt_SelectControl.getCurrentDocumentInfo();
      return { tabId: tabId || null, ready: ready === true, current: cur ? { documentType: cur.documentType, uuid: cur.uuid, tabId: cur.tabId } : null };
    });
    out.activation.pcb = r.ok
      ? Object.assign({ ok: true, pcbUuid }, r.value)
      : { ok: false, pcbUuid, error: r.error };
  } else {
    out.activation.pcb = { ok: false, skipped: skipActivation, pcbUuid, error: skipActivation ? 'skipActivation=true（未打开/激活文档）' : '工程内没有 PCB 文档' };
  }

  const pcbNet = await fetchNetlist('pcb');
  out.netlists.pcb = pcbNet.ok
    ? { ok: true, source: pcbNet.source, fallbackUsed: pcbNet.fallbackUsed, length: pcbNet.length, text: pcbNet.text }
    : { ok: false, fallbackUsed: pcbNet.fallbackUsed, errors: pcbNet.errors };

  let pcbNetFile = null;
  if (betaMode === 'file') {
    pcbNetFile = await captureBetaFile('pcb');
  }
  out.bom.pcb = skipActivation
    ? { ok: false, skipped: true, error: 'skipActivation=true：未调用 getBomFile' }
    : await fetchBom('pcb');

  // 4) BETA secondary signal (never used for BLOCK)
  if (skipActivation) {
    out.beta = { mode: betaMode, called: false, note: 'skipActivation=true：未调用 BETA 对比' };
  } else if (betaMode === 'off') {
    out.beta = { mode: 'off', called: false, note: 'betaMode=off：跳过 BETA 二次信号' };
  } else {
    const startedAt = new Date().toISOString();
    const t0 = Date.now();
    try {
      let a;
      let b;
      if (betaMode === 'file') {
        a = schNetFile;
        b = pcbNetFile;
        if (!a || !b) throw new Error('BETA file 模式需要两份网表 File，但获取失败：' + JSON.stringify(out.betaFiles));
      } else {
        a = schUuid;
        b = pcbUuid;
        if (!a || !b) throw new Error('缺少原理图 UUID 或 PCB UUID，无法调用 BETA 对比');
      }
      const r = await eda.sys_Tool.netlistComparison(a, b);
      const summary = summarizeBeta(r);
      out.beta = Object.assign({ mode: betaMode, called: true, ok: true, startedAt, durationMs: Date.now() - t0, argsType: betaMode === 'file' ? 'File' : 'uuid' }, summary);
    } catch (e) {
      out.beta = { mode: betaMode, called: true, ok: false, startedAt, durationMs: Date.now() - t0, argsType: betaMode === 'file' ? 'File' : 'uuid', error: errInfo(e) };
    }
    out.steps.push({ name: 'beta-' + betaMode, ok: out.beta.ok === true, ms: out.beta.durationMs || 0, note: out.beta.note || (out.beta.error ? out.beta.error.message : '') });
  }
} catch (e) {
  out.fatal = errInfo(e);
}

out.finishedAt = new Date().toISOString();
return JSON.stringify(out);
