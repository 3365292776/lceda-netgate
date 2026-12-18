# 夹具说明（fixtures）

本目录下的 4 套工程夹具全部是**自制最小工程 NetgateMini**，由仓库内的 `scripts/build-fixtures.mjs` 从零生成：

- **不随仓库分发任何第三方工程**（无第三方原理图 / PCB / 库 / 图片 / 数据手册 / 料号）。
- 器件库为自制通用符号与封装：`NG_RES` / `NG_CAP`（符号）、`NG_RES0603` / `NG_CAP0603`（封装）；BOM 的供应商、制造商、料号列均为空。
- 所有 ID 由 `sha256('lceda-netgate/mini-fixture/v1:' + 名称)` 前 16 位确定性生成；工程内没有外部链接与图片。

## 变体一览

每个变体目录为 `projects/<变体>/NetgateMini/`，固定 4 个文件：

```
NetgateMini.eprj3
sch/Schematic1/Schematic1.ecfg
sch/Schematic1/P1.esch2
pcb/PCB1.epcb2
```

| 变体 | 改动（相对基线 `t1-mini`） | 预期 | 实测退出码 |
| --- | --- | --- | --- |
| `t1-mini` | 无（基线）：3 器件 R1/R2/C1，6 引脚，2 网络 N1/N2，原理图与 PCB 完全一致 | PASS | 0 |
| `t2-netdiff` | 仅 PCB：C1.1 焊盘网络由 `N1` 改为 `N2` | BLOCK（2 项网络差异） | 2 |
| `t3a-single-warn` | 两侧对称：C1.1、C1.2 分别改接到独立网络 `N3`、`N4`（各 1 引脚，单端），N1/N2 保留 R1/R2 | WARN（2 个仅单端网络） | 1 |
| `t3b-single-block` | 仅原理图：同 `t3a` 的拆分；PCB 保持基线（C1.1/C1.2 仍在 N1/N2） | BLOCK（4 项差异，N3/N4 单端且在差异中） | 2 |

## 重建与自检

```bash
# 重新生成 4 套夹具（写入 fixtures/projects/）
node scripts/build-fixtures.mjs

# 格式自检（对工程内的记录流文件；.eprj3 是文件夹工程清单，不在 format validate 校验范围内，由 lceda-pro 真实打开验证）
lceda-pro format validate --file fixtures/projects/t1-mini/NetgateMini/sch/Schematic1/P1.esch2
lceda-pro format validate --file fixtures/projects/t1-mini/NetgateMini/pcb/PCB1.epcb2
lceda-pro format validate --file fixtures/projects/t1-mini/NetgateMini/sch/Schematic1/Schematic1.ecfg

# 真实打开并验收
node tests/run.mjs
```

说明：

- 生成器会写入生成时刻的真实时间戳，因此重新生成后文件内容（及聚合 SHA-256）会变化；验收不依赖固定哈希，只断言"运行前后未变"。若只是复跑验收，无需重建夹具；重建后可用 `git checkout -- fixtures` 还原，或作为一次真实改动提交。
- `tests/out/` 是复跑生成的本地验收产物，已被 `.gitignore` 忽略，不入库。
- 更详细的构造原理与各变体拓扑见 `docs/夹具构造说明.md`。
