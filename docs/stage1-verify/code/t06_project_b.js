const proj = await eda.dmt_Project.getCurrentProjectInfo();
const schs = await eda.dmt_Schematic.getAllSchematicsInfo();
const pages = await eda.dmt_Schematic.getAllSchematicPagesInfo();
const pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
const out = { capturedAt: new Date().toISOString(), project: { uuid: proj.uuid, name: proj.friendlyName, desc: proj.description }, pages: pages.map(p => ({ uuid: p.uuid, name: p.name })), pcbs: pcbs.map(p => ({ uuid: p.uuid, name: p.name })), tests: [] };
async function t(name, fn) {
  const t0 = Date.now();
  try { const r = await fn(); out.tests.push({ name, ok: true, ms: Date.now() - t0, result: r }); }
  catch (e) { out.tests.push({ name, ok: false, ms: Date.now() - t0, error: { name: e && e.name, message: e && e.message, code: e && e.code, stack: e && String(e.stack || '').slice(0, 800) } }); }
}
function stats(text) {
  try {
    const j = JSON.parse(text);
    const comps = j.components || {};
    const nets = {};
    let pins = 0, noNet = 0;
    for (const c of Object.values(comps)) {
      for (const p of Object.values(c.pinInfoMap || {})) {
        pins++;
        const n = p && p.net;
        if (!n) { noNet++; continue; }
        (nets[n] = nets[n] || []).push((c.props && c.props.Designator) + '.' + p.number);
      }
    }
    const single = Object.entries(nets).filter(([, v]) => v.length === 1);
    return { len: text.length, components: Object.keys(comps).length, pins, noNet, nets: Object.keys(nets).length, singleCount: single.length, singleSample: single.slice(0, 10) };
  } catch (e) { return { len: text && text.length, parseError: String(e && e.message || e), head: String(text || '').slice(0, 200) }; }
}
await t('openSch', async () => { const tab = await eda.dmt_EditorControl.openDocument(pages[0].uuid); const ready = await eda.dmt_EditorControl.waitForDocumentReady(pages[0].uuid, 60000); return { tab, ready }; });
await t('schNetlist', async () => stats(await eda.sch_Netlist.getNetlist('JLCEDA')));
await t('openPcb', async () => { const tab = await eda.dmt_EditorControl.openDocument(pcbs[0].uuid); const ready = await eda.dmt_EditorControl.waitForDocumentReady(pcbs[0].uuid, 60000); return { tab, ready }; });
await t('pcbNetlist', async () => stats(await eda.pcb_Net.getNetlist('JLCEDA')));
await t('pcbNetNames', async () => { const r = await eda.pcb_Net.getAllNetsName(); return { isArray: Array.isArray(r), len: r && r.length, sample: Array.isArray(r) ? r.slice(0, 15) : null }; });
await t('compareSchVsPcb', async () => { const r = await eda.sys_Tool.netlistComparison(schs[0].uuid, pcbs[0].uuid); return { len: r.length, nonEmpty1: r.filter(x => x.net1 && x.net1.length).length, nonEmpty2: r.filter(x => x.net2 && x.net2.length).length, sample: r.slice(0, 5) }; });
await t('comparePcbVsPcbSelf', async () => { const r = await eda.sys_Tool.netlistComparison(pcbs[0].uuid, pcbs[0].uuid); return { len: r.length }; });
await t('bomCsvHead', async () => {
  const f = await eda.pcb_ManufactureData.getBomFile('verify_project_b_bom', 'csv');
  const text = f && typeof f.text === 'function' ? await f.text() : '';
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
  return { name: f && f.name, size: f && f.size, lines: lines.length, header: (lines[0] || '').split('\t'), sampleRow: (lines[1] || '').split('\t') };
});
return JSON.stringify(out);
