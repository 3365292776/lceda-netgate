# lceda-netgate 验收矩阵（ACCEPTANCE）

- 验收时间：2026-12-18（本机 `win32/x64`，Node `v22.23.4`，`lceda-pro 4.1.128.eafc08c8`）
- 最近一次全量运行：2026-12-21T04:30:25Z ~ 04:31:46Z（约 81 秒；并行耗时优化后，8/8 与 61/61 不变）
- 验收方式：`node tests/run.mjs`，逐用例以真实子进程运行 `bin/netgate.mjs`，对**进程退出码 + report.json 字段**做断言，原始 stdout/stderr/报告落盘到 `tests/out/<ID>/`（本地生成，已被 `.gitignore` 忽略，不随仓库分发）
- 验收结果：**8 / 8 用例通过，61 / 61 条断言通过**（`tests/out/summary.json`：`total=8, failed=0`）
- 验收夹具：全部为自制最小工程 **NetgateMini**（`fixtures/projects/`，由 `scripts/build-fixtures.mjs` 生成；不随仓库分发第三方工程）
- 话题：#嘉立创EDA AI生态热身赛

## 1. 判定标准（验收基线）

| 退出码 | 判定 | 必须满足 |
| --- | --- | --- |
| 0 | PASS | 逐引脚权威对比 `diffCount === 0`，且单端网络数为 0（或不在差异中的单端网络为 0） |
| 1 | WARN | `diffCount === 0`，且存在"仅单端、不在差异中"的网络 |
| 2 | BLOCK | 存在任意逐引脚差异（`R-NET-DIFF`），或单端网络出现在差异中（`R-SINGLE-IN-DIFF`） |
| 3 | ERROR | 环境 / CLI / API / 工程数据异常；`stats === null`、`rules` 为空，**不得出现 PASS 相关证据** |

通用硬性要求（每个非 ERROR 用例都断言）：

- 退出码与判定严格对应（0/1/2/3），且 CLI 进程退出码与 `report.json` 的 `exitCode` 一致。
- `report.json` 必须生成且可解析；同时生成 `report.md`。
- 正向统计必须来自真实读取：两侧器件数、引脚数、网络数均 > 0 且与工程实际一致。
- 工程指纹：API UUID 非空 + 逐文件/聚合 SHA-256 + 运行前后未变（`unchangedAfterRun === true`）。
- BETA 二次信号 `verdictInfluence === "none"`，不参与判定。

## 2. 验收矩阵

| 用例 | 场景 | 实际命令 | 预期退出码 | 实际退出码 | 判定 | 断言 | 耗时 | 结论 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| T0 | 基线：`t1-mini` 自制最小工程副本（两侧一致） | `node bin/netgate.mjs check --project fixtures/projects/t1-mini/NetgateMini/NetgateMini.eprj3 --out-dir tests/out/T0` | 0 | 0 | PASS | 7/7 | 12.9s | 通过 |
| T1 | 完全一致：`t1-mini` 自制最小工程（完整字段与指纹校验） | `node bin/netgate.mjs check --project fixtures/projects/t1-mini/NetgateMini/NetgateMini.eprj3 --out-dir tests/out/T1` | 0 | 0 | PASS | 11/11 | 12.7s | 通过 |
| T2 | 真实网表差异：`t2-netdiff` 副本 PCB 焊盘 C1.1 由 `N1` 改到 `N2` | `node bin/netgate.mjs check --project fixtures/projects/t2-netdiff/NetgateMini/NetgateMini.eprj3 --out-dir tests/out/T2` | 2 | 2 | BLOCK | 8/8 | 11.7s | 通过 |
| T3a | 单端网络 × 差异交叉：`t3a-single-warn`，仅单端且两侧一致、不在差异中 | `node bin/netgate.mjs check --project fixtures/projects/t3a-single-warn/NetgateMini/NetgateMini.eprj3 --out-dir tests/out/T3a` | 1 | 1 | WARN | 9/9 | 12.2s | 通过 |
| T3b | 单端网络 × 差异交叉：`t3b-single-block`，单端网络同时出现在网表差异中 | `node bin/netgate.mjs check --project fixtures/projects/t3b-single-block/NetgateMini/NetgateMini.eprj3 --out-dir tests/out/T3b` | 2 | 2 | BLOCK | 9/9 | 11.4s | 通过 |
| T4a | 异常：无效工程路径 | `node bin/netgate.mjs check --project fixtures/projects/does-not-exist/Nope.eprj3 --out-dir tests/out/T4a` | 3 | 3 | ERROR | 5/5 | 0.1s | 通过 |
| T4b | 异常：无激活文档（诊断开关 `--skip-activation`） | `node bin/netgate.mjs check --project fixtures/projects/t1-mini/NetgateMini/NetgateMini.eprj3 --out-dir tests/out/T4b --skip-activation` | 3 | 3 | ERROR | 6/6 | 8.3s | 通过 |
| T4c | 降级：BETA `netlistComparison` File 入参抛 `TypeError` | `node bin/netgate.mjs check --project fixtures/projects/t1-mini/NetgateMini/NetgateMini.eprj3 --out-dir tests/out/T4c --beta-mode file` | 0 | 0 | PASS | 6/6 | 11.7s | 通过 |

合计：8 用例 / 61 条断言通过（7+11+8+9+9+5+6+6 = 61）。

## 3. 逐用例验收要点（均已在 `meta.json` 的 `checks` 断言通过）

基线拓扑（NetgateMini）：3 个器件（R1、R2、C1）、6 个引脚；原理图与 PCB 基线均为 2 个网络：`N1 = R1.1 + R2.1 + C1.1`、`N2 = R1.2 + R2.2 + C1.2`。

### T0 基线：`t1-mini`
- 两侧 3 器件 / 2 网络 / 6 引脚，单端 0；`diffCount === 0`；`R-NET-DIFF` 未命中；BETA 2 条且降级记录为 INFO（不影响 PASS）。

### T1 完全一致：`t1-mini`（完整校验）
- 两侧 3 器件 / 6 引脚 / 2 网络；`pinsWithoutNet = 0`；单端 0。
- `diffCount === 0`、误报 0；`compared = 3 器件 / 2 网络 / 6 引脚`；无 WARN/BLOCK 发现。
- 指纹：API UUID 非空（该次运行 `569b73f9…`，重新打开会重新生成），4 文件 / 53714 字节，聚合 SHA-256 `9b2697088c6c9bfe…`（该次运行），**运行前后未变**（`unchangedAfterRun = true`）。
- 版本与时间：`bridgeVersion = cliVersion = 4.1.128.eafc08c8`，探测脚本 `1.0.0`，探测起止时间已记录；网表 JSON 版本 `2.0.0 / 2.0.0`，来源 `getNetlist / getNetlist`。
- BOM：两侧均可用、TAB 分隔、2 行物料 / 3 个位号、封装/注释一致（`R-BOM-HINT` 未命中）。
- BETA：uuid 模式，返回 2 条（`net1` 非空 2、`net2` 非空 0）、`degraded = true`、原因"BETA 报 2 条差异但权威逐引脚对比为 0，且 net2 非空 0/2 条：判为与原始网表不一致的 BETA 结果（疑似假差异）"、`verdictInfluence = "none"`；`R-BETA-DEGRADED` 命中（INFO）；无 BLOCK/WARN 发现。
- 耗时与步骤（2026-12-21 优化后该次运行）：open 1349 ms / probe 10494 ms / 总 12599 ms；`report.md` 第 2 节「激活阶段」带真实毫秒：`metadata 3208 ms (attempts=12)`、`openSchematicPage 556 ms`、`netlist-schematic-primary 45 ms`、`bom-schematic 218 ms`、`openPcb 3360 ms`、`netlist-pcb-primary 423 ms`、`bom-pcb 46 ms`、`beta-uuid 361 ms`；`api.probe.readyState="ready"`、`metadataAttempts=12`。`doctor` / `--help` 与 `invoke` 并行不改变任何判定字段与数值。
- 退出码 0（PASS）。

### T2 真实网表差异（BLOCK 2）
- `diffCount === 2`（网络 2 / 引脚 0 / 器件 0），全部 `kind:"net"`：
  - `N1`：原理图 `[C1.1, R1.1, R2.1]`，PCB `[R1.1, R2.1]` → 仅原理图多出 `C1.1`。
  - `N2`：原理图 `[C1.2, R1.2, R2.2]`，PCB `[C1.1, C1.2, R1.2, R2.2]` → 仅 PCB 多出 `C1.1`。
- `R-NET-DIFF` 命中（BLOCK）；`R-SINGLE-IN-DIFF` 未命中；两侧单端均为 0。
- BETA 返回 2 条（`net1` 非空 2、`net2` 非空 0），`degraded = false`（权威对比本身非 0，照实记录）。

### T3a 仅单端、不在差异中（WARN 1）
- `diffCount === 0`；两侧各 4 网络（`N1`、`N2`、`N3`、`N4`）、各 2 个单端网络。
- `notInDiff = [N3, N4]`：`N3` 两侧均 `C1.1`，`N4` 两侧均 `C1.2`；`inDiff` 为空。
- `R-SINGLE-ONLY` 命中 2（WARN）；`R-SINGLE-IN-DIFF`、`R-NET-DIFF` 未命中。
- BETA 返回 4 条（`net1` 非空 4、`net2` 非空 0），`degraded = true`（疑似假差异，INFO）。

### T3b 单端网络同时出现在差异中（BLOCK 2）
- `diffCount === 4`：
  - `N1`：原理图 `[R1.1, R2.1]`，PCB `[C1.1, R1.1, R2.1]` → 仅 PCB 多出 `C1.1`。
  - `N2`：原理图 `[R1.2, R2.2]`，PCB `[C1.2, R1.2, R2.2]` → 仅 PCB 多出 `C1.2`。
  - `N3`：仅原理图存在 `[C1.1]`，PCB 为空。
  - `N4`：仅原理图存在 `[C1.2]`，PCB 为空。
- 单端 2（均为原理图侧 `N3=C1.1`、`N4=C1.2`），均在差异中（`inDiff = [N3, N4]`、`notInDiff = []`）。
- `R-SINGLE-IN-DIFF` 命中 2（`N3`、`N4`），`R-NET-DIFF` 同时命中；`R-SINGLE-ONLY` 未命中。
- BETA 返回 4 条（`net1` 非空 4、`net2` 非空 0），`degraded = false`。
- 与 T3a 对照：同样是单端网络，**不在差异中 → WARN，出现在差异中 → BLOCK**，交叉规则成立。

### T4a 无效工程路径（ERROR 3）
- `stage=project-path code=PROJECT_PATH`；`stats === null`，`rules` 为空；未进入编辑器，耗时约 0.1 秒。

### T4b 无激活文档（ERROR 3）
- `stage=netlist-schematic code=NETLIST_UNAVAILABLE`，message 为"原理图网表不可用：原理图网表为空（API 未返回字符串或长度为 0）"，`detail` 含 `activation.skipped=true`、探测错误（`getNetlist 返回空或非字符串（type=string）`、`getNetlistFile 返回 undefined`）与 `skipActivation` 提示。
- 无 `stats`、无 `rules`、无 `findings`，**未伪造 PASS**。
- 说明：`--skip-activation` 是为验收异常路径提供的诊断开关；正常调用总是先 `openDocument + waitForDocumentReady` 再取网表。

### T4c BETA 降级（PASS 0）
- `beta.mode="file"`、`called=true`、`ok=false`，错误为 `TypeError: Cannot read properties of undefined (reading 'components')`（堆栈指向 `pro-api/0.3.101.420b48f4/api.js`）。
- `degraded=true`，原因"BETA 调用抛错/失败，已降级记录，不影响权威判定"；`R-BETA-DEGRADED` 命中（INFO）；无 BLOCK/WARN 发现。
- 权威逐引脚对比 0 差异，判定仍为 PASS（退出码 0）——证明 BETA 异常不影响权威判定。

## 4. 证据文件索引（本地生成，不随仓库分发）

每个用例目录 `tests/out/<ID>/` 包含：

| 文件 | 内容 |
| --- | --- |
| `command.txt` | 实际执行的命令行 |
| `stdout.txt` / `stderr.txt` | 进程原始标准输出 / 标准错误（stderr 含 Electron 固定噪音 `Most NODE_OPTIONs are not supported`） |
| `report.json` / `report.md` | CLI 生成的完整报告（含本机工程绝对路径，因此不入库） |
| `meta.json` | 退出码、预期退出码、每条断言（`checks`）的名称 / 结果 / 详情 |

汇总：`tests/out/summary.json`（8 用例，`failed=0`）。`tests/out/` 已被 `.gitignore` 忽略；复跑 `node tests/run.mjs` 即可重新生成。

## 5. 复跑方法

```bash
cd lceda-netgate
node tests/run.mjs            # 全部用例（约 75~100 秒）
node tests/run.mjs T3a T3b    # 只跑指定用例
```

需要本机已安装嘉立创EDA专业版 4.1.128（`lceda-pro` 在 PATH 中）。夹具已随仓库提供（`fixtures/projects/` 下的自制最小工程 NetgateMini），无需重新构造；重建夹具：`node scripts/build-fixtures.mjs`（从零生成到 `fixtures/projects/`，只写这 4 个自制工程，不涉及任何第三方工程）。

## 6. 夹具与合规说明

- **不随仓库分发第三方工程。** 4 套夹具全部由 `scripts/build-fixtures.mjs` 生成的自制最小工程 NetgateMini 组成：自制符号 `NG_RES` / `NG_CAP`、自制封装 `NG_RES0603` / `NG_CAP0603`，BOM 的制造商 / 供应商 / 料号列均为空，无图片、无外链、无第三方版权内容。
- **可选：在自己的本地工程副本上构造。** 如需在自己的真实工程上验证，可复制自己的工程到本机本地目录（不要提交进本仓库），用 `--project <本地副本>` 直接预检；要构造差异 / 单端场景可在自己的副本上用 GUI 或最小文本编辑自行调整。脚本不会改动任何外部工程。
- 夹具构造细节见 `docs/夹具构造说明.md` 与 `fixtures/README.md`。

## 7. 限制与未覆盖项（如实声明）

- T2 / T3a / T3b 夹具是生成器对自制 NetgateMini 的**参数化变体**（PCB 焊盘归属、原理图导线与网络标签不同），不是通过编辑器 GUI 手工改线；网表变化由 `lceda-pro` 真实打开读取并返回，但构造路径与人工 GUI 操作不等价。
- 未覆盖：器件缺失（`kind:"component"`）与引脚级（`kind:"pin"`）差异的夹具用例（代码路径已实现，T 系列未触发）。
- 未覆盖：非 Windows 平台、其他 `lceda-pro` 版本、标准版 `.eprj` 工程。
- 未覆盖：断网 / CLI 崩溃 / 会话超时等环境级异常的真实故障注入（当前 T4 覆盖无效路径、无激活文档、BETA 入参异常三类）。
- 未实现：脱离编辑器的离线网表文件解析回退；PCB 坐标定位；DRC / Gerber / 工艺校验。
- BETA `netlistComparison` 的 sch↔pcb 全量假差异属上游 BETA 行为，本工具只做降级记录，不修复。
- 首次冷启动偶发超时：清理后首次运行时曾出现 1 次 120 秒 `REQUEST_TIMEOUT`（退出码 3），随后同参数重跑与本次全量验收均稳定在 11–13 秒；根因未完全定位，遇到时可重跑或调大 `--timeout-ms`。
