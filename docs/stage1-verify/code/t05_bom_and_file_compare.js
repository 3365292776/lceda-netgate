const sch = await eda.dmt_Schematic.getAllSchematicsInfo();
const pages = await eda.dmt_Schematic.getAllSchematicPagesInfo();
const pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
const schUuid = sch[0].uuid;
const pcbUuid = pcbs[0].uuid;
const out = { capturedAt: new Date().toISOString(), tests: [] };
async function t(name, fn) {
  const t0 = Date.now();
  try { const r = await fn(); out.tests.push({ name, ok: true, ms: Date.now() - t0, result: r }); }
  catch (e) { out.tests.push({ name, ok: false, ms: Date.now() - t0, error: { name: e && e.name, message: e && e.message, code: e && e.code, stack: e && String(e.stack || '').slice(0, 1000) } }); }
}
function bomSummary(text) {
  if (typeof text !== 'string') return { type: typeof text };
  const codes = [0, 1, 2, 3].map(i => text.charCodeAt(i));
  const hasBomFFFE = text.charCodeAt(0) === 0xFEFF || (text.charCodeAt(0) === 0xFF && text.charCodeAt(1) === 0xFE);
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(x => x.length);
  const delim = lines[0] && lines[0].includes('\t') ? 'TAB' : (lines[0] && lines[0].includes(',') ? 'COMMA' : 'OTHER');
  const rows = lines.map(l => l.split(delim === 'TAB' ? '\t' : ','));
  return { len: text.length, codes, hasBomFFFE, lines: lines.length, delim, header: rows[0], sampleRow: rows[1], tail: lines[lines.length - 1] };
}
let schNetFile = null, pcbNetFile = null, schBom = null, pcbBom = null;
await t('openSch', async () => {
  const tab = await eda.dmt_EditorControl.openDocument(pages[0].uuid);
  const ready = await eda.dmt_EditorControl.waitForDocumentReady(pages[0].uuid, 60000);
  return { tab, ready };
});
await t('schBomCsv', async () => {
  const f = await eda.sch_ManufactureData.getBomFile('verify_sch_bom', 'csv');
  const text = f && typeof f.text === 'function' ? await f.text() : null;
  schBom = text;
  return { type: typeof f, name: f && f.name, size: f && f.size, summary: bomSummary(text) };
});
await t('schBomXlsx', async () => {
  const f = await eda.sch_ManufactureData.getBomFile('verify_sch_bom', 'xlsx');
  return { type: typeof f, name: f && f.name, size: f && f.size };
});
await t('schNetlistFile', async () => {
  schNetFile = await eda.sch_ManufactureData.getNetlistFile('verify_sch_net', 'JLCEDA');
  return { name: schNetFile && schNetFile.name, size: schNetFile && schNetFile.size, isFile: schNetFile instanceof File };
});
await t('openPcb', async () => {
  const tab = await eda.dmt_EditorControl.openDocument(pcbUuid);
  const ready = await eda.dmt_EditorControl.waitForDocumentReady(pcbUuid, 60000);
  return { tab, ready };
});
await t('pcbBomCsv', async () => {
  const f = await eda.pcb_ManufactureData.getBomFile('verify_pcb_bom', 'csv');
  const text = f && typeof f.text === 'function' ? await f.text() : null;
  pcbBom = text;
  return { type: typeof f, name: f && f.name, size: f && f.size, summary: bomSummary(text) };
});
await t('pcbBomXlsx', async () => {
  const f = await eda.pcb_ManufactureData.getBomFile('verify_pcb_bom', 'xlsx');
  return { type: typeof f, name: f && f.name, size: f && f.size };
});
await t('pcbNetlistFile', async () => {
  pcbNetFile = await eda.pcb_ManufactureData.getNetlistFile('verify_pcb_net', 'JLCEDA');
  return { name: pcbNetFile && pcbNetFile.name, size: pcbNetFile && pcbNetFile.size, isFile: pcbNetFile instanceof File };
});
await t('compareFileVsFile', async () => {
  if (!schNetFile || !pcbNetFile) return { skipped: true, reason: 'file missing' };
  const r = await eda.sys_Tool.netlistComparison(schNetFile, pcbNetFile);
  return { len: r.length, nonEmpty1: r.filter(x => x.net1 && x.net1.length).length, nonEmpty2: r.filter(x => x.net2 && x.net2.length).length, sample: r.slice(0, 3) };
});
await t('compareUuidVsUuidNameCheck', async () => {
  const r = await eda.sys_Tool.netlistComparison(schUuid, pcbUuid);
  const names = await eda.pcb_Net.getAllNetsName();
  const norm = s => String(s).replace(/^'+|'+$/g, '');
  const objs = r.map(x => x.object);
  const notInPcb = objs.filter(o => !names.includes(o) && !names.includes(norm(o)));
  const inPcbExact = objs.filter(o => names.includes(o));
  return { diffCount: r.length, pcbNetCount: names.length, inPcbExact: inPcbExact.length, notInPcb: notInPcb.length, notInPcbSample: notInPcb.slice(0, 8), objSample: objs.slice(0, 8), pcbNamesSample: names.slice(0, 8) };
});
return JSON.stringify(out);
