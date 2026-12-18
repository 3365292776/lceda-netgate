#!/usr/bin/env node
// Zero-dependency acceptance runner for lceda-netgate (T0 baseline + T1..T4).
// Runs the real CLI against the self-made minimal fixture project (NetgateMini) via lceda-pro,
// checks exit codes + report fields, and saves stdout/stderr/report artifacts under tests/out/<case>/.
// NOTE: tests/out/ is a local artifact directory (git-ignored): reports embed machine absolute paths.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const BIN = path.join(ROOT, 'bin', 'netgate.mjs');
const OUT = path.join(ROOT, 'tests', 'out');

const PROJ = {
  base: 'fixtures/projects/t1-mini/NetgateMini/NetgateMini.eprj3',
  t2: 'fixtures/projects/t2-netdiff/NetgateMini/NetgateMini.eprj3',
  t3a: 'fixtures/projects/t3a-single-warn/NetgateMini/NetgateMini.eprj3',
  t3b: 'fixtures/projects/t3b-single-block/NetgateMini/NetgateMini.eprj3',
};

function has(arr, val) {
  return Array.isArray(arr) && arr.includes(val);
}
function sameSet(arr, expected) {
  return Array.isArray(arr) && [...arr].sort().join(',') === [...expected].sort().join(',');
}
function netDiff(r, name) {
  return (r.diffs || []).find((d) => d.kind === 'net' && d.object === name);
}
function rule(r, id) {
  return (r.rules || []).find((x) => x.id === id);
}
function finding(r, ruleId, severity) {
  return (r.findings || []).find((f) => f.ruleId === ruleId && (!severity || f.severity === severity));
}

const cases = [
  {
    id: 'T0',
    title: '基线：自制最小工程副本（3 器件 / 2 网络 / 6 引脚，两侧一致）',
    args: ['check', '--project', PROJ.base, '--out-dir', 'tests/out/T0'],
    expectExit: 0,
    assertions: (r, a) => [
      ['status === PASS', r.status === 'PASS', r.status],
      ['exit 0', a.exitCode === 0, a.exitCode],
      ['schematic 3 器件 / 2 网络 / 6 引脚 / 0 单端', r.stats?.schematic?.components === 3 && r.stats?.schematic?.nets === 2 && r.stats?.schematic?.pins === 6 && r.stats?.schematic?.singleEndedNets === 0, JSON.stringify(r.stats?.schematic)],
      ['pcb 与 schematic 相同且 diffCount === 0', r.stats?.pcb?.components === 3 && r.stats?.diffCount === 0, JSON.stringify(r.stats?.pcb)],
      ['R-NET-DIFF 未命中', rule(r, 'R-NET-DIFF')?.fired === false, rule(r, 'R-NET-DIFF')?.fired]
    ]
  },
  {
    id: 'T1',
    title: '完全一致：自制最小工程（T1 夹具，真实工程）',
    args: ['check', '--project', PROJ.base, '--out-dir', 'tests/out/T1'],
    expectExit: 0,
    assertions: (r, a) => [
      ['status === PASS 且 exit 0', r.status === 'PASS' && a.exitCode === 0, `${r.status}/${a.exitCode}`],
      ['正向统计：3 器件 / 6 引脚 / 2 网络（两侧）', r.stats?.schematic?.components === 3 && r.stats?.pcb?.components === 3 && r.stats?.schematic?.pins === 6 && r.stats?.pcb?.pins === 6 && r.stats?.schematic?.nets === 2 && r.stats?.pcb?.nets === 2, JSON.stringify({ s: r.stats?.schematic, p: r.stats?.pcb })],
      ['无网络引脚 0 个；无 WARN/BLOCK findings', r.stats?.schematic?.pinsWithoutNet === 0 && r.stats?.pcb?.pinsWithoutNet === 0 && (r.findings || []).filter((f) => f.severity !== 'INFO').length === 0, r.stats?.schematic?.pinsWithoutNet],
      ['单端网络 0 个；diffCount 0；误报数 0', r.stats?.singleEnded?.uniqueTotal === 0 && r.stats?.diffCount === 0 && r.stats?.falsePositiveCount === 0, JSON.stringify({ se: r.stats?.singleEnded, d: r.stats?.diffCount })],
      ['已核对 3 器件 / 2 网络 / 6 引脚', r.stats?.compared?.components === 3 && r.stats?.compared?.nets === 2 && r.stats?.compared?.pins === 6, JSON.stringify(r.stats?.compared)],
      ['工程指纹：UUID + 4 文件聚合 SHA-256 + 运行前后未变', !!r.project?.uuid && r.project?.fingerprint?.fileCount === 4 && /^[0-9a-f]{64}$/.test(r.project?.fingerprint?.aggregateSha256 || '') && r.project?.fingerprint?.unchangedAfterRun === true, JSON.stringify({ uuid: r.project?.uuid, fp: r.project?.fingerprint?.aggregateSha256, unchanged: r.project?.fingerprint?.unchangedAfterRun })],
      ['CLI/API 版本 + 探测时间已记录', !!r.environment?.cli?.bridgeVersion && !!r.environment?.cli?.cliVersion && !!r.api?.probe?.version && !!r.api?.probe?.startedAt, JSON.stringify({ bridge: r.environment?.cli?.bridgeVersion, probe: r.api?.probe?.version })],
      ['BETA 二次信号：2 条、net2 非空 0、已降级、不参与判定', r.beta?.called === true && r.beta?.ok === true && r.beta?.itemCount === 2 && r.beta?.net2NonEmptyCount === 0 && r.beta?.net1NonEmptyCount === 2 && r.beta?.degraded === true && r.beta?.verdictInfluence === 'none', JSON.stringify({ n: r.beta?.itemCount, n2: r.beta?.net2NonEmptyCount, deg: r.beta?.degraded })],
      ['R-BETA-DEGRADED 已命中（INFO）', rule(r, 'R-BETA-DEGRADED')?.fired === true && finding(r, 'R-BETA-DEGRADED', 'INFO') !== undefined, rule(r, 'R-BETA-DEGRADED')?.detail]
    ]
  },
  {
    id: 'T2',
    title: '真实网表差异：自制最小工程副本 PCB 焊盘 C1.1 由 N1 改到 N2',
    args: ['check', '--project', PROJ.t2, '--out-dir', 'tests/out/T2'],
    expectExit: 2,
    assertions: (r, a) => [
      ['status === BLOCK 且 exit 2', r.status === 'BLOCK' && a.exitCode === 2, `${r.status}/${a.exitCode}`],
      ['diffCount === 2（均为网络差异）', r.stats?.diffCount === 2 && r.stats?.diffByKind?.net === 2, JSON.stringify(r.stats?.diffByKind)],
      ['N1 差异：仅原理图多出 C1.1（原理图 [C1.1,R1.1,R2.1] / PCB [R1.1,R2.1]）', has(netDiff(r, 'N1')?.onlyInSchematic, 'C1.1') && netDiff(r, 'N1')?.onlyInPcb?.length === 0 && sameSet(netDiff(r, 'N1')?.net1, ['C1.1', 'R1.1', 'R2.1']) && sameSet(netDiff(r, 'N1')?.net2, ['R1.1', 'R2.1']), JSON.stringify(netDiff(r, 'N1'))],
      ['N2 差异：仅 PCB 多出 C1.1（原理图 [C1.2,R1.2,R2.2] / PCB [C1.1,C1.2,R1.2,R2.2]）', has(netDiff(r, 'N2')?.onlyInPcb, 'C1.1') && netDiff(r, 'N2')?.onlyInSchematic?.length === 0 && sameSet(netDiff(r, 'N2')?.net1, ['C1.2', 'R1.2', 'R2.2']) && sameSet(netDiff(r, 'N2')?.net2, ['C1.1', 'C1.2', 'R1.2', 'R2.2']), JSON.stringify(netDiff(r, 'N2'))],
      ['R-NET-DIFF 命中（BLOCK）且 R-SINGLE-IN-DIFF 未命中', rule(r, 'R-NET-DIFF')?.fired === true && finding(r, 'R-NET-DIFF', 'BLOCK') !== undefined && rule(r, 'R-SINGLE-IN-DIFF')?.fired === false, rule(r, 'R-NET-DIFF')?.detail],
      ['无单端网络（T2 为纯普通差异）', r.stats?.singleEnded?.uniqueTotal === 0, JSON.stringify(r.stats?.singleEnded)]
    ]
  },
  {
    id: 'T3a',
    title: '单端网络 × 差异交叉：仅单端且两侧一致、不在差异中 → WARN',
    args: ['check', '--project', PROJ.t3a, '--out-dir', 'tests/out/T3a'],
    expectExit: 1,
    assertions: (r, a) => [
      ['status === WARN 且 exit 1', r.status === 'WARN' && a.exitCode === 1, `${r.status}/${a.exitCode}`],
      ['diffCount === 0（两侧一致）', r.stats?.diffCount === 0, r.stats?.diffCount],
      ['两侧各 4 网络，单端网络各 2 个', r.stats?.schematic?.nets === 4 && r.stats?.pcb?.nets === 4 && r.stats?.schematic?.singleEndedNets === 2 && r.stats?.pcb?.singleEndedNets === 2, JSON.stringify({ sn: r.stats?.schematic?.nets, ss: r.stats?.schematic?.singleEndedNets, pn: r.stats?.pcb?.nets, ps: r.stats?.pcb?.singleEndedNets })],
      ['仅单端不在差异中的网络 = N3、N4', sameSet((r.singleEnded?.notInDiff || []).map((x) => x.net), ['N3', 'N4']) && r.singleEnded?.inDiff?.length === 0, JSON.stringify((r.singleEnded?.notInDiff || []).map((x) => x.net))],
      ['N3 两侧均 C1.1；N4 两侧均 C1.2', r.singleEnded?.notInDiff?.find((x) => x.net === 'N3')?.pins?.schematic === 'C1.1' && r.singleEnded?.notInDiff?.find((x) => x.net === 'N3')?.pins?.pcb === 'C1.1' && r.singleEnded?.notInDiff?.find((x) => x.net === 'N4')?.pins?.schematic === 'C1.2' && r.singleEnded?.notInDiff?.find((x) => x.net === 'N4')?.pins?.pcb === 'C1.2', JSON.stringify(r.singleEnded?.notInDiff?.map((x) => x.pins))],
      ['R-SINGLE-ONLY 命中 2（WARN）', rule(r, 'R-SINGLE-ONLY')?.fired === true && rule(r, 'R-SINGLE-ONLY')?.hitCount === 2 && finding(r, 'R-SINGLE-ONLY', 'WARN') !== undefined, rule(r, 'R-SINGLE-ONLY')?.detail],
      ['R-SINGLE-IN-DIFF 未命中；R-NET-DIFF 未命中', rule(r, 'R-SINGLE-IN-DIFF')?.fired === false && rule(r, 'R-NET-DIFF')?.fired === false, 'ok']
    ]
  },
  {
    id: 'T3b',
    title: '单端网络 × 差异交叉：单端网络同时出现在网表差异中 → BLOCK',
    args: ['check', '--project', PROJ.t3b, '--out-dir', 'tests/out/T3b'],
    expectExit: 2,
    assertions: (r, a) => [
      ['status === BLOCK 且 exit 2', r.status === 'BLOCK' && a.exitCode === 2, `${r.status}/${a.exitCode}`],
      ['diffCount === 4（网络：N1、N2、N3、N4）', r.stats?.diffCount === 4 && sameSet((r.diffs || []).map((d) => d.object), ['N1', 'N2', 'N3', 'N4']), JSON.stringify((r.diffs || []).map((d) => d.object))],
      ['N1：仅 PCB 多出 C1.1（原理图 [R1.1,R2.1] / PCB [C1.1,R1.1,R2.1]）', sameSet(netDiff(r, 'N1')?.net1, ['R1.1', 'R2.1']) && sameSet(netDiff(r, 'N1')?.net2, ['C1.1', 'R1.1', 'R2.1']), JSON.stringify(netDiff(r, 'N1'))],
      ['N2：仅 PCB 多出 C1.2（原理图 [R1.2,R2.2] / PCB [C1.2,R1.2,R2.2]）', sameSet(netDiff(r, 'N2')?.net1, ['R1.2', 'R2.2']) && sameSet(netDiff(r, 'N2')?.net2, ['C1.2', 'R1.2', 'R2.2']), JSON.stringify(netDiff(r, 'N2'))],
      ['N3 / N4 仅原理图存在（单端：C1.1 / C1.2）', has(netDiff(r, 'N3')?.onlyInSchematic, 'C1.1') && netDiff(r, 'N3')?.onlyIn === 'schematic' && sameSet(netDiff(r, 'N3')?.net2, []) && has(netDiff(r, 'N4')?.onlyInSchematic, 'C1.2') && netDiff(r, 'N4')?.onlyIn === 'schematic' && sameSet(netDiff(r, 'N4')?.net2, []), JSON.stringify([netDiff(r, 'N3'), netDiff(r, 'N4')])],
      ['R-SINGLE-IN-DIFF 命中 2（BLOCK），含 N3 与 N4', rule(r, 'R-SINGLE-IN-DIFF')?.fired === true && rule(r, 'R-SINGLE-IN-DIFF')?.hitCount === 2 && sameSet((r.singleEnded?.inDiff || []).map((x) => x.net), ['N3', 'N4']), rule(r, 'R-SINGLE-IN-DIFF')?.detail],
      ['R-NET-DIFF 同时命中；R-SINGLE-ONLY 未命中', rule(r, 'R-NET-DIFF')?.fired === true && rule(r, 'R-SINGLE-ONLY')?.fired === false, 'ok']
    ]
  },
  {
    id: 'T4a',
    title: '异常：无效工程路径 → 明确报错，exit 3',
    args: ['check', '--project', 'fixtures/projects/does-not-exist/Nope.eprj3', '--out-dir', 'tests/out/T4a'],
    expectExit: 3,
    assertions: (r, a) => [
      ['status === ERROR 且 exit 3', r.status === 'ERROR' && a.exitCode === 3, `${r.status}/${a.exitCode}`],
      ['错误阶段 project-path / 代码 PROJECT_PATH', r.errors?.[0]?.stage === 'project-path' && r.errors?.[0]?.code === 'PROJECT_PATH', JSON.stringify(r.errors?.[0])?.slice(0, 160)],
      ['无 stats（未伪造统计）且 rules 为空', r.stats === null && (r.rules || []).length === 0, `stats=${r.stats}, rules=${(r.rules || []).length}`]
    ]
  },
  {
    id: 'T4b',
    title: '异常：无激活文档（--skip-activation 诊断开关）→ 网表为空拒绝放行，exit 3',
    args: ['check', '--project', PROJ.base, '--out-dir', 'tests/out/T4b', '--skip-activation'],
    expectExit: 3,
    assertions: (r, a) => [
      ['status === ERROR 且 exit 3（不是 PASS）', r.status === 'ERROR' && a.exitCode === 3, `${r.status}/${a.exitCode}`],
      ['错误阶段 netlist-schematic / NETLIST_UNAVAILABLE', r.errors?.[0]?.stage === 'netlist-schematic' && r.errors?.[0]?.code === 'NETLIST_UNAVAILABLE', `${r.errors?.[0]?.stage}/${r.errors?.[0]?.code}`],
      ['说明“网表为空”且带 skipActivation 提示', /网表为空/.test(r.errors?.[0]?.message || '') && !!r.errors?.[0]?.detail?.hint, r.errors?.[0]?.message],
      ['无 stats、无 rules、findings 为空（未伪造通过）', r.stats === null && (r.rules || []).length === 0 && (r.findings || []).length === 0, 'ok']
    ]
  },
  {
    id: 'T4c',
    title: '降级：BETA netlistComparison File 入参抛 TypeError → 记录降级，权威判定不受影响（PASS 0）',
    args: ['check', '--project', PROJ.base, '--out-dir', 'tests/out/T4c', '--beta-mode', 'file'],
    expectExit: 0,
    assertions: (r, a) => [
      ['status === PASS 且 exit 0（权威对比 0 差异）', r.status === 'PASS' && a.exitCode === 0 && r.stats?.diffCount === 0, `${r.status}/${a.exitCode}`],
      ['BETA mode=file 调用了且失败：TypeError components', r.beta?.mode === 'file' && r.beta?.called === true && r.beta?.ok === false && /Cannot read properties of undefined \(reading 'components'\)/.test(r.beta?.error?.message || ''), r.beta?.error?.message],
      ['已记录降级且不参与判定', r.beta?.degraded === true && r.beta?.verdictInfluence === 'none' && (r.beta?.degradationReasons || []).length > 0, JSON.stringify(r.beta?.degradationReasons)],
      ['R-BETA-DEGRADED 命中（INFO），无 BLOCK/WARN findings', rule(r, 'R-BETA-DEGRADED')?.fired === true && (r.findings || []).filter((f) => f.severity !== 'INFO').length === 0, (r.findings || []).map((f) => f.ruleId).join(',')]
    ]
  }
];

function pad(s, n) {
  s = String(s);
  return s.length >= n ? s : s + ' '.repeat(n - s.length);
}

const only = process.argv.slice(2).filter((x) => !x.startsWith('-'));
const selected = only.length ? cases.filter((c) => only.includes(c.id)) : cases;
const summary = { tool: 'lceda-netgate', node: process.version, startedAt: new Date().toISOString(), cases: [] };
let failed = 0;

for (const c of selected) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [BIN, ...c.args], { cwd: ROOT, encoding: 'utf8', timeout: 300000, maxBuffer: 64 * 1024 * 1024 });
  const ms = Date.now() - t0;
  const outDir = path.join(OUT, c.id);
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'stdout.txt'), r.stdout || '', 'utf8');
  fs.writeFileSync(path.join(outDir, 'stderr.txt'), r.stderr || '', 'utf8');
  fs.writeFileSync(path.join(outDir, 'command.txt'), `node bin/netgate.mjs ${c.args.join(' ')}\n`, 'utf8');
  let report = null;
  try {
    report = JSON.parse(fs.readFileSync(path.join(outDir, 'report.json'), 'utf8'));
  } catch (e) {
    report = null;
  }
  const checks = [];
  checks.push({ name: `进程退出码 ${c.expectExit}`, ok: r.status === c.expectExit, detail: `actual=${r.status} signal=${r.signal || 'none'}` });
  checks.push({ name: 'report.json 已生成且可解析', ok: report !== null, detail: report ? 'ok' : 'missing/invalid' });
  let asserts = [];
  if (report) {
    try {
      asserts = c.assertions(report, { exitCode: r.status });
    } catch (e) {
      asserts = [['断言执行异常', false, String(e && e.stack || e).slice(0, 300)]];
    }
  } else {
    asserts = [['报告缺失，无法断言', false, '']];
  }
  for (const [name, ok, detail] of asserts) checks.push({ name, ok: !!ok, detail: detail === undefined ? '' : String(detail) });
  const ok = checks.every((x) => x.ok);
  if (!ok) failed++;
  fs.writeFileSync(path.join(outDir, 'meta.json'), JSON.stringify({
    id: c.id, title: c.title, command: `node bin/netgate.mjs ${c.args.join(' ')}`, exitCode: r.status, expectedExit: c.expectExit,
    status: report ? report.status : null, durationMs: ms, passed: ok, checks
  }, null, 2), 'utf8');
  summary.cases.push({ id: c.id, title: c.title, exitCode: r.status, expectedExit: c.expectExit, status: report ? report.status : null, durationMs: ms, passed: ok, failedChecks: checks.filter((x) => !x.ok).map((x) => x.name) });

  console.log(`\n[${ok ? 'PASS' : 'FAIL'}] ${c.id} — ${c.title}  (exit=${r.status}, status=${report ? report.status : 'n/a'}, ${ms}ms)`);
  for (const chk of checks) console.log(`   ${chk.ok ? '  ok ' : 'FAIL '} ${pad(chk.name, 58)} ${chk.ok ? '' : '=> ' + chk.detail}`);
}

summary.finishedAt = new Date().toISOString();
summary.total = summary.cases.length;
summary.failed = failed;
fs.writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8');
console.log(`\n===== 汇总：${summary.total - failed}/${summary.total} 用例通过；summary: tests/out/summary.json =====`);
process.exit(failed === 0 ? 0 : 1);
