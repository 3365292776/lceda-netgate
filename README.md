# lceda-netgate — EDA 投板预检门禁 CLI

> 交付话题：**#嘉立创EDA AI生态热身赛** ｜ 赛道：工具生态（插件 / CLI / SDK / 脚本）｜ 形式：个人赛

`lceda-netgate` 是一个面向硬件工程师、开源硬件维护者的**投板 / 改版 / 交接前预检门禁**命令行工具：
真实打开嘉立创EDA专业版（`lceda-pro`）工程，分别读取**原理图网表**与 **PCB 网表**，做**逐引脚权威对比**，
再叠加**单端网络 × 网表差异**的交叉规则，输出 `PASS / WARN / BLOCK` 三级判定、可直接给人看的 Markdown 报告与给 CI 用的退出码。

它不是内置功能的套壳，也不是给编辑器加一个按钮：内置对比只回答"两份网表哪里不一样"，
`lceda-netgate` 回答的是"**这个工程现在能不能放行去投板**"——把差异、单端网络、BOM 补充信息、工程指纹、API/环境版本收进一份可审计的放行证据里，并用退出码接入 CI 门禁。

---

## 1. 解决什么问题

- 改版 / 换料 / 交接 / 投板前，原理图改了但 PCB 没同步、或同步错了，等问题到板厂才发现代价很高。
- 内置的单项对比（`netlistComparison` / `pcbComparison` / `schematicComparison`）是**单点信号**：不做放行分级、不出可归档报告、不接 CI，且 `netlistComparison` 目前是 BETA（见第 3 节实测）。
- 还有一类"单看对比看不出来"的隐患：某个网络只有 1 个引脚（单端 / 可能悬空）。如果它在两侧一致，是**待确认**；如果它同时出现在网表差异里，就是**真问题**。只有把"单端判定"与"差异判定"交叉起来才能区分。

## 2. 判定规则与退出码

| 退出码 | 判定 | 含义 |
| --- | --- | --- |
| `0` | `PASS` | 逐引脚对比 0 差异，且没有"仅单端"网络 |
| `1` | `WARN` | 存在仅单端网络（两侧一致、不在差异中）→ 提示人工确认是否悬空/未连接 |
| `2` | `BLOCK` | 存在普通逐引脚网表差异，或单端网络同时出现在网表差异中 |
| `3` | `ERROR` | 环境 / CLI / API / 工程数据异常，**未完成核对，绝不视为通过** |

规则表（`lib/rules.mjs`）：

| 规则 ID | 级别 | 触发条件 |
| --- | --- | --- |
| `R-NET-DIFF` | BLOCK | 两侧网表逐引脚权威对比存在任意差异（器件 / 引脚 / 网络成员） |
| `R-SINGLE-IN-DIFF` | BLOCK | 某网络按非空 net 分组后引脚数为 1（单端），且该网络出现在网表差异中（每个网络一条发现） |
| `R-SINGLE-ONLY` | WARN | 某网络是单端，但两侧一致、不在差异中（每个网络一条发现） |
| `R-BETA-DEGRADED` | INFO | BETA 接口 `SYS_Tool.netlistComparison` 异常或与权威对比不一致，仅记录、不参与判定 |
| `R-BOM-HINT` | INFO | 两侧 BOM 封装/注释不一致（可选提示，非阻断）；BOM 只做补充元数据与统计 |

补充约定：

- **无网络引脚**（`net` 为空 / 未连接）只计入正向统计与 INFO，**不触发 WARN / BLOCK**（自制夹具中为 0；阶段 1 脱敏记录里某真实工程两侧各有 31 个）。
- 汇总顺序：有 BLOCK 即 `BLOCK`；否则有 WARN 即 `WARN`；否则 `PASS`。
- 任何 API 返回空串 / `undefined` / 缺 `components` 都按 `ERROR` 退出 3，不会伪造 `PASS`。

## 3. 为什么不直接用内置对比？

这是阶段 1 用两个本地真实工程逐一实测后的结论（脱敏后的完整结论、数字与调用耗时见 `docs/stage1-verify/阶段1验证报告.md` 与 `docs/BETA降级说明.md`；两个第三方工程本身及其原始输出不随仓库分发）：

1. **`SYS_Tool.netlistComparison` 是 BETA，且对 sch↔pcb 给出全量假差异。**
   在阶段 1 的工程 A（296 器件 / 71 网络 / 729 引脚）上，接口返回 71 条 `NET` 差异，但逐一核对原始网表后发现：71 条里 `net1` 非空 71 条、`net2` 非空 **0 条**（PCB 侧恒空），而两份网表逐引脚实际完全一致（0 差异）。工程 B（4 器件 / 3 网络）同样复现。若直接拿它当判定依据，一个完全正确的工程会被判成几十项差异。
   在当前的自制最小工程 NetgateMini（3 器件 / 2 网络 / 6 引脚）上同样复现：BETA 报 2 条（`N1`、`N2`），`net2` 全空，权威对比 0 差异 → 被记录为降级（`R-BETA-DEGRADED`，INFO）。
2. **它只返回对象级信息。** 运行时字段只有 `{type, object, net1, net2}`（接口文档写的是 `netlist1Name / netlist2Name`，与运行时不一致），没有位号 / 引脚 / PCB 坐标的结构化定位，无法直接给出"某网络下哪个位号的哪个引脚不一致"。
3. **File 入参不可用。** 传入导出网表文件（`File`）调用时抛 `TypeError: Cannot read properties of undefined (reading 'components')`（堆栈指向 `pro-api/0.3.101.420b48f4/api.js`）。
4. **它只是"对比"，不是"门禁"。** 没有分级、没有退出码、没有报告、没有指纹，也没有单端网络 × 差异的交叉规则。

因此本工具的设计是：**权威判定只信两份原始网表（`sch_Netlist.getNetlist('JLCEDA')` 与 `pcb_Net.getNetlist('JLCEDA')`）的 `components[].pinInfoMap[].net` 逐引脚对比**；`netlistComparison` 降级为**BETA 二次信号**，记录调用时间 / 耗时 / 原始摘要 / 降级原因，`authoritative: false`、`verdictInfluence: "none"`，**不参与 BLOCK/WARN 判定**。详见 `docs/BETA降级说明.md`。

> 定位能力的实话：本工具目前提供到 **位号.引脚 / 网络成员级** 的差异定位（例如 `C1.1`、网络 `N1` 仅原理图多出 `C1.1`），**不提供 PCB 坐标**。

## 4. 目录结构

```
lceda-netgate/
├─ bin/netgate.mjs              CLI 入口（参数解析、摘要输出、退出码）
├─ lib/
│  ├─ check.mjs                 编排：指纹 → 打开会话 → 探测与元数据并行 → 权威对比 → 规则 → BOM/BETA → 报告
│  ├─ lceda.mjs                 调用 lceda-pro（同步/异步 open / invoke / doctor / session close，支持并行与异步关闭）
│  ├─ invoke/probe.js           在编辑器内执行的探测脚本（激活文档、取网表 / BOM / BETA）
│  ├─ netlist.mjs               网表解析（规范化）与逐引脚对比
│  ├─ bom.mjs                   BOM CSV 解析（TAB/逗号、Designator 拆分）与可选一致性提示
│  ├─ rules.mjs                 规则引擎与退出码映射
│  ├─ fingerprint.mjs           工程解析与 SHA-256 指纹
│  └─ report.mjs                JSON 报告与 Markdown 渲染
├─ scripts/build-fixtures.mjs   自制最小工程 NetgateMini 生成器（4 个变体）
├─ scripts/show-report.mjs      报告/终端输出脱敏展示辅助（绝对路径替换为占位符，仅用于展示，不改写原报告）
├─ fixtures/
│  ├─ README.md                 夹具说明（各变体改动与预期）
│  └─ projects/<变体>/NetgateMini/   4 个文件：.eprj3 / .ecfg / .esch2 / .epcb2
├─ tests/run.mjs                零依赖验收脚本（T0、T1、T2、T3a、T3b、T4a、T4b、T4c）
├─ tests/out/                   本地验收产物（每用例 command/stdout/stderr/report/report.md/meta；已被 git 忽略，复跑生成，不入库）
├─ docs/                        BETA 降级说明、夹具构造说明、演示视频分镜、录屏命令速查清单、最终提交清单、stage1-verify（脱敏报告 + 探测脚本）
├─ ACCEPTANCE.md                验收矩阵与判定标准
├─ README.md
├─ LICENSE                      MIT（Copyright (c) 2026 3365292776）
├─ .gitattributes / .gitignore
└─ package.json                 无 dependencies（Node 零依赖）
```

## 5. 环境要求

- **Node.js ≥ 18**（实测 `v22.23.4`，Windows 11 x64）。
- **嘉立创EDA专业版桌面客户端及 `lceda-pro` CLI**，实测版本 `4.1.128.eafc08c8`，`HALF_OFFLINE` 模式下无需登录。
  `lceda-pro` 需在 `PATH` 中，或用 `--cli <path>` / 环境变量 `LCEDA_PRO_BIN` 指定。
- 无任何 npm 依赖，克隆后直接运行；不需要联网（编辑器打开工程除外）。

## 6. 快速开始

```bash
# 查看帮助与退出码约定
node bin/netgate.mjs --help

# 对自制最小工程做一次投板预检（默认 BETA=uuid，报告写到 reports/，该目录已被 git 忽略）
node bin/netgate.mjs check --project fixtures/projects/t1-mini/NetgateMini/NetgateMini.eprj3 --out-dir reports

# 跑完整验收（T0、T1、T2、T3a、T3b、T4a、T4b、T4c，约 75~100 秒）
node tests/run.mjs
```

`--project` 可以是 `.eprj3` 文件夹工程文件，也可以是它所在的目录。常用选项：

| 选项 | 说明 |
| --- | --- |
| `--out-dir <dir>` | 报告目录（默认 `reports`），写入 `report.json` 与 `report.md` |
| `--beta-mode uuid\|file\|off` | BETA 二次信号模式：默认 `uuid`；`file` 用于验证 File 入参降级（T4c）；`off` 不调用 |
| `--skip-activation` | 诊断开关：跳过文档激活，用于验证"无激活文档 → 网表为空 → ERROR 3"（T4b） |
| `--timeout-ms <n>` | `lceda-pro` 单次调用超时（默认 180000） |
| `--cli <path>` | 指定 `lceda-pro` 可执行文件 |
| `--keep-session` | 调试用：不关闭编辑会话 |
| `--progress` | 在 stderr 输出各阶段进度（project / open / probe / close / error）与耗时；不影响 stdout 判定摘要与报告内容 |

## 7. 报告内容

每次运行都会输出 `report.json`（机器读）与 `report.md`（人读），JSON 顶层字段：

```
schemaVersion, tool, generatedAt, status, exitCode, verdict, options,
project, environment, api, activation, stats, rules, findings, diffs,
singleEnded, bom, beta, errors
```

要点：

- **工程与指纹**：API 工程 UUID、工程名、`.eprj3` 的 `created_at/updated_at`、逐文件 SHA-256 / mtime / size、聚合 SHA-256，以及**运行前后指纹是否变化**（`unchangedAfterRun`，证明预检未改动工程）。
- **环境与 API**：平台 / Node 版本、CLI 版本、`bridgeVersion`、会话 ID、open / invoke 耗时、探测脚本版本与起止时间、`readyState` / `metadataAttempts`、网表 JSON 版本与来源（`getNetlist` 或导出文件回退）、激活步骤结果；`activation.steps` 每条步骤都带真实耗时（`metadata`、`openSchematicPage`、`netlist-*-primary`、`bom-*`、`openPcb`、`beta-*` 等）。
- **进度与耗时（体验）**：stdout 判定摘要后固定输出 `耗时：总 …（open … / probe … / 其他 …）`；`--progress` 可把阶段进度实时写到 stderr；`metadata` 轮询带 `attempts` 说明，便于定位慢在编辑器启动、打开 PCB 还是网表/BOM/BETA。
- **正向统计**：原理图与 PCB 各自的器件数、引脚数、有/无网络引脚数、网络数、单端网络数；已核对器件 / 网络 / 引脚数；差异数与分类计数；误报数（恒为 0，定义见报告）。
- **规则与发现**：每条规则的命中状态与明细，`findings` 给出 BLOCK/WARN/INFO 的可读说明与证据。
- **差异明细 `diffs`**：`kind: "net"` 的对象级差异（`object`、`onlyIn`、`net1`、`net2`、`onlyInSchematic`、`onlyInPcb`、`detail`，如"网络 N1 引脚成员不一致（仅原理图: C1.1）"）；器件缺失（`kind: "component"`）与引脚差异（`kind: "pin"`）也已实现，T 系列夹具未触发这两类。
- **单端网络**：两侧各自单端列表、并集、`inDiff`、`notInDiff`（带两侧引脚如 `C1.1`）。
- **BOM 补充**：两侧 BOM 是否可用、分隔符、物料行数、位号数、封装/注释一致性（不参与主判定）。
- **BETA 二次信号**：模式、调用时间、耗时、条数、`typeCounts`、`net1/net2` 非空计数、样例、异常、`degraded` 与降级原因、`verdictInfluence: "none"`。
- **错误 `errors`**：`{stage, code, message, detail}`；异常时 `stats` 为 `null`、`rules` 为空，方便 CI 区分"没查"与"查了通过"。

## 8. 真实运行结果（2026-12-21 本机实测，含并行耗时优化）

执行 `node tests/run.mjs`：**8/8 用例通过，61/61 条断言通过**（`tests/out/summary.json`：`total=8, failed=0`；最近一次全量运行 2026-12-21T04:30:25Z ~ 04:31:46Z，约 81 秒）。摘要：

| 用例 | 场景（夹具） | 预期 | 实际退出码 | 判定 | 断言 | 耗时 |
| --- | --- | --- | --- | --- | --- | --- |
| T0 | 基线 `t1-mini`（3 器件 / 2 网络 / 6 引脚，两侧一致） | 0 | 0 | PASS | 7/7 | 12.9s |
| T1 | 完全一致 `t1-mini`（完整字段与指纹校验） | 0 | 0 | PASS | 11/11 | 12.7s |
| T2 | `t2-netdiff`：PCB 焊盘 C1.1 由 `N1` 改到 `N2` | 2 | 2 | BLOCK | 8/8 | 11.7s |
| T3a | `t3a-single-warn`：单端网络两侧一致、不在差异中 | 1 | 1 | WARN | 9/9 | 12.2s |
| T3b | `t3b-single-block`：单端网络同时出现在网表差异中 | 2 | 2 | BLOCK | 9/9 | 11.4s |
| T4a | 无效工程路径 | 3 | 3 | ERROR | 5/5 | 0.1s |
| T4b | 无激活文档（`--skip-activation`）→ 网表为空 | 3 | 3 | ERROR | 6/6 | 8.3s |
| T4c | BETA File 入参抛 TypeError → 记录降级 | 0 | 0 | PASS | 6/6 | 11.7s |

关键实测数字（均出自 `tests/out/*/report.json` 与原始 stdout；`tests/out/` 是本地复跑产物，不入库）：

- **T0 / T1**：两侧各 3 器件 / 6 引脚 / 2 网络（N1：R1.1+R2.1+C1.1；N2：R1.2+R2.2+C1.2），无网络引脚 0、单端 0；差异 0；误报 0；已核对 3 器件 / 2 网络 / 6 引脚。T1 指纹：4 文件、53714 字节，聚合 SHA-256 `9b269708…`，运行前后未变（`unchangedAfterRun=true`）；`bridgeVersion = cliVersion = 4.1.128.eafc08c8`，探测脚本 `1.0.0`；BOM 两侧均可读、TAB 分隔、2 行物料 / 3 个位号、封装/注释一致。
- **耗时分解（T1，该次运行）**：总 12.6s = open 1.3s + probe 10.5s + 其他 0.8s；探测脚本步骤合计约 8.2s，其中 `metadata` 3.2s（轮询 12 次）、`openSchematicPage` 0.6s、`bom-schematic` 0.2s、`openPcb` 3.4s、`netlist-pcb-primary` 0.4s、`bom-pcb` <0.1s、`beta-uuid` 0.4s、`netlist-schematic-primary` <0.1s。优化前 `doctor` / `--help` / `invoke` / `session close` 串行启动子进程，其他开销约 2.2s；现在 `doctor`、`--help` 与 `invoke` 并行、关闭会话与结果解析并行，降到约 0.8s，全量验收约 81s（优化前同机约 83~92s）。
- **T1 BETA**：uuid 模式调用成功，返回 **2 条**（`N1`、`N2`，`net1` 非空 2 条、`net2` 非空 **0 条**）→ `degraded=true`、`verdictInfluence="none"`，命中 `R-BETA-DEGRADED`（INFO）；无 BLOCK/WARN 发现。
- **T2**：差异 2 项，均为网络差异——`N1` 原理图 `[C1.1, R1.1, R2.1]` / PCB `[R1.1, R2.1]`（仅原理图多出 `C1.1`）；`N2` 原理图 `[C1.2, R1.2, R2.2]` / PCB `[C1.1, C1.2, R1.2, R2.2]`（仅 PCB 多出 `C1.1`）；`R-NET-DIFF` 命中（BLOCK）；单端 0；`R-SINGLE-IN-DIFF` 未命中。BETA 照实记录 2 条（`net2` 全空），`degraded=false`（权威对比本身非 0，不判"疑似假差异"）。
- **T3a**：差异 0；两侧各 4 网络、各 2 个单端网络——`N3` 两侧均 `C1.1`、`N4` 两侧均 `C1.2`；`inDiff` 空、`notInDiff=[N3, N4]`；`R-SINGLE-ONLY` 命中 2（WARN）。BETA 返回 4 条、`net2` 全空 → `degraded=true`。
- **T3b**：差异 4 项——`N1` 仅 PCB 多出 `C1.1`；`N2` 仅 PCB 多出 `C1.2`；`N3` 仅原理图存在 `C1.1`；`N4` 仅原理图存在 `C1.2`。单端 2（均在差异中：`N3`、`N4`）；`R-NET-DIFF` 命中 + `R-SINGLE-IN-DIFF` 命中 2 → BLOCK；`R-SINGLE-ONLY` 未命中。BETA 返回 4 条，`degraded=false`。
- **T4a**：`stage=project-path code=PROJECT_PATH`，`stats=null`、`rules=[]`，未进入编辑器（约 0.1 秒）。
- **T4b**：`stage=netlist-schematic code=NETLIST_UNAVAILABLE message=原理图网表不可用：原理图网表为空（API 未返回字符串或长度为 0）`，带 `skipActivation` 提示；无统计、无规则，**未伪造 PASS**。
- **T4c**：BETA `mode=file`，调用抛 `TypeError: Cannot read properties of undefined (reading 'components')`，`degraded=true`、`R-BETA-DEGRADED`（INFO）；权威对比 0 差异，仍判 PASS（0）。

> 关于阶段 1 的旧数字：296 器件 / 729 引脚 / 71 网络 / 31 无网络引脚、BETA 71 条等，来自阶段 1 对本地第三方真实工程的脱敏实测记录，仅作为文字记录保留在 `docs/stage1-verify/阶段1验证报告.md` 与 `docs/BETA降级说明.md`；对应工程文件与原始输出**不随仓库分发**，仓库内可复现的验收以上表 NetgateMini 数字为准。

完整命令、逐项断言说明见 `ACCEPTANCE.md`；`tests/out/` 由复跑生成。

## 9. 夹具说明（自制最小工程，不随仓库分发第三方工程）

**本仓库不随仓库分发任何第三方工程。** `fixtures/projects/` 下的 4 套夹具都是同一个自制最小工程 **NetgateMini** 的变体，由 `scripts/build-fixtures.mjs` 从零确定性生成（详见 `fixtures/README.md` 与 `docs/夹具构造说明.md`）：

| 变体 | 相对基线的改动 | 预期结果 |
| --- | --- | --- |
| `t1-mini` | 无（基线）：3 器件 R1/R2/C1、6 引脚、2 网络 N1/N2，两侧一致 | PASS |
| `t2-netdiff` | 仅 PCB：C1.1 焊盘网络 `N1 → N2` | BLOCK（2 项网络差异） |
| `t3a-single-warn` | 两侧对称：C1.1、C1.2 分别改接独立单端网络 N3、N4 | WARN（2 个仅单端网络） |
| `t3b-single-block` | 仅原理图按 `t3a` 拆分，PCB 保持基线 | BLOCK（4 项差异，N3/N4 单端且在差异中） |

自制与合规要点：

- 器件库为自制通用符号 / 封装（`NG_RES` / `NG_CAP`、`NG_RES0603` / `NG_CAP0603`），描述标注 `netgate self-made fixture`，标签 `netgate-fixture`；工程内无图片、无外部链接、无供应商料号（BOM 的制造商 / 供应商 / 料号列均为空）。
- 每个变体固定 4 个文件：`NetgateMini.eprj3`、`sch/Schematic1/Schematic1.ecfg`、`sch/Schematic1/P1.esch2`、`pcb/PCB1.epcb2`；4 套共 12 个记录流文件（`.ecfg` / `.esch2` / `.epcb2`）均通过 `lceda-pro format validate`（`error=0`、`warning=0`，仅 info 级 `REF_UNVERIFIABLE`）；`.eprj3` 是文件夹工程清单，不在该校验器范围内，由 `lceda-pro` 真实打开并读出网表来验证。
- 网表数据全部来自 `lceda-pro` 对工程的**真实打开与真实读取**，没有硬编码或模拟返回值。
- 想在自己的真实工程上验证：可将**自己的**工程复制一份到本机任意目录（不要提交进本仓库），用 `--project <本地副本>` 指向它即可做预检；若要构造差异 / 单端场景，可在自己的副本上用编辑器 GUI 改线，或自行做最小文本编辑。`scripts/build-fixtures.mjs` 只生成 NetgateMini 自制工程，不会改动任何外部工程。
- 重建夹具：`node scripts/build-fixtures.mjs`（会更新生成时间戳；仅复跑验收时无需重建，重建后可用 `git checkout -- fixtures` 还原）。

## 10. 已知限制与 Out of scope

- 当前判定对象是**网表一致性**（器件 / 引脚 / 网络成员）与单端网络交叉；**不包含** DRC / 设计规则检查、信号完整性、电源完整性、封装尺寸/3D、板厂工艺能力校验、制板文件（Gerber/钻孔）完整性。
- **不做引脚坐标 / PCB 布局定位**，只到"位号.引脚 / 网络成员"级。
- BOM 只做补充统计与可选封装/注释提示，**不参与主判定**（BOM 格式差异不阻断放行）。
- BETA `netlistComparison` 仅作二次信号记录，**永不参与判定**；其 File 模式在当前版本不可用（已降级记录）。
- 单端网络按"非空 net 分组后引脚数 == 1"定义，是启发式提示（WARN），不区分有意悬空（如测试点、NC 脚）与误连；需要人工确认。
- 每次运行会启动一次 headless 会话并激活原理图 / PCB，实测单次约 11–13 秒（路径错误等前置失败约 0.1 秒；`--skip-activation` 约 7 秒；机器冷启动时可能明显更长）；非增量、非并发设计。慢时可加 `--progress` 定位耗时阶段（stdout 固定有耗时摘要行，`report.md` 第 2 节列出各步骤真实毫秒数）。
- 子进程并行只发生在互不依赖的元数据调用（`doctor`、`--help`）与探测之间，以及探测完成后的会话关闭与结果解析之间；网表 / BOM / BETA 仍按编辑器当前文档串行读取，不改变权威数据来源与判定逻辑。
- 首次冷启动偶发超时：清理后首次运行时曾出现 1 次 120 秒 `REQUEST_TIMEOUT`（stage=probe-invoke，退出码 3），随后同参数重跑与全量验收均稳定在 11–13 秒，根因未完全定位（疑为编辑器首次冷启动）；遇到时可重跑或调大 `--timeout-ms`。
- 只针对嘉立创EDA专业版 `.eprj3` 文件夹工程与 `lceda-pro 4.1.128` 实测；其他版本 / 标准版 `.eprj` 未验证。
- 异常降级：主链路 API 失败时**明确报错退出 3**，当前未实现"自动导出网表文件再解析"的自动回退（探测脚本已内置 `getNetlistFile` 回退读取，但导出文件解析的独立离线模式未做）。

## 11. 红线与真实性声明

- 所有测试结论均来自本机真实运行；复跑 `node tests/run.mjs` 会在本地 `tests/out/` 重新生成原始输出、报告与退出码（该目录被 git 忽略，不入库）。
- 仓库内夹具为脚本自制的 NetgateMini 最小工程，不是第三方工程的副本，也不含第三方图片 / 链接 / 料号；阶段 1 的第三方工程与其原始输出不在仓库内。
- 不宣传本工具具备"引脚坐标定位"能力；定位粒度见第 3 节。
- 交付话题：`#嘉立创EDA AI生态热身赛`。

## 12. 许可

本仓库自有代码与文档采用 MIT License，版权人 `3365292776`，全文见 `LICENSE`。
