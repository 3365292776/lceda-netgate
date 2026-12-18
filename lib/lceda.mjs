import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PROBE_FILE = path.join(__dirname, 'invoke', 'probe.js');

export class CliInvocationError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'CliInvocationError';
    this.stage = details.stage || 'cli';
    this.code = details.code || 'CLI_ERROR';
    this.detail = details.detail || null;
  }
}

function binOf(opts = {}) {
  return opts.cli || process.env.LCEDA_PRO_BIN || 'lceda-pro';
}

function run(args, { cli, timeoutMs = 180000 } = {}) {
  const r = spawnSync(binOf({ cli }), args, {
    encoding: 'utf8',
    timeout: timeoutMs,
    windowsHide: true,
    maxBuffer: 256 * 1024 * 1024
  });
  return {
    status: r.status,
    signal: r.signal,
    stdout: r.stdout || '',
    stderr: r.stderr || '',
    error: r.error || null
  };
}

/** Parse the last JSON envelope line printed by lceda-pro. */
export function parseEnvelope(stdout) {
  const lines = String(stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].startsWith('{')) {
      try {
        return JSON.parse(lines[i]);
      } catch {
        // keep scanning upwards
      }
    }
  }
  const tail = lines.slice(-3).join(' | ').slice(0, 400);
  throw new Error('lceda-pro stdout 中未找到合法 JSON 信封；尾部输出：' + (tail || '(空)'));
}

function stderrTail(stderr) {
  return String(stderr || '').split(/\r?\n/).filter(Boolean).slice(-4).join(' | ').slice(0, 800);
}

export function lcedaDoctor(opts = {}) {
  try {
    const r = run(['doctor'], { cli: opts.cli, timeoutMs: 30000 });
    const env = parseEnvelope(r.stdout);
    return env && env.ok ? env.value : null;
  } catch {
    return null;
  }
}

export function lcedaCliVersion(opts = {}) {
  try {
    const r = run(['--help'], { cli: opts.cli, timeoutMs: 30000 });
    const m = String(r.stdout || '').match(/JLCEDA Pro\s+(\S+)/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

export function openProject(projectFile, opts = {}) {
  const timeoutMs = opts.timeoutMs || 180000;
  const r = run(['open', '--path', projectFile, '--headless', 'true'], { cli: opts.cli, timeoutMs });
  if (r.error) {
    throw new CliInvocationError('无法执行 lceda-pro open：' + r.error.message, { stage: 'cli-open', code: r.error.code || 'SPAWN_FAILED' });
  }
  let env;
  try {
    env = parseEnvelope(r.stdout);
  } catch (e) {
    throw new CliInvocationError(e.message, { stage: 'cli-open', code: 'NO_ENVELOPE', detail: { exitCode: r.status, stderrTail: stderrTail(r.stderr) } });
  }
  if (!env.ok || !env.value || !env.value.sessionId) {
    throw new CliInvocationError('lceda-pro open 失败：' + ((env.error && env.error.message) || '未返回 sessionId'), {
      stage: 'cli-open',
      code: (env.error && env.error.code) || 'OPEN_FAILED',
      detail: { exitCode: r.status, envelope: env, stderrTail: stderrTail(r.stderr) }
    });
  }
  return { sessionId: env.value.sessionId, value: env.value, envelope: env, exitCode: r.status, durationMs: env.durationMs };
}

export function invokeProbe(sessionId, { args, timeoutMs = 180000, cli } = {}) {
  const argv = ['invoke', '--session', sessionId, '--code-file', PROBE_FILE, '--timeout', String(timeoutMs)];
  if (args) argv.push('--args', JSON.stringify(args));
  const r = run(argv, { cli, timeoutMs: timeoutMs + 30000 });
  if (r.error) {
    throw new CliInvocationError('无法执行 lceda-pro invoke：' + r.error.message, { stage: 'probe-invoke', code: r.error.code || 'SPAWN_FAILED' });
  }
  let env;
  try {
    env = parseEnvelope(r.stdout);
  } catch (e) {
    throw new CliInvocationError(e.message, { stage: 'probe-invoke', code: 'NO_ENVELOPE', detail: { exitCode: r.status, stderrTail: stderrTail(r.stderr) } });
  }
  return { envelope: env, exitCode: r.status, stderrTail: stderrTail(r.stderr) };
}

export function closeSession(sessionId, opts = {}) {
  try {
    const r = run(['session', 'close', '--session', sessionId, '--destroy', 'true'], { cli: opts.cli, timeoutMs: 30000 });
    let env = null;
    try {
      env = parseEnvelope(r.stdout);
    } catch {
      env = null;
    }
    return { ok: !!(env && env.ok), exitCode: r.status, envelope: env };
  } catch (e) {
    return { ok: false, exitCode: null, error: String(e && e.message) };
  }
}
