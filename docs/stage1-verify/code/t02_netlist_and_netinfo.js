const sch = await eda.dmt_Schematic.getAllSchematicsInfo();
const pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
const schUuid = sch[0].uuid;
const pcbUuid = pcbs[0].uuid;
const out = { capturedAt: new Date().toISOString(), tests: [] };
async function t(name, fn) {
  const t0 = Date.now();
  try {
    const r = await fn();
    out.tests.push({ name, ok: true, ms: Date.now() - t0, result: r });
  } catch (e) {
    out.tests.push({ name, ok: false, ms: Date.now() - t0, error: { name: e && e.name, message: e && e.message, code: e && e.code, stack: e && String(e.stack || '').slice(0, 1200) } });
  }
}
await t('pcbVsSch', async () => {
  const r = await eda.sys_Tool.netlistComparison(pcbUuid, schUuid);
  return { len: r.length, sample: r.slice(0, 3), nonEmpty1: r.filter(x => x.net1 && x.net1.length).length, nonEmpty2: r.filter(x => x.net2 && x.net2.length).length };
});
await t('pcbNetNames', async () => {
  const r = await eda.pcb_Net.getAllNetsName();
  return { isArray: Array.isArray(r), len: r && r.length, sample: r && r.slice(0, 30) };
});
await t('pcbGetAllNets', async () => {
  const r = await eda.pcb_Net.getAllNets();
  return { isArray: Array.isArray(r), len: r && r.length, sample: r && r.slice(0, 2) };
});
await t('schGetNetlistJLCEDA', async () => {
  const r = await eda.sch_Netlist.getNetlist('JLCEDA');
  return { type: typeof r, len: r && r.length, head: String(r || '').slice(0, 600) };
});
await t('pcbGetNetlistJLCEDA', async () => {
  const r = await eda.pcb_Net.getNetlist('JLCEDA');
  return { type: typeof r, len: r && r.length, head: String(r || '').slice(0, 600) };
});
await t('schGetNetlistProtel2', async () => {
  const r = await eda.sch_Netlist.getNetlist('Protel2');
  return { type: typeof r, len: r && r.length, head: String(r || '').slice(0, 400) };
});
await t('schGetNetlistFile', async () => {
  const f = await eda.sch_ManufactureData.getNetlistFile('verify_sch', 'JLCEDA');
  let text = null, textErr = null;
  try { if (f && typeof f.text === 'function') text = await f.text(); } catch (e) { textErr = String(e && e.message || e); }
  return { type: typeof f, isFile: f instanceof File, keys: f ? Object.keys(f) : null, name: f && f.name, size: f && f.size, fileType: f && f.type, textLen: text && text.length, textHead: text && text.slice(0, 400), textErr };
});
return JSON.stringify(out);
