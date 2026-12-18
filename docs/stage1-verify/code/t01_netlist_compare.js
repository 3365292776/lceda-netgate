const sch = await eda.dmt_Schematic.getAllSchematicsInfo();
const pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
const proj = await eda.dmt_Project.getCurrentProjectInfo();
const out = {
  capturedAt: new Date().toISOString(),
  projectUuid: proj.uuid,
  projectName: proj.friendlyName,
  schUuid: sch[0] && sch[0].uuid,
  pcbUuid: pcbs[0] && pcbs[0].uuid,
  tests: []
};
async function t(name, fn) {
  const t0 = Date.now();
  try {
    const r = await fn();
    out.tests.push({ name, ok: true, ms: Date.now() - t0, result: r });
  } catch (e) {
    out.tests.push({
      name,
      ok: false,
      ms: Date.now() - t0,
      error: {
        name: e && e.name,
        message: e && e.message,
        code: e && e.code,
        stack: e && String(e.stack || '').slice(0, 1500)
      }
    });
  }
}
await t('schVsPcb', async () => await eda.sys_Tool.netlistComparison(sch[0].uuid, pcbs[0].uuid));
await t('pcbVsPcbSelf', async () => await eda.sys_Tool.netlistComparison(pcbs[0].uuid, pcbs[0].uuid));
await t('schVsSchSelf', async () => await eda.sys_Tool.netlistComparison(sch[0].uuid, sch[0].uuid));
return JSON.stringify(out);
