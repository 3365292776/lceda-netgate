# BETA 二次信号（SYS_Tool.netlistComparison）实测与降级说明

> 相关代码：`lib/invoke/probe.js`（调用与摘要）、`lib/report.mjs`（`buildBetaSection` / `renderMarkdown`）、`lib/check.mjs`（写入报告）。
> 证据来源：复跑 `node tests/run.mjs` 后生成的 `tests/out/*/report.json`（本地产物，已被 git 忽略）；阶段 1 的脱敏实测记录见 `docs/stage1-verify/阶段1验证报告.md`（原始 stdout/stderr 与第三方工程不随仓库分发）。

## 1. 接口事实（本机 4.1.128.eafc08c8 实测）

`lceda-pro doc api --class-name SYS_Tool --method-name netlistComparison` 原文要点：

- `visibility: "beta"`
- 参数：`netlist1`、`netlist2`，类型 `string | ISYS_ToolNetlistSource | File`，均必填
- 文档描述返回字段：`type/object/netlist1Name/netlist2Name`（与运行时不一致）

**运行时实际返回**：数组，元素为 `{ type: "NET", object: "<网络名>", net1: ["位号.引脚", ...], net2: [...] }`；`net2` 才对应第二个入参侧。无坐标字段、无独立的位号/引脚结构字段。

## 2. 阶段 1 实测记录（脱敏，第三方工程不随仓库分发）

阶段 1 在两个本地第三方真实工程的副本上实测。以下只保留结论与数字，不包含工程文件、料号与本机路径。

**工程 A（2 图页 + PCB，296 器件 / 729 引脚 / 71 网络）**：

| 调用 | 耗时 | 结果 |
| --- | --- | --- |
| `netlistComparison(schUuid, pcbUuid)` | 3227 ms | 71 条，全部 `type:"NET"`；`net1` 非空 71 条、`net2` 非空 **0 条** |
| `netlistComparison(pcbUuid, schUuid)` | 919 ms | 71 条；`net1` 全空、`net2` 非空（原理图侧引脚） |
| `netlistComparison(pcbUuid, pcbUuid)` | 1414 ms | `[]`（0 条） |
| `netlistComparison(schUuid, schUuid)` | 22 ms | `[]`（0 条） |
| 先激活 PCB 再调 `(schUuid, pcbUuid)` | 646 ms | 仍为 71 条、`net2` 仍恒空（与激活状态无关） |
| `netlistComparison(schNetlistFile, pcbNetlistFile)` | 132 ms | 抛 `TypeError: Cannot read properties of undefined (reading 'components')`，堆栈指向 `https://modules.lceda.cn/pro-api/0.3.101.420b48f4/api.js:1:40380` |

**工程 B（1 图页 + PCB，4 器件 / 8 引脚 / 3 网络）**复核：`netlistComparison(schUuid, pcbUuid)` 返回 3 条（即全部 3 个网络），`net1` 非空、`net2` 均空；`pcb/pcb` 自比 0 条 —— 与工程 A 表现一致，可复现。

**结论**：跨文档 sch↔pcb 调用会把**全部网络**报成差异（数量恰等于 PCB 网络总数），且第二个入参一侧恒为空，说明 PCB 侧网表没有真正参与比对；两份原始网表逐引脚实际一致。若直接采用该接口做门禁，完全一致的工程会被误判为 BLOCK。

## 3. 本工具的降级设计

1. **权威判定不依赖 BETA**：判定只来自 `sch_Netlist.getNetlist('JLCEDA')` 与 `pcb_Net.getNetlist('JLCEDA')` 两份网表 JSON 的 `components[].pinInfoMap[].net` 逐引脚对比。
2. **BETA 仅作二次信号**：每次运行（默认 `--beta-mode uuid`）仍调用一次 `netlistComparison(schUuid, pcbUuid)`，在 `report.json` 的 `beta` 段记录：
   - `name/service`、`visibility: "beta"`、`mode`、`called`、`ok`
   - `startedAt`、`durationMs`
   - `itemCount`、`typeCounts`
   - `net1NonEmptyCount`、`net2NonEmptyCount`、`bothEmptyCount`
   - `keysSeen`、`itemsSample`（前 5 条原始摘要）
   - `error`（抛错时的 name / message / stackHead）
   - `authoritative: false`、`verdictInfluence: "none"`、`degraded`、`degradationReasons`、`interpretation`
3. **降级判定规则**（`buildBetaSection`，`lib/report.mjs`）：
   - `--beta-mode off`：记录"未调用"；`degraded: false`，不参与判定。
   - 调用了但 `ok === false`（含 `file` 模式抛 `TypeError`）：`degraded: true`，原因"BETA 调用抛错/失败，已降级记录，不影响权威判定"。
   - 调用成功、`itemCount > 0` 且**权威逐引脚对比为 0 差异**：`degraded: true`，原因"BETA 报 N 条差异但权威逐引脚对比为 0，且 net2 非空 0/N 条：判为与原始网表不一致的 BETA 结果（疑似假差异）"。
   - 其余（如权威对比本身非 0、或 BETA 返回 0 条）：`degraded: false`，照实记录。
4. **不影响退出码**：任何 BETA 结果（含抛错、假差异）都不会产生 BLOCK/WARN 发现。降级时命中 INFO 规则 `R-BETA-DEGRADED`，只出现在报告的规则表与发现明细里。

## 4. 验收中的实际表现（自制最小工程 NetgateMini）

NetgateMini 基线为 3 器件 / 2 网络（`N1`、`N2`）/ 6 引脚；T3a / T3b 变体为 4 网络（`N1`~`N4`）。以下为最近一次全量运行 `tests/out/*/report.json` 的真实记录：

| 用例（夹具） | BETA 模式 | 返回与 net 侧计数 | degraded | 退出码 / 判定来源 |
| --- | --- | --- | --- | --- |
| T0（`t1-mini` 基线） | uuid | 2 条（`N1`、`N2`）；net1 非空 2、net2 非空 0 | 是（"BETA 报 2 条差异但权威逐引脚对比为 0，且 net2 非空 0/2 条…疑似假差异"） | 0（PASS，权威 0 差异） |
| T1（`t1-mini` 完全一致） | uuid | 2 条；net1 非空 2、net2 非空 0 | 是（同上） | 0（PASS，权威 0 差异） |
| T2（`t2-netdiff`，真实差异） | uuid | 2 条；net1 非空 2、net2 非空 0 | 否（权威对比本身非 0，不满足"疑似假差异"条件，照实记录） | 2（BLOCK，由权威差异触发） |
| T3a（`t3a-single-warn`，仅单端） | uuid | 4 条；net1 非空 4、net2 非空 0 | 是（疑似假差异，权威对比 0） | 1（WARN，由权威单端触发） |
| T3b（`t3b-single-block`，单端×差异） | uuid | 4 条；net1 非空 4、net2 非空 0 | 否（同 T2） | 2（BLOCK，由权威差异/交叉触发） |
| T4c（`t1-mini`，File 入参） | file | 抛 `TypeError: Cannot read properties of undefined (reading 'components')` | 是（"BETA 调用抛错/失败，已降级记录，不影响权威判定"） | 0（PASS，权威 0 差异） |

T1 中 BETA 返回样例（`tests/out/T1/report.json` 的 `beta.itemsSample`）：

```json
[
  { "type": "NET", "object": "N1", "net1": ["C1.1", "R1.1", "R2.1"], "net2": [] },
  { "type": "NET", "object": "N2", "net1": ["C1.2", "R1.2", "R2.2"], "net2": [] }
]
```

> 注：所有用例中 BETA 均**未**参与判定（`verdictInfluence: "none"`）；"降级"标记只说明 BETA 结果被记录为不可信/异常，并不改变退出码。
