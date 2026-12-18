// Rule engine: verdict (PASS / WARN / BLOCK) + exit code (0 / 1 / 2). Environment/API errors are handled by check.mjs (exit 3).

export const EXIT = { PASS: 0, WARN: 1, BLOCK: 2, ERROR: 3 };

export const RULE_DEFS = [
  {
    id: 'R-NET-DIFF',
    severity: 'BLOCK',
    title: '普通逐引脚网表差异',
    description: '原理图与 PCB 网表在器件/引脚/网络成员上存在任意不一致（基于原始网表的逐引脚权威对比）。'
  },
  {
    id: 'R-SINGLE-IN-DIFF',
    severity: 'BLOCK',
    title: '单端网络出现在网表差异中',
    description: '某网络按非空 net 分组后引脚数为 1（单端），且该网络同时出现在网表差异中。'
  },
  {
    id: 'R-SINGLE-ONLY',
    severity: 'WARN',
    title: '仅单端网络（不在差异中）',
    description: '某网络按非空 net 分组后引脚数为 1（单端），两侧一致且不在网表差异中——提示人工确认是否悬空/未连接。'
  },
  {
    id: 'R-BETA-DEGRADED',
    severity: 'INFO',
    title: 'BETA 二次信号（netlistComparison）降级/异常',
    description: 'SYS_Tool.netlistComparison 为 BETA，仅记录调用与结果、不参与放行判定；异常或与权威对比不一致时在本条说明。'
  },
  {
    id: 'R-BOM-HINT',
    severity: 'INFO',
    title: 'BOM 封装/注释一致性提示（非阻断）',
    description: '仅作补充元数据与可选提示，不参与放行判定。'
  }
];

export function severityRank(s) {
  return s === 'BLOCK' ? 3 : s === 'WARN' ? 2 : s === 'INFO' ? 1 : 0;
}

/**
 * @param {object} p
 * @param {object} p.sch parsed schematic netlist model
 * @param {object} p.pcb parsed PCB netlist model
 * @param {object} p.comparison result of compareNetlists()
 */
export function evaluateRules({ sch, pcb, comparison }) {
  const diffNetNames = new Set(comparison.diffs.filter((d) => d.kind === 'net').map((d) => d.object));
  const diffByName = new Map(comparison.diffs.filter((d) => d.kind === 'net').map((d) => [d.object, d]));

  // union of single-ended nets on either side (normalized net names)
  const singleUnion = new Map();
  for (const s of sch.singleEnded) {
    const e = singleUnion.get(s.net) || { net: s.net, sides: [], pins: {} };
    e.sides.push('schematic');
    e.pins.schematic = s.pin;
    singleUnion.set(s.net, e);
  }
  for (const s of pcb.singleEnded) {
    const e = singleUnion.get(s.net) || { net: s.net, sides: [], pins: {} };
    e.sides.push('pcb');
    e.pins.pcb = s.pin;
    singleUnion.set(s.net, e);
  }
  const singleAll = [...singleUnion.values()].sort((a, b) => a.net.localeCompare(b.net, 'en', { numeric: true }));
  const singleInDiff = singleAll.filter((e) => diffNetNames.has(e.net));
  const singleNotInDiff = singleAll.filter((e) => !diffNetNames.has(e.net));

  const findings = [];

  // R-NET-DIFF
  if (comparison.diffs.length > 0) {
    findings.push({
      ruleId: 'R-NET-DIFF',
      severity: 'BLOCK',
      title: '普通逐引脚网表差异',
      message: `逐引脚权威对比发现 ${comparison.diffs.length} 项差异（网络 ${comparison.counts.net} / 引脚 ${comparison.counts.pin} / 器件 ${comparison.counts.component}）`,
      evidence: { diffIds: comparison.diffs.map((d) => d.id) }
    });
  }

  // R-SINGLE-IN-DIFF (one finding per net)
  for (const e of singleInDiff) {
    const diff = diffByName.get(e.net);
    findings.push({
      ruleId: 'R-SINGLE-IN-DIFF',
      severity: 'BLOCK',
      title: '单端网络出现在网表差异中',
      object: e.net,
      message: `单端网络 ${e.net}（${describeSingle(e)}）同时出现在网表差异中（${diff ? diff.detail : '网络差异'}）`,
      evidence: { net: e.net, single: e, diff: diff || null }
    });
  }

  // R-SINGLE-ONLY (one finding per net)
  for (const e of singleNotInDiff) {
    findings.push({
      ruleId: 'R-SINGLE-ONLY',
      severity: 'WARN',
      title: '仅单端网络（不在差异中）',
      object: e.net,
      message: `单端网络 ${e.net}（${describeSingle(e)}）两侧一致且不在网表差异中，请人工确认是否悬空/未连接`,
      evidence: { net: e.net, single: e }
    });
  }

  const blockFindings = findings.filter((f) => f.severity === 'BLOCK');
  const warnFindings = findings.filter((f) => f.severity === 'WARN');
  const status = blockFindings.length > 0 ? 'BLOCK' : warnFindings.length > 0 ? 'WARN' : 'PASS';
  const exitCode = status === 'BLOCK' ? EXIT.BLOCK : status === 'WARN' ? EXIT.WARN : EXIT.PASS;

  const hitCounts = {};
  for (const f of findings) hitCounts[f.ruleId] = (hitCounts[f.ruleId] || 0) + 1;

  const rules = RULE_DEFS.filter((d) => ['R-NET-DIFF', 'R-SINGLE-IN-DIFF', 'R-SINGLE-ONLY'].includes(d.id)).map((d) => {
    const hitCount = hitCounts[d.id] || 0;
    return {
      id: d.id,
      severity: d.severity,
      title: d.title,
      description: d.description,
      fired: hitCount > 0,
      hitCount,
      detail: ruleDetail(d.id, { comparison, singleInDiff, singleNotInDiff, hitCount })
    };
  });

  return {
    status,
    exitCode,
    rules,
    findings,
    singleEnded: {
      schematic: sch.singleEnded,
      pcb: pcb.singleEnded,
      inDiff: singleInDiff,
      notInDiff: singleNotInDiff
    }
  };
}

function describeSingle(e) {
  const parts = [];
  if (e.pins.schematic) parts.push(`原理图 ${e.pins.schematic}`);
  if (e.pins.pcb) parts.push(`PCB ${e.pins.pcb}`);
  return parts.join(' / ') || '1 个引脚';
}

function ruleDetail(id, ctx) {
  const { comparison, singleInDiff, singleNotInDiff, hitCount } = ctx;
  if (id === 'R-NET-DIFF') {
    return hitCount > 0
      ? `命中 ${hitCount} 项：${comparison.diffs.slice(0, 6).map((d) => d.object).join('、')}${comparison.diffs.length > 6 ? ' 等' : ''}`
      : '未命中：两侧网表逐引脚一致（0 项差异）';
  }
  if (id === 'R-SINGLE-IN-DIFF') {
    return hitCount > 0
      ? `命中 ${hitCount} 个单端网络：${singleInDiff.map((e) => e.net).join('、')}`
      : '未命中：没有单端网络出现在网表差异中';
  }
  if (id === 'R-SINGLE-ONLY') {
    return hitCount > 0
      ? `命中 ${hitCount} 个单端网络：${singleNotInDiff.map((e) => e.net).join('、')}`
      : '未命中：没有“仅单端且不在差异中”的网络';
  }
  return '';
}
