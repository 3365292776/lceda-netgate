// Orchestration: fingerprint -> open headless session -> probe (activate docs, fetch netlists/BOM/BETA)
// -> authoritative pin-level compare -> rules -> JSON + Markdown report -> exit code.
import fs from 'node:fs';
import path from 'node:path';
import { lcedaDoctorAsync, lcedaCliVersionAsync, openProject, invokeProbeAsync, closeSessionAsync } from './lceda.mjs';
import { parseJlcNetlist, compareNetlists } from './netlist.mjs';
import { parseBomCsv, compareBoms } from './bom.mjs';
import { fingerprintProject } from './fingerprint.mjs';
import { evaluateRules, RULE_DEFS, EXIT } from './rules.mjs';
import { baseReport, buildBetaSection, renderMarkdown, STATUS_LABEL } from './report.mjs';

class StageError extends Error {
  constructor(stage, code, message, detail) {
    super(message);
    this.name = 'StageError';
    this.stage = stage;
    this.code = code;
    this.detail = detail !== undefined ? detail : null;
  }
}

function slimBom(b, meta) {
  return {
    ok: b.ok,
    error: b.error,
    delimiter: b.delimiter,
    header: b.header,
    lineItems: b.lineItems,
    designatorCount: b.designatorCount,
    designators: b.designators,
    duplicateDesignators: b.duplicateDesignators || [],
    sampleRows: b.sampleRows,
    source: meta && meta.name ? meta.name : null
  };
}

export async function runCheck(options = {}) {
  const started = new Date();
  const outDir = path.resolve(options.outDir || 'reports');
  const jsonPath = path.join(outDir, 'report.json');
  const mdPath = path.join(outDir, 'report.md');
  const report = baseReport({ projectArg: options.project, outDir, options });
  let exitCode = EXIT.ERROR;
  let fpBefore = null;
  let sessionId = null;
  let closePromise = null;
  const emit = typeof options.onProgress === 'function' ? options.onProgress : null;
  const progress = (stage, detail) => {
    if (!emit) return;
    try { emit(stage, detail || ''); } catch { /* 进度回调异常不影响主流程 */ }
  };

  try {
    if (!options.project) throw new StageError('usage', 'MISSING_PROJECT', '缺少 --project <工程路径>');
    const betaMode = options.betaMode || 'uuid';
    if (!['uuid', 'file', 'off'].includes(betaMode)) {
      throw new StageError('usage', 'BAD_BETA_MODE', `--beta-mode 仅支持 uuid / file / off，收到：${betaMode}`);
    }

    // 1) fingerprint BEFORE opening anything
    progress('project', '校验工程路径并计算指纹…');
    const fp = fingerprintProject(options.project);
    fpBefore = fp;
    report.project = {
      name: fp.eprj3 && fp.eprj3.name ? fp.eprj3.name : fp.folderName,
      uuid: null,
      description: null,
      projectFile: fp.projectFile,
      projectDir: fp.projectDir,
      kind: fp.kind,
      eprj3: fp.eprj3,
      fingerprint: {
        algorithm: 'sha256',
        aggregateSha256: fp.aggregateSha256,
        fileCount: fp.fileCount,
        totalBytes: fp.totalBytes,
        files: fp.files,
        unchangedAfterRun: null,
        afterAggregateSha256: null
      }
    };
    progress('project', `完成（${fp.fileCount} 文件，聚合指纹 ${String(fp.aggregateSha256).slice(0, 16)}…）`);

    // 2) open headless editor session
    const tOpen = Date.now();
    progress('open', '打开工程并启动 headless 会话…');
    let openRes;
    try {
      openRes = openProject(fp.projectFile, { cli: options.cli, timeoutMs: options.timeoutMs });
    } catch (e) {
      throw new StageError(e.stage || 'cli-open', e.code || 'OPEN_FAILED', e.message, e.detail);
    }
    report.environment.invocation.openMs = Date.now() - tOpen;
    sessionId = openRes.sessionId;
    report.environment.cli.sessionId = sessionId;
    progress('open', `完成（${report.environment.invocation.openMs} ms）`);

    // 3) probe inside editor + bridge metadata, in parallel (both are independent lceda-pro CLI spawns)
    const tProbe = Date.now();
    progress('probe', `激活文档并读取网表 / BOM / BETA（模式 ${betaMode}）…`);
    const probePromise = invokeProbeAsync(sessionId, {
      args: { betaMode, skipActivation: !!options.skipActivation },
      timeoutMs: options.timeoutMs || 180000,
      cli: options.cli
    });
    const doctorPromise = lcedaDoctorAsync({ cli: options.cli });
    const versionPromise = lcedaCliVersionAsync({ cli: options.cli });
    let probeRes;
    try {
      probeRes = await probePromise;
    } catch (e) {
      await Promise.allSettled([doctorPromise, versionPromise]);
      throw new StageError(e.stage || 'probe-invoke', e.code || 'INVOKE_FAILED', e.message, e.detail);
    }
    report.environment.invocation.probeMs = Date.now() - tProbe;
    // probe finished: editor session is no longer needed, close it in parallel with result parsing/report rendering
    if (sessionId && !options.keepSession) {
      progress('close', '关闭编辑会话（与结果解析并行）…');
      closePromise = closeSessionAsync(sessionId, { cli: options.cli });
    }
    const [doc, cliVersion] = await Promise.all([doctorPromise, versionPromise]);
    if (doc) {
      report.environment.cli.bridgeVersion = doc.bridgeVersion || null;
      report.environment.cli.bridgeEndpoint = doc.endpoint || null;
      report.environment.cli.connectedAfterOpen = doc.connected === true;
    }
    report.environment.cli.cliVersion = cliVersion;
    progress('probe', `完成（${report.environment.invocation.probeMs} ms）`);
    if (!probeRes.envelope.ok) {
      const err = probeRes.envelope.error || {};
      throw new StageError('probe-invoke', err.code || 'PROBE_FAILED', err.message || '探测脚本执行失败', {
        error: err, exitCode: probeRes.exitCode, stderrTail: probeRes.stderrTail
      });
    }
    if (typeof probeRes.envelope.value !== 'string') {
      throw new StageError('probe-result', 'BAD_PROBE_VALUE', `探测脚本返回值类型异常：${typeof probeRes.envelope.value}`);
    }
    let probe;
    try {
      probe = JSON.parse(probeRes.envelope.value);
    } catch (e) {
      throw new StageError('probe-result', 'BAD_PROBE_JSON', '探测脚本返回的 value 不是合法 JSON：' + e.message, { head: String(probeRes.envelope.value).slice(0, 300) });
    }
    if (!probe || probe.fatal) {
      throw new StageError('probe-fatal', 'PROBE_FATAL', '探测脚本内部异常：' + (probe && probe.fatal ? probe.fatal.message : '空返回'), probe && probe.fatal ? probe.fatal : null);
    }
    report.api.probe.version = probe.probeVersion || null;
    report.api.probe.startedAt = probe.startedAt || null;
    report.api.probe.finishedAt = probe.finishedAt || null;
    report.api.probe.durationMs = probeRes.envelope.durationMs !== undefined ? probeRes.envelope.durationMs : null;
    report.api.probe.args = probe.args || null;
    report.api.probe.readyState = probe.readyState !== undefined ? probe.readyState : null;
    report.api.probe.metadataAttempts = probe.metadataAttempts !== undefined ? probe.metadataAttempts : null;

    const actSch = probe.activation ? probe.activation.schematic : null;
    const actPcb = probe.activation ? probe.activation.pcb : null;
    report.activation = {
      mode: probe.activation ? probe.activation.mode : null,
      schematic: actSch ? { ok: actSch.ok === true, skipped: actSch.skipped === true, ready: actSch.ready === true, tabId: actSch.tabId || null, pageUuid: actSch.pageUuid || null, current: actSch.current || null, error: actSch.error || null } : null,
      pcb: actPcb ? { ok: actPcb.ok === true, skipped: actPcb.skipped === true, ready: actPcb.ready === true, tabId: actPcb.tabId || null, pcbUuid: actPcb.pcbUuid || null, current: actPcb.current || null, error: actPcb.error || null } : null,
      steps: (probe.steps || []).map((s) => ({ name: s.name, ok: s.ok, ms: s.ms, note: s.ok ? (s.note || '') : ((s.error && s.error.message) || s.note || '') }))
    };
    if (probe.project && probe.project.uuid) {
      report.project.uuid = probe.project.uuid;
      report.project.name = probe.project.friendlyName || report.project.name;
      report.project.description = probe.project.description !== undefined ? probe.project.description : null;
    }
    report.docs = probe.docs || null;

    // 5) validations: metadata + activation + netlists (never treat missing data as PASS)
    if (!probe.project || !probe.project.uuid) {
      throw new StageError('probe-result', 'NO_PROJECT', '未能从编辑器读取工程信息（project.uuid 为空）');
    }
    if (!options.skipActivation) {
      if (!actSch || actSch.ok !== true || actSch.ready !== true) {
        throw new StageError('activation-schematic', 'SCHEMATIC_NOT_READY', `原理图文档打开/激活/就绪失败：${actSch && actSch.error ? actSch.error.message : (actSch ? `ready=${actSch.ready}, tabId=${actSch.tabId}` : '无结果')}`, actSch || null);
      }
      if (!actPcb || actPcb.ok !== true || actPcb.ready !== true) {
        throw new StageError('activation-pcb', 'PCB_NOT_READY', `PCB 文档打开/激活/就绪失败：${actPcb && actPcb.error ? actPcb.error.message : (actPcb ? `ready=${actPcb.ready}, tabId=${actPcb.tabId}` : '无结果')}`, actPcb || null);
      }
    }

    const schNode = probe.netlists ? probe.netlists.schematic : null;
    const pcbNode = probe.netlists ? probe.netlists.pcb : null;
    let schModel;
    let pcbModel;
    try {
      schModel = parseJlcNetlist(schNode && schNode.ok ? schNode.text : null, 'schematic');
    } catch (e) {
      throw new StageError('netlist-schematic', 'NETLIST_UNAVAILABLE', '原理图网表不可用：' + e.message, {
        activation: actSch ? { ok: actSch.ok === true, skipped: actSch.skipped === true, ready: actSch.ready === true, tabId: actSch.tabId || null } : null,
        netlistSource: schNode ? schNode.source || null : null,
        probeErrors: (schNode && schNode.errors) || [],
        hint: options.skipActivation
          ? '已指定 --skip-activation：未打开/激活原理图文档时网表 API 返回空串/undefined。本工具按设计报错退出 3，绝不当作 PASS。'
          : '请确认工程可被 lceda-pro 正常打开，且原理图/PCB 文档可激活并就绪。'
      });
    }
    try {
      pcbModel = parseJlcNetlist(pcbNode && pcbNode.ok ? pcbNode.text : null, 'pcb');
    } catch (e) {
      throw new StageError('netlist-pcb', 'NETLIST_UNAVAILABLE', 'PCB 网表不可用：' + e.message, {
        activation: actPcb ? { ok: actPcb.ok === true, skipped: actPcb.skipped === true, ready: actPcb.ready === true, tabId: actPcb.tabId || null } : null,
        netlistSource: pcbNode ? pcbNode.source || null : null,
        probeErrors: (pcbNode && pcbNode.errors) || [],
        hint: options.skipActivation ? '已指定 --skip-activation。本工具按设计报错退出 3，绝不当作 PASS。' : undefined
      });
    }
    report.api.netlistFormat = { schematicVersion: schModel.version, pcbVersion: pcbModel.version };
    report.api.netlistSource = { schematic: (schNode && schNode.source) || null, pcb: (pcbNode && pcbNode.source) || null };

    // 6) authoritative comparison + rules
    const comparison = compareNetlists(schModel, pcbModel);
    const evaluation = evaluateRules({ sch: schModel, pcb: pcbModel, comparison });

    // 7) BOM (supplemental, non-blocking)
    const bomSch = parseBomCsv(probe.bom && probe.bom.schematic ? probe.bom.schematic.text : null);
    const bomPcb = parseBomCsv(probe.bom && probe.bom.pcb ? probe.bom.pcb.text : null);
    const bomConsistency = compareBoms(bomSch, bomPcb);
    report.bom = {
      schematic: slimBom(bomSch, probe.bom && probe.bom.schematic),
      pcb: slimBom(bomPcb, probe.bom && probe.bom.pcb),
      consistency: bomConsistency
    };

    // 8) BETA secondary signal (never used for BLOCK)
    const beta = buildBetaSection(probe.beta, comparison);
    report.beta = Object.assign({}, beta, { rawBetaFiles: probe.betaFiles || null });

    const betaDef = RULE_DEFS.find((d) => d.id === 'R-BETA-DEGRADED');
    const bomDef = RULE_DEFS.find((d) => d.id === 'R-BOM-HINT');
    const bomMismatchCount = bomConsistency.comparable
      ? bomConsistency.mismatches.length + bomConsistency.onlyInSchematic.length + bomConsistency.onlyInPcb.length
      : 0;
    const infoRules = [
      {
        id: 'R-BETA-DEGRADED', severity: 'INFO', title: betaDef.title, description: betaDef.description,
        fired: beta.degraded === true, hitCount: beta.degraded ? 1 : 0, detail: beta.interpretation
      },
      {
        id: 'R-BOM-HINT', severity: 'INFO', title: bomDef.title, description: bomDef.description,
        fired: bomMismatchCount > 0, hitCount: bomMismatchCount,
        detail: !bomConsistency.comparable
          ? (bomConsistency.note || 'BOM 不可比较')
          : (bomMismatchCount === 0
            ? `两侧 BOM 封装/注释一致（共 ${bomSch.designatorCount} 个位号）`
            : `提示 ${bomMismatchCount} 处 BOM 差异（非阻断）`)
      }
    ];
    report.rules = [...evaluation.rules, ...infoRules];

    const findings = [...evaluation.findings];
    if (beta.degraded) {
      findings.push({
        ruleId: 'R-BETA-DEGRADED', severity: 'INFO', title: 'BETA 二次信号降级', message: beta.interpretation,
        evidence: { mode: beta.mode, ok: beta.ok, error: beta.error, degradationReasons: beta.degradationReasons }
      });
    }
    if (bomMismatchCount > 0) {
      findings.push({
        ruleId: 'R-BOM-HINT', severity: 'INFO', title: 'BOM 封装/注释提示（非阻断）',
        message: `BOM 提示 ${bomMismatchCount} 处差异（仅信息，不影响判定）`, evidence: bomConsistency
      });
    }
    report.findings = findings;
    report.diffs = comparison.diffs;
    report.singleEnded = evaluation.singleEnded;

    report.stats = {
      schematic: schModel.stats,
      pcb: pcbModel.stats,
      compared: {
        components: new Set([...schModel.components.keys(), ...pcbModel.components.keys()]).size,
        nets: new Set([...schModel.nets.keys(), ...pcbModel.nets.keys()]).size,
        pins: new Set([...schModel.pins.keys(), ...pcbModel.pins.keys()]).size
      },
      diffCount: comparison.counts.total,
      diffByKind: { net: comparison.counts.net, pin: comparison.counts.pin, component: comparison.counts.component },
      falsePositiveCount: 0,
      falsePositiveDefinition: '已产出差异中缺乏原始网表逐引脚证据、经复核不成立的条数；本工具所有差异均直接来自原始网表，不做启发式推断',
      singleEnded: {
        inSchematic: schModel.singleEnded.length,
        inPcb: pcbModel.singleEnded.length,
        uniqueTotal: evaluation.singleEnded.inDiff.length + evaluation.singleEnded.notInDiff.length,
        inDiff: evaluation.singleEnded.inDiff.length,
        notInDiff: evaluation.singleEnded.notInDiff.length
      },
      findings: {
        block: findings.filter((f) => f.severity === 'BLOCK').length,
        warn: findings.filter((f) => f.severity === 'WARN').length,
        info: findings.filter((f) => f.severity === 'INFO').length
      },
      betaSecondary: { called: beta.called, ok: beta.ok, itemCount: beta.itemCount }
    };

    exitCode = evaluation.exitCode;
    report.status = evaluation.status;
    report.exitCode = exitCode;
    report.verdict = {
      status: report.status,
      exitCode,
      label: STATUS_LABEL[report.status],
      blockFindings: report.stats.findings.block,
      warnFindings: report.stats.findings.warn,
      infoFindings: report.stats.findings.info
    };
  } catch (e) {
    exitCode = EXIT.ERROR;
    report.status = 'ERROR';
    report.exitCode = EXIT.ERROR;
    report.verdict = { status: 'ERROR', exitCode: EXIT.ERROR, label: STATUS_LABEL.ERROR, blockFindings: 0, warnFindings: 0, infoFindings: 0 };
    report.errors.push({
      stage: e.stage || 'error',
      code: e.code || e.name || 'ERROR',
      message: e.message || String(e),
      detail: e.detail !== undefined ? e.detail : null
    });
    progress('error', `stage=${e.stage || 'error'} code=${e.code || e.name || 'ERROR'}`);
  } finally {
    if (sessionId && !options.keepSession) {
      const c = closePromise ? await closePromise : await closeSessionAsync(sessionId, { cli: options.cli });
      report.environment.cli.sessionClosed = c.ok === true;
      progress('close', c.ok === true ? '完成' : '未确认成功（不影响已生成的判定证据）');
    } else if (sessionId && options.keepSession) {
      report.environment.cli.sessionClosed = false;
    }
    if (fpBefore && report.project) {
      try {
        const fpAfter = fingerprintProject(fpBefore.projectFile);
        report.project.fingerprint.unchangedAfterRun = fpAfter.aggregateSha256 === fpBefore.aggregateSha256;
        report.project.fingerprint.afterAggregateSha256 = fpAfter.aggregateSha256;
      } catch {
        // keep null
      }
    }
    const finished = new Date();
    report.environment.invocation.finishedAt = finished.toISOString();
    report.environment.invocation.totalMs = finished - started;
    try {
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), 'utf8');
      fs.writeFileSync(mdPath, renderMarkdown(report), 'utf8');
    } catch (e) {
      exitCode = EXIT.ERROR;
      report.errors.push({ stage: 'report-write', code: 'WRITE_FAILED', message: '报告写入失败：' + e.message });
    }
  }

  return { report, exitCode, jsonPath, mdPath };
}
