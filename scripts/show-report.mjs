#!/usr/bin/env node
// 展示脱敏辅助：把报告或终端输出中的本机绝对路径替换为占位符（<REPO> / <HOME> / <REPORT_DIR>）。
// 仅用于屏幕展示 / 录屏；不会改写原始报告文件，也不改变报告作为审计证据的内容。
//
// 用法：
//   node scripts/show-report.mjs <report.md|report.json|stdout.txt|-> [--root <工程根目录>] [--replace <from> <to>]... [--check]
// 说明：
//   - 输入为 "-" 时从标准输入读取（便于把终端输出管道过来展示）
//   - 默认 root 为当前工作目录；报告内引用的其他副本路径（.../lceda-netgate/...）也会前缀替换为 <REPO>
//   - --replace 可追加自定义字面替换（可重复）
//   - --check 只检查替换后是否仍存在盘符绝对路径：输出 remaining_absolute_path_lines=N，N>0 时退出码 1

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function usage(code) {
  const text = [
    '用法: node scripts/show-report.mjs <report.md|report.json|stdout.txt|-> [选项]',
    '',
    '选项:',
    '  --root <dir>             仓库 / 工程根目录（默认：当前工作目录）',
    '  --replace <from> <to>    追加自定义字面替换（可重复）',
    '  --check                  仅检查脱敏后是否仍有盘符绝对路径（有则退出码 1）',
    '  -h, --help               显示本帮助',
    '',
    '占位符: <REPO> 仓库根目录、<HOME> 用户主目录、<REPORT_DIR> 输入报告所在目录',
    ''
  ].join('\n');
  (code === 0 ? process.stdout : process.stderr).write(text);
  process.exit(code);
}

const argv = process.argv.slice(2);
let input = null;
let root = process.cwd();
let check = false;
const extra = [];

for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '-h' || a === '--help') usage(0);
  else if (a === '--check') check = true;
  else if (a === '--root') {
    if (i + 1 >= argv.length) usage(2);
    root = path.resolve(argv[++i]);
  } else if (a === '--replace') {
    if (i + 2 >= argv.length) usage(2);
    const from = argv[++i];
    const to = argv[++i];
    if (!from) usage(2);
    extra.push([from, to]);
  } else if (input === null) input = a;
  else usage(2);
}
if (input === null) usage(2);

let raw;
let reportDir = null;
if (input === '-') {
  raw = fs.readFileSync(0, 'utf8');
} else {
  const abs = path.resolve(input);
  raw = fs.readFileSync(abs, 'utf8');
  reportDir = path.dirname(abs);
}

// 同一路径在 Markdown（单反斜杠）、JSON（双反斜杠转义）与正斜杠文本中形式不同，全部覆盖；长串优先替换。
function pathVariants(p) {
  if (!p) return [];
  const out = new Set();
  const bases = [path.resolve(p)];
  try { bases.push(fs.realpathSync(p)); } catch { /* 路径可能不存在（如负向用例），忽略 */ }
  for (const b of bases) {
    const noTrail = b.replace(/[\\/]+$/, '') || b;
    out.add(noTrail);
    out.add(noTrail.replace(/\\/g, '/'));
    out.add(noTrail.replace(/\\/g, '\\\\'));
  }
  return [...out].sort((a, b) => b.length - a.length);
}

let text = raw;
for (const [from, to] of extra) text = text.split(from).join(to);

const targets = [];
if (reportDir) targets.push([reportDir, '<REPORT_DIR>']);
targets.push([root, '<REPO>']);
targets.push([os.homedir(), '<HOME>']);

for (const [p, placeholder] of targets) {
  for (const v of pathVariants(p)) text = text.split(v).join(placeholder);
}

// 兜底：其他位置（例如旧克隆目录）里以 /lceda-netgate 或 \lceda-netgate 结尾的盘符绝对路径前缀
text = text.replace(/[A-Za-z]:\\(?:[^\\\r\n"'`|<>]+\\)*lceda-netgate/g, '<REPO>');
text = text.replace(/[A-Za-z]:\\\\(?:[^\\\r\n"'`|<>]+\\\\)*lceda-netgate/g, '<REPO>');
text = text.replace(/[A-Za-z]:\/(?:[^/\r\n"'`|<>]+\/)*lceda-netgate/g, '<REPO>');

if (check) {
  const lines = text.split(/\r?\n/).filter((l) => /[A-Za-z]:[\\/]/.test(l));
  process.stdout.write(`remaining_absolute_path_lines=${lines.length}\n`);
  if (lines.length > 0) {
    for (const l of lines.slice(0, 5)) process.stdout.write(`  ${l.trim().slice(0, 160)}\n`);
    process.exit(1);
  }
  process.exit(0);
}

process.stdout.write(text);
