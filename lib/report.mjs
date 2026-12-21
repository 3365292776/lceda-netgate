// JSON report shape + Markdown rendering for lceda-netgate.
export const TOOL = { name: 'lceda-netgate', version: '0.1.0', topic: '#嘉立创EDA AI生态热身赛' };

export const STATUS_LABEL = {
  PASS: '通过（无网表差异、无单端告警）',
  WARN: '警告（存在待人工确认的单端网络，无硬阻断差异）',
  BLOCK: '阻断（存在必须处理的网表差异/单端×差异交叉隐患）',
  ERROR: '错误（环境/API/工程数据异常，未完成核对；不视为通过）'
};

export const EXIT_MEANING = {
  0: 'PASS',
  1: 'WARN',
  2: 'BLOCK',
  3: 'ERROR（环境/API/工程异常）'
};

export function baseReport({ projectArg, outDir, options }) {
  const now = new Date().toISOString();
  return {
    schemaVersion: '1.0',
    tool: { ...TOOL },
    generatedAt: now,
    status: 'ERROR',
    exitCode: 3,
    verdict: { status: 'ERROR', exitCode: 3, label: STATUS_LABEL.ERROR, blockFindings: 0, warnFindings: 0, infoFindings: 0 },
    options: {
      projectArg: projectArg || null,
      outDir: outDir || null,
      betaMode: options && options.betaMode ? options.betaMode : 'uuid',
      skipActivation: !!(options && options.skipActivation),
      cli: (options && options.cli) || null
    },
    project: null,
    docs: null,
    environment: {
      platform: process.platform,
      arch: process.arch,
      node: process.version,
      cwd: process.cwd(),
      cli: {
        command: (options && options.cli) || process.env.LCEDA_PRO_BIN || 'lceda-pro',
        cliVersion: null,
        bridgeVersion: null,
        bridgeEndpoint: null,
        connectedAfterOpen: null,
        sessionId: null,
        sessionClosed: null
      },
      invocation: { startedAt: now, finishedAt: null, openMs: null, probeMs: null, totalMs: null }
    },
    api: {
      probe: { file: 'lib/invoke/probe.js', version: null, startedAt: null, finishedAt: null, durationMs: null, args: null, readyState: null, metadataAttempts: null },
      netlistFormat: { schematicVersion: null, pcbVersion: null },
      netlistSource: { schematic: null, pcb: null },
      betaMode: (options && options.betaMode) || 'uuid'
    },
    activation: null,
    stats: null,
    rules: [],
    findings: [],
    diffs: [],
    singleEnded: null,
    bom: null,
    beta: null,
    errors: []
  };
}

export function buildBetaSection(probeBeta, comparison) {
  const authoritativeDiffCount = comparison ? comparison.counts.total : null;
  const b = probeBeta || { called: false };
  const sec = {
    name: 'SYS_Tool.netlistComparison',
    docsClass: 'SYS_Tool（运行时 eda.sys_Tool）',
    visibility: 'beta',
    mode: b.mode || null,
    called: b.called === true,
    ok: b.ok === true,
    argsType: b.argsType || null,
    startedAt: b.startedAt || null,
    durationMs: b.durationMs !== undefined ? b.durationMs : null,
    itemCount: null,
    typeCounts: null,
    net1NonEmptyCount: null,
    net2NonEmptyCount: null,
    bothEmptyCount: null,
    keysSeen: null,
    itemsSample: [],
    itemObjectNames: [],
    error: b.error || null,
    note: b.note || null,
    authoritative: false,
    verdictInfluence: 'none',
    degraded: false,
    degradationReasons: [],
    interpretation: ''
  };
  if (b.called && b.ok) {
    sec.itemCount = b.itemCount;
    sec.typeCounts = b.typeCounts;
    sec.net1NonEmptyCount = b.net1NonEmptyCount;
    sec.net2NonEmptyCount = b.net2NonEmptyCount;
    sec.bothEmptyCount = b.bothEmptyCount;
    sec.keysSeen = b.keysSeen;
    sec.items = b.items || [];
    sec.itemsSample = (b.items || []).slice(0, 5);
    sec.itemObjectNames = (b.items || []).map((x) => x.object);
  }
  if (b.called && !b.ok) {
    sec.degraded = true;
    sec.degradationReasons.push('BETA 调用抛错/失败，已降级记录，不影响权威判定');
  }
  if (b.called && b.ok && authoritativeDiffCount === 0 && b.itemCount > 0) {
    sec.degraded = true;
    sec.degradationReasons.push(`BETA 报 ${b.itemCount} 条差异但权威逐引脚对比为 0，且 net2 非空 ${b.net2NonEmptyCount}/${b.itemCount} 条：判为与原始网表不一致的 BETA 结果（疑似假差异）`);
  }
  if (b.error) {
    sec.interpretation = `BETA 调用异常（${b.error.name}: ${b.error.message}）；已记录降级，不参与放行判定`;
  } else if (!b.called) {
    sec.interpretation = b.note || '未调用 BETA 二次信号';
  } else if (b.mode === 'file') {
    sec.interpretation = 'BETA 以 File 入参调用：实测客户端 4.1.128 下抛 TypeError，已记录降级，不参与放行判定';
  } else if (b.itemCount === 0) {
    sec.interpretation = 'BETA 返回 0 条差异（仅记录，不参与放行判定）';
  } else if (authoritativeDiffCount === 0) {
    sec.interpretation = `BETA 返回 ${b.itemCount} 条差异，但权威逐引脚对比为 0；其中 net1 非空 ${b.net1NonEmptyCount}/${b.itemCount} 条、net2 非空 ${b.net2NonEmptyCount}/${b.itemCount} 条 → BETA 结果与原始网表不一致（实测 sch↔pcb 全量假差异、PCB 侧恒空），不参与放行判定`;
  } else {
    sec.interpretation = `BETA 返回 ${b.itemCount} 条差异，权威逐引脚对比为 ${authoritativeDiffCount} 项；BETA 仅作二次信号，不参与放行判定`;
  }
  return sec;
}

/* ------------------------------ Markdown ------------------------------ */

function esc(s) {
  return String(s === null || s === undefined ? '' : s).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function code(s) {
  if (s === null || s === undefined || s === '') return '—';
  return '`' + String(s).replace(/`/g, '\\`') + '`';
}

function arr(a) {
  if (!Array.isArray(a) || a.length === 0) return '（无）';
  return a.map((x) => '`' + x + '`').join(', ');
}

function table(headers, rows) {
  const out = [];
  out.push('| ' + headers.join(' | ') + ' |');
  out.push('| ' + headers.map(() => '---').join(' | ') + ' |');
  for (const r of rows) out.push('| ' + r.map(esc).join(' | ') + ' |');
  return out.join('\n');
}

export function renderMarkdown(r) {
  const L = [];
  L.push('# lceda-netgate 投板预检报告');
  L.push('');
  L.push(`**判定：${r.status}（退出码 ${r.exitCode}）** — ${STATUS_LABEL[r.status] || ''}`);
  L.push('');
  L.push(`- 生成时间：${r.generatedAt}`);
  L.push(`- 工具：${r.tool.name} ${r.tool.version}`);
  L.push(`- 话题：${r.tool.topic}`);
  L.push(`- 退出码约定：0=PASS，1=WARN，2=BLOCK，3=ERROR（环境/API/工程异常）`);
  L.push('');

  // Errors first for ERROR status
  if (r.errors && r.errors.length > 0) {
    L.push('## 0. 错误（未完成核对，不视为通过）');
    L.push('');
    L.push(table(['阶段', '代码', '信息'], r.errors.map((e) => [e.stage, e.code || '', e.message || ''])));
    const details = r.errors.filter((e) => e.detail !== undefined && e.detail !== null);
    if (details.length) {
      L.push('');
      L.push('```json');
      L.push(JSON.stringify(details.map((d) => ({ stage: d.stage, detail: d.detail })), null, 2));
      L.push('```');
    }
    L.push('');
  }

  // 1. Project & fingerprint
  L.push('## 1. 工程与指纹');
  L.push('');
  if (r.project) {
    const p = r.project;
    const fp = p.fingerprint || {};
    L.push(table(['项', '值'], [
      ['工程名（API）', p.name || '—'],
      ['工程 UUID（API）', code(p.uuid)],
      ['工程路径', code(p.projectFile)],
      ['工程类型', p.kind === 'folder' ? '文件夹工程（.eprj3）' : (p.kind || '—')],
      ['eprj3 created_at', p.eprj3 && p.eprj3.createdAt ? p.eprj3.createdAt : '—'],
      ['eprj3 updated_at', p.eprj3 && p.eprj3.updatedAt ? p.eprj3.updatedAt : '—'],
      ['文件数 / 总字节', `${fp.fileCount ?? '—'} / ${fp.totalBytes ?? '—'}`],
      ['文件指纹聚合 SHA-256', code(fp.aggregateSha256)],
      ['运行前后文件未变', fp.unchangedAfterRun === true ? '是' : (fp.unchangedAfterRun === false ? '否' : '—')]
    ]));
    L.push('');
    if (Array.isArray(fp.files) && fp.files.length) {
      L.push('<details><summary>逐文件指纹（SHA-256 / mtime / size）</summary>');
      L.push('');
      L.push(table(['文件', '大小(byte)', 'mtime', 'SHA-256'], fp.files.map((f) => [code(f.path), f.size, f.mtime, code(f.sha256)])));
      L.push('');
      L.push('</details>');
      L.push('');
    }
  } else {
    L.push('（工程未能解析，无指纹数据）');
    L.push('');
  }
  if (r.docs) {
    const d = r.docs;
    L.push(`- 原理图：${(d.schematics || []).map((s) => `${s.name}（${s.uuid}）`).join('、') || '—'}`);
    L.push(`- 原理图图页：${(d.pages || []).map((pg) => `${pg.name}（${pg.uuid}）`).join('、') || '—'}`);
    L.push(`- PCB：${(d.pcbs || []).map((x) => `${x.name}（${x.uuid}）`).join('、') || '—'}`);
    L.push('');
  }

  // 2. Environment & API
  L.push('## 2. 环境与 API');
  L.push('');
  const ec = r.environment.cli;
  const inv = r.environment.invocation;
  L.push(table(['项', '值'], [
    ['平台 / Node', `${r.environment.platform}/${r.environment.arch} / ${r.environment.node}`],
    ['CLI 命令', code(ec.command)],
    ['CLI 版本（--help 头）', ec.cliVersion || '—'],
    ['bridgeVersion（doctor）', ec.bridgeVersion || '—'],
    ['bridge endpoint', ec.bridgeEndpoint || '—'],
    ['open 耗时 / invoke 耗时 / 总耗时', `${inv.openMs ?? '—'} ms / ${inv.probeMs ?? '—'} ms / ${inv.totalMs ?? '—'} ms`],
    ['BETA 模式', r.api.betaMode],
    ['探测脚本版本', r.api.probe.version || '—'],
    ['探测开始 / 结束', `${r.api.probe.startedAt || '—'} / ${r.api.probe.finishedAt || '—'}`],
    ['网表 JSON 版本（原理图 / PCB）', `${r.api.netlistFormat.schematicVersion ?? '—'} / ${r.api.netlistFormat.pcbVersion ?? '—'}`],
    ['网表来源（原理图）', r.api.netlistSource.schematic || '—'],
    ['网表来源（PCB）', r.api.netlistSource.pcb || '—'],
    ['会话关闭', ec.sessionClosed === true ? '是' : (ec.sessionClosed === false ? '否' : '—')]
  ]));
  L.push('');
  if (r.activation) {
    L.push(table(['激活阶段', '结果', '耗时(ms)', '说明'], (r.activation.steps || []).map((s) => [s.name, s.ok ? 'OK' : 'FAILED', s.ms !== undefined && s.ms !== null ? String(s.ms) : '—', s.note || ''])));
    L.push('');
  }

  // 3. Positive stats
  L.push('## 3. 正向统计（证明真实读取、不是空跑）');
  L.push('');
  if (r.stats) {
    const s = r.stats;
    const row = (label, key) => [label, s.schematic[key], s.pcb[key]];
    L.push(table(['指标', '原理图（sch netlist）', 'PCB（pcb netlist）'], [
      row('器件数（Designator 去重）', 'components'),
      row('引脚数', 'pins'),
      row('有网络引脚数', 'pinsWithNet'),
      row('无网络引脚数（仅计入统计/INFO，不触发 WARN/BLOCK）', 'pinsWithoutNet'),
      row('网络数（非空 net 去重）', 'nets'),
      row('单端网络数（引脚数 == 1）', 'singleEndedNets')
    ]));
    L.push('');
    L.push(`- 已核对：**${s.compared.components} 个器件 / ${s.compared.nets} 个网络 / ${s.compared.pins} 个引脚**（两侧并集）`);
    L.push(`- 差异数（逐引脚权威对比）：**${s.diffCount}**（网络 ${s.diffByKind.net} / 引脚 ${s.diffByKind.pin} / 器件 ${s.diffByKind.component}）`);
    L.push(`- 误报数：**${s.falsePositiveCount}**（定义：已产出差异中缺乏原始网表逐引脚证据、经复核不成立的条数；本工具所有差异均直接来自原始网表，不做启发式推断）`);
    L.push(`- BETA 二次信号差异条数（不参与判定）：**${r.beta && r.beta.itemCount !== null ? r.beta.itemCount : '—'}**`);
    L.push(`- 单端网络汇总：原理图 ${s.singleEnded.inSchematic} 个，PCB ${s.singleEnded.inPcb} 个，去重合计 ${s.singleEnded.uniqueTotal} 个；其中出现在差异中 ${s.singleEnded.inDiff} 个、仅单端不在差异中 ${s.singleEnded.notInDiff} 个`);
    L.push('');
  } else {
    L.push('（核对未完成，无正向统计）');
    L.push('');
  }

  // 4. Rules
  L.push('## 4. 规则判定');
  L.push('');
  if (r.rules && r.rules.length) {
    L.push(table(['规则 ID', '级别', '是否命中', '说明'], r.rules.map((x) => [x.id, x.severity, x.fired ? `命中（${x.hitCount}）` : '未命中', x.detail])));
    L.push('');
  } else {
    L.push('（未执行规则引擎）');
    L.push('');
  }

  // 5. Findings
  L.push('## 5. 发现明细');
  L.push('');
  if (r.findings && r.findings.length) {
    L.push(table(['#', '规则', '级别', '对象', '说明'], r.findings.map((f, i) => [i + 1, f.ruleId, f.severity, f.object || '—', f.message])));
    L.push('');
  } else if (r.status !== 'ERROR') {
    L.push('无发现（全部规则未命中）。');
    L.push('');
  }

  // 6. Diffs
  if (r.status !== 'ERROR') {
    L.push('## 6. 网表差异明细（权威逐引脚对比）');
    L.push('');
    if (r.diffs && r.diffs.length) {
      L.push(table(['类型', '对象', '只在', '原理图侧引脚(net1)', 'PCB 侧引脚(net2)', '仅原理图', '仅 PCB'], r.diffs.map((d) => [
        d.type, d.object, d.onlyIn === 'both' ? '两侧成员不同' : (d.onlyIn === 'schematic' ? '原理图' : 'PCB'),
        d.net1 ? arr(d.net1) : (d.detail || '—'), d.net2 ? arr(d.net2) : '—',
        d.onlyInSchematic ? arr(d.onlyInSchematic) : '—', d.onlyInPcb ? arr(d.onlyInPcb) : '—'
      ])));
      L.push('');
    } else {
      L.push('两侧网表逐引脚一致：0 项差异。');
      L.push('');
    }

    // 7. Single-ended
    L.push('## 7. 单端网络（非空 net 分组后引脚数 == 1）');
    L.push('');
    const se = r.singleEnded;
    if (se && (se.schematic.length || se.pcb.length)) {
      const names = [...new Set([...se.schematic.map((x) => x.net), ...se.pcb.map((x) => x.net)])].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
      L.push(table(['网络', '原理图（引脚）', 'PCB（引脚）', '是否在差异中', '判定'], names.map((n) => {
        const a = se.schematic.find((x) => x.net === n);
        const b = se.pcb.find((x) => x.net === n);
        const inDiff = se.inDiff.some((x) => x.net === n);
        return [n, a ? `${a.pin}（1）` : '—', b ? `${b.pin}（1）` : '—', inDiff ? '是' : '否', inDiff ? 'BLOCK（R-SINGLE-IN-DIFF）' : 'WARN（R-SINGLE-ONLY）'];
      })));
      L.push('');
    } else {
      L.push('两侧均无单端网络（0 个）。');
      L.push('');
    }

    // 8. BOM
    L.push('## 8. BOM 补充信息（仅统计/提示，不参与主判定）');
    L.push('');
    if (r.bom) {
      L.push(table(['项', '原理图 BOM', 'PCB BOM'], [
        ['是否可用', r.bom.schematic.ok ? '是' : `否（${r.bom.schematic.error || '未知'}）`, r.bom.pcb.ok ? '是' : `否（${r.bom.pcb.error || '未知'}）`],
        ['分隔符', r.bom.schematic.delimiter || '—', r.bom.pcb.delimiter || '—'],
        ['物料行数 / 位号数', `${r.bom.schematic.lineItems ?? '—'} / ${r.bom.schematic.designatorCount ?? '—'}`, `${r.bom.pcb.lineItems ?? '—'} / ${r.bom.pcb.designatorCount ?? '—'}`]
      ]));
      L.push('');
      const c = r.bom.consistency || {};
      if (c.comparable) {
        L.push(`- 两侧 BOM 封装/注释一致性：${c.mismatches.length === 0 && c.onlyInSchematic.length === 0 && c.onlyInPcb.length === 0 ? '一致（0 处差异）' : `提示 ${c.mismatches.length} 处字段差异、仅原理图 ${c.onlyInSchematic.length} 个、仅 PCB ${c.onlyInPcb.length} 个（非阻断）`}`);
      } else {
        L.push(`- 一致性提示：${c.note || '不可比较'}`);
      }
      L.push('');
    } else {
      L.push('（无 BOM 数据）');
      L.push('');
    }

    // 9. BETA
    L.push('## 9. BETA 二次信号与降级说明（不参与放行判定）');
    L.push('');
    if (r.beta) {
      const b = r.beta;
      L.push(table(['项', '值'], [
        ['接口', `${b.name}（文档类 ${b.docsClass}，visibility=${b.visibility}）`],
        ['模式 / 是否调用 / 是否成功', `${b.mode ?? '—'} / ${b.called ? '是' : '否'} / ${b.called ? (b.ok ? '是' : '否（异常）') : '—'}`],
        ['调用时间 / 耗时', `${b.startedAt || '—'} / ${b.durationMs !== null ? b.durationMs + ' ms' : '—'}`],
        ['返回条数', b.itemCount !== null ? b.itemCount : '—'],
        ['type 计数', b.typeCounts ? JSON.stringify(b.typeCounts) : '—'],
        ['net1 非空 / net2 非空 / 两侧均空', b.net1NonEmptyCount !== null ? `${b.net1NonEmptyCount} / ${b.net2NonEmptyCount} / ${b.bothEmptyCount}` : '—'],
        ['运行时字段', b.keysSeen ? b.keysSeen.join(', ') : '—'],
        ['异常信息', b.error ? `${b.error.name}: ${b.error.message}` : '—'],
        ['降级记录', b.degraded ? '是：' + b.degradationReasons.join('；') : '否']
      ]));
      L.push('');
      L.push(`**解读**：${b.interpretation}`);
      L.push('');
      if (b.itemsSample && b.itemsSample.length) {
        L.push('原始返回样例（前 5 条）：');
        L.push('');
        L.push('```json');
        L.push(JSON.stringify(b.itemsSample, null, 2));
        L.push('```');
        L.push('');
      }
    } else {
      L.push('（未采集 BETA 数据）');
      L.push('');
    }
  }

  L.push('---');
  L.push('');
  L.push('本报告由 lceda-netgate 自动生成。权威对比数据来自嘉立创EDA专业版真实 API 返回值：`eda.sch_Netlist.getNetlist(\'JLCEDA\')`、`eda.pcb_Net.getNetlist(\'JLCEDA\')`、`eda.*_ManufactureData.getBomFile`，以及 `SYS_Tool.netlistComparison`（BETA，仅作二次信号）。');
  L.push('');
  return L.join('\n');
}
