const sch = await eda.dmt_Schematic.getAllSchematicsInfo();
const pages = await eda.dmt_Schematic.getAllSchematicPagesInfo();
const pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
const schUuid = sch[0].uuid;
const pcbUuid = pcbs[0].uuid;
const out = { capturedAt: new Date().toISOString(), schUuid, pcbUuid, pages: pages.map(p => ({ uuid: p.uuid, name: p.name, sch: p.parentSchematicUuid })), tests: [] };
async function t(name, fn) {
  const t0 = Date.now();
  try {
    const r = await fn();
    out.tests.push({ name, ok: true, ms: Date.now() - t0, result: r });
  } catch (e) {
    out.tests.push({ name, ok: false, ms: Date.now() - t0, error: { name: e && e.name, message: e && e.message, code: e && e.code, stack: e && String(e.stack || '').slice(0, 1200) } });
  }
}
function summarizeNetlist(text) {
  if (typeof text !== 'string') return { type: typeof text };
  const s = { type: 'string', len: text.length, head: text.slice(0, 300) };
  try {
    const j = JSON.parse(text);
    s.jsonKeys = Object.keys(j);
    if (Array.isArray(j.components)) {
      s.components = j.components.length;
      s.componentKeys = j.components[0] ? Object.keys(j.components[0]) : [];
      s.componentSample = JSON.stringify(j.components[0] || null).slice(0, 700);
      const pinCounts = j.components.map(c => (c.pins || []).length);
      s.totalPins = pinCounts.reduce((a, b) => a + b, 0);
      s.pinSample = j.components[0] && j.components[0].pins && j.components[0].pins[0] ? JSON.stringify(j.components[0].pins[0]).slice(0, 400) : null;
    }
    for (const k of Object.keys(j)) {
      if (Array.isArray(j[k])) s['arr_' + k] = j[k].length;
    }
  } catch (e) { s.parseError = String(e && e.message || e); }
  return s;
}
await t('currentDocBefore', async () => await eda.dmt_SelectControl.getCurrentDocumentInfo());
await t('openSchFirstPage', async () => {
  const tab = await eda.dmt_EditorControl.openDocument(pages[0].uuid);
  const ready = await eda.dmt_EditorControl.waitForDocumentReady(pages[0].uuid, 60000);
  const cur = await eda.dmt_SelectControl.getCurrentDocumentInfo();
  return { tab, ready, cur };
});
await t('schNetlistJLCEDA', async () => summarizeNetlist(await eda.sch_Netlist.getNetlist('JLCEDA')));
await t('schNetlistFileJLCEDA', async () => {
  const f = await eda.sch_ManufactureData.getNetlistFile('verify_sch', 'JLCEDA');
  let text = null, textErr = null;
  try { if (f && typeof f.text === 'function') text = await f.text(); } catch (e) { textErr = String(e && e.message || e); }
  const s = { type: typeof f, keys: f ? Object.keys(f) : null, name: f && f.name, size: f && f.size, fileType: f && f.type, textErr };
  if (text) { const sum = summarizeNetlist(text); s.textLen = sum.len; s.summary = sum; }
  return s;
});
await t('schNetlistProtel2Head', async () => { const r = await eda.sch_Netlist.getNetlist('Protel2'); return { len: r.length, head: r.slice(0, 500) }; });
await t('openPcb', async () => {
  const tab = await eda.dmt_EditorControl.openDocument(pcbUuid);
  const ready = await eda.dmt_EditorControl.waitForDocumentReady(pcbUuid, 60000);
  const cur = await eda.dmt_SelectControl.getCurrentDocumentInfo();
  return { tab, ready, cur };
});
await t('pcbNetNames', async () => { const r = await eda.pcb_Net.getAllNetsName(); return { isArray: Array.isArray(r), type: typeof r, len: r && r.length, sample: Array.isArray(r) ? r.slice(0, 20) : null }; });
await t('pcbGetAllNets', async () => { const r = await eda.pcb_Net.getAllNets(); return { isArray: Array.isArray(r), type: typeof r, len: r && r.length, sample: Array.isArray(r) ? r.slice(0, 2) : null }; });
await t('pcbNetlistJLCEDA', async () => summarizeNetlist(await eda.pcb_Net.getNetlist('JLCEDA')));
await t('pcbNetlistFileJLCEDA', async () => {
  const f = await eda.pcb_ManufactureData.getNetlistFile('verify_pcb', 'JLCEDA');
  let text = null, textErr = null;
  try { if (f && typeof f.text === 'function') text = await f.text(); } catch (e) { textErr = String(e && e.message || e); }
  const s = { type: typeof f, keys: f ? Object.keys(f) : null, name: f && f.name, size: f && f.size, fileType: f && f.type, textErr };
  if (text) { const sum = summarizeNetlist(text); s.textLen = sum.len; s.summary = sum; }
  return s;
});
await t('compareSchVsPcbWithPcbActive', async () => {
  const r = await eda.sys_Tool.netlistComparison(schUuid, pcbUuid);
  return { len: r.length, nonEmpty1: r.filter(x => x.net1 && x.net1.length).length, nonEmpty2: r.filter(x => x.net2 && x.net2.length).length, bothEmpty: r.filter(x => !(x.net1 && x.net1.length) && !(x.net2 && x.net2.length)).length, sample: r.slice(0, 3) };
});
return JSON.stringify(out);
