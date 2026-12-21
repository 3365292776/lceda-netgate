#!/usr/bin/env node
// lceda-netgate — EDA 投板预检门禁 CLI（嘉立创EDA专业版 / lceda-pro）
// 退出码：PASS=0，WARN=1，BLOCK=2，环境/API/工程异常=3
import path from 'node:path';
import { runCheck } from '../lib/check.mjs';
import { TOOL, STATUS_LABEL } from '../lib/report.mjs';

const USAGE = `lceda-netgate ${TOOL.version} — EDA 投板预检门禁 CLI

用法:
  node bin/netgate.mjs check --project <工程.eprj3 或工程目录> [选项]

选项:
  --project <path>        工程路径（.eprj3 文件夹工程文件，或其所在目录）
  --out-dir <dir>         报告输出目录（默认 reports；写入 report.json / report.md）
  --beta-mode <mode>      BETA 二次信号模式：uuid（默认）| file | off
  --skip-activation       诊断开关：不打开/激活文档（用于验证“无激活文档→报错退出 3，不伪造 PASS”）
  --timeout-ms <n>        lceda-pro 单次调用超时（默认 180000）
  --cli <path>            lceda-pro 可执行文件路径（默认取 PATH 中的 lceda-pro，或环境变量 LCEDA_PRO_BIN）
  --keep-session          不关闭会话（调试用）
  --progress              在 stderr 输出各阶段进度与耗时（不影响 stdout 判定摘要与报告内容）
  -h, --help              显示帮助
  -v, --version           显示版本

退出码:
  0 PASS   无网表差异、无单端告警
  1 WARN   仅单端网络且不在网表差异中（需人工确认）
  2 BLOCK  普通逐引脚网表差异，或单端网络出现在网表差异中
  3 ERROR  环境/API/工程/数据异常（未完成核对，绝不视为通过）

话题: ${TOOL.topic}
`;

function parseCli(argv) {
  const args = argv.slice();
  let command = 'check';
  if (args.length && !args[0].startsWith('-')) command = args.shift();
  const opts = { betaMode: 'uuid', skipActivation: false, keepSession: false, progress: false, timeoutMs: 180000, project: null, outDir: 'reports', cli: null };
  const takesValue = new Set(['--project', '--out-dir', '--beta-mode', '--timeout-ms', '--cli']);
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-h' || a === '--help') return { command: 'help', opts };
    if (a === '-v' || a === '--version') return { command: 'version', opts };
    if (a === '--skip-activation') { opts.skipActivation = true; continue; }
    if (a === '--keep-session') { opts.keepSession = true; continue; }
    if (a === '--progress') { opts.progress = true; continue; }
    if (takesValue.has(a)) {
      const v = args[++i];
      if (v === undefined) return { command: 'bad-args', error: `选项 ${a} 缺少参数值` };
      if (a === '--project') opts.project = v;
      else if (a === '--out-dir') opts.outDir = v;
      else if (a === '--beta-mode') opts.betaMode = v;
      else if (a === '--timeout-ms') { opts.timeoutMs = Number(v); if (!Number.isFinite(opts.timeoutMs) || opts.timeoutMs <= 0) return { command: 'bad-args', error: `--timeout-ms 非法：${v}` }; }
      else if (a === '--cli') opts.cli = v;
      continue;
    }
    return { command: 'bad-args', error: `未知参数：${a}` };
  }
  return { command, opts };
}

const parsed = parseCli(process.argv.slice(2));
if (parsed.command === 'help') {
  process.stdout.write(USAGE);
  process.exit(0);
}
if (parsed.command === 'version') {
  process.stdout.write(`${TOOL.name} ${TOOL.version}\n`);
  process.exit(0);
}
if (parsed.command === 'bad-args') {
  process.stderr.write(`[netgate] 参数错误：${parsed.error}\n\n${USAGE}`);
  process.exit(3);
}
if (parsed.command !== 'check') {
  process.stderr.write(`[netgate] 未知命令：${parsed.command}\n\n${USAGE}`);
  process.exit(3);
}

const opts = parsed.opts;
if (!opts.project) {
  process.stderr.write(`[netgate] 缺少 --project <工程路径>\n\n${USAGE}`);
  process.exit(3);
}

if (opts.progress) {
  opts.onProgress = (stage, detail) => process.stderr.write(`[netgate] 进度 ${stage}：${detail}\n`);
}

const res = await runCheck(opts);
const r = res.report;

function p(s) { process.stdout.write(s + '\n'); }

function fmtSec(v) {
  return typeof v === 'number' && Number.isFinite(v) ? (v / 1000).toFixed(1) + 's' : '—';
}

function printTiming() {
  const inv = r.environment && r.environment.invocation;
  if (!inv) return;
  const total = typeof inv.totalMs === 'number' ? inv.totalMs : null;
  const open = typeof inv.openMs === 'number' ? inv.openMs : null;
  const probe = typeof inv.probeMs === 'number' ? inv.probeMs : null;
  const other = total !== null && open !== null && probe !== null ? Math.max(0, total - open - probe) : null;
  p(`[netgate] 耗时：总 ${fmtSec(total)}（open ${fmtSec(open)} / probe ${fmtSec(probe)} / 其他 ${fmtSec(other)}）`);
}

if (r.status === 'ERROR') {
  p(`[netgate] 判定 ERROR（退出码 ${res.exitCode}）— ${STATUS_LABEL.ERROR}`);
  for (const e of r.errors) p(`[netgate] 错误：stage=${e.stage} code=${e.code} message=${e.message}`);
  printTiming();
  p(`[netgate] 报告：${path.resolve(res.jsonPath)}`);
  p(`[netgate]       ${path.resolve(res.mdPath)}`);
} else {
  p(`[netgate] 判定 ${r.status}（退出码 ${res.exitCode}）— ${STATUS_LABEL[r.status]}`);
  const s = r.stats;
  p(`[netgate] 已核对 ${s.compared.components} 器件 / ${s.compared.nets} 网络 / ${s.compared.pins} 引脚；差异 ${s.diffCount}；误报 ${s.falsePositiveCount}；单端 ${s.singleEnded.uniqueTotal}（在差异中 ${s.singleEnded.inDiff}）`);
  p(`[netgate] 工程：${r.project.name}（UUID ${r.project.uuid}）；指纹 ${r.project.fingerprint.aggregateSha256.slice(0, 16)}…（${r.project.fingerprint.fileCount} 文件，运行前后未变：${r.project.fingerprint.unchangedAfterRun === true ? '是' : '否'}）`);
  const b = r.beta || {};
  p(`[netgate] BETA 二次信号（不参与判定）：${b.called ? (b.ok ? `${b.itemCount} 条` : `异常（${b.error && b.error.message}）`) : '未调用'}；降级记录：${b.degraded ? '是' : '否'}`);
  for (const f of r.findings.filter((x) => x.severity !== 'INFO')) {
    p(`[netgate] ${f.severity} ${f.ruleId}：${f.message}`);
  }
  printTiming();
  p(`[netgate] 报告：${path.resolve(res.jsonPath)}`);
  p(`[netgate]       ${path.resolve(res.mdPath)}`);
}
process.exit(res.exitCode);
