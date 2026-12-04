# sol-omp — OMP 用量遥测与 Codex 本地诊断 receipts

独立 `sol-omp/` 的 OMP 扩展现在只记录主模型用量，不修改原版 SoL-Pi 或 OMP core。OMP 的 LLM Evidence-Preserving Reducer 已于 2026-12-04 移除，不再发送辅助模型请求或改写上下文。原始任务见 [实施计划](docs/implementation-plan-mvp.md)，移除前的验证证据见 [历史验证报告](docs/validation-report.md)。

同一仓库保留不依赖 MCP 的 Codex CLI adapter：源码、Markdown、配置、diff、搜索和普通文件读取始终沿用 Codex 原路径；只有明确的测试、构建、类型检查、lint 和运行日志命令在模型可见输出达到 4 KiB 时才同步归档，并返回经过精确引用校验的本地 EPR receipt。该路径是确定性处理，不调用辅助模型，行为不因 OMP EPR 移除而改变。配置、边界和读取命令见 [Codex adapter 文档](docs/codex.md)。

**功能边界：** OMP 仅保留主模型用量遥测和严格用户级配置。ObservationPack（首次请求前占位、`obs_recall`/`obs_search`）也已于 2026-12-04 移除，原因见下文。当前固定 OMP 18.22.0 / Bun 1.4.4；[2026-11-17 报告](docs/optimization-2026-11-17.md)及其他历史验证记录保留原始结果，不代表移除后的验证。Action Fusion 保持关闭；Online Context Compact 未移植。

## 固定环境

- SoL-Pi 源码：`219568034fa54ed121ede80961655e33dfb9d0e3`（2026-10-19 同步）。该次同步的差异、适配判断与验证见 [升级报告](docs/upstream-sync-2026-10-19.md)。
- OMP：本地固定 npm 包及本轮验证目标为 `18.22.0`；此前 18.1.18/18.1.19/18.2.5/18.12.2/18.16.0 的记录保留为历史证据。
- Bun：`1.4.4`。OMP 的运行时导出包含 `node_modules` 内 TypeScript 源码，因此使用 Bun，不提供 Node-only fallback。仓库不配置 CI，验证命令见下节"安装与检查"。

`upstream.lock.json` 保留来源、适配文件校验值和分阶段验证记录，不是依赖解析锁。`bun.lock` 是已提交的依赖锁；使用下述 frozen 命令复现依赖。移除前的安装和实测记录见 [历史验证报告](docs/validation-report.md)。

## 安装与检查

```bash
cd SoL-Pi/sol-omp
bun --version             # 固定 Bun 1.4.4
bun install --frozen-lockfile --ignore-scripts  # 需要已有 bun.lock
bun audit --audit-level=high
bun run typecheck
bun test
bun run smoke
bun run smoke:codex-process  # 适配器独立进程合约；不是 Codex 宿主 E2E
```

2026-10-19 冻结锁安装后的 `bun audit --audit-level=high` **PASS：0 vulnerabilities**。仅升级 OMP 时旧锁仍保留有告警的 `adm-zip`/`sharp`；本轮用固定 manifest 重新解析传递依赖后复核通过。中途失败和具体版本见 [升级报告](docs/upstream-sync-2026-10-19.md)。类型检查/运行测试通过不代替安全审计通过。


`smoke` 从本目录已安装包的 `package.json#bin.omp` 获取真实 CLI，严格检查 OMP/Bun 版本；不使用 PATH 中另一个 OMP。它启动隔离 RPC 会话，检查加载信息、扩展未注册工具或覆盖 edit/write、配置路径和 session 接口，再由客户端关闭 stdin，让 OMP 正常清理退出。加载入口覆盖 manifest 目录和显式 TS 入口；不再提供开启 OMP Reducer 的模式。没有探针、非零退出或超时均失败。

测试只在临时 HOME、agent 和项目中写配置，不继承模型密钥。通过 `--model openai/gpt-5` 选择宿主内置目录条目以避免无凭证的自动默认选择；**不发送提示词、不注入假密钥、不调用模型**。测试里的 `--no-extensions` 仅隔离测试环境，正常使用时不要据此关闭已有权限/拦截扩展。

## 使用和配置

正常使用继续由 OMP 管理模型和认证；该扩展不配置辅助模型路由。已有持久链接的宿主也须先确认版本为 18.22.0；需建立新链接时，按所选范围使用宿主命令，例如 user 范围：

```bash
omp plugin link /absolute/path/to/SoL-Pi/sol-omp --scope user
omp plugin list --json
```

链接后新启动的 `omp` 自动加载，原有会话须重启；不要再重复传扩展入口。保留源码目录，移动目录会使链接失效。只做临时加载、不建立持久链接时：

```bash
SOL_OMP_ROOT=/absolute/path/to/SoL-Pi/sol-omp
bun "$SOL_OMP_ROOT/node_modules/.bin/omp" \
  --extension "$SOL_OMP_ROOT/src/index.ts"
```

使用非默认 profile 时保留相应 `--profile` 参数。`session_start` 在交互模式通过公开 `ctx.ui.notify` 显示加载信息和实际配置路径，不直接写 stderr，以免打断输入区域；无 UI 的 RPC/print 模式仍将加载信息写入 stderr。加载信息示例：

```text
[sol-omp] loaded actionFusion=false config=<实际路径>/sol-omp.json
```

用户在该位置手动创建：

```json
{
  "version": 1,
  "actionFusion": false
}
```

路径来自公开 `api.pi.getAgentDir()`，尊重当前 profile/宿主目录设置，不硬编码 home、不读取项目级配置。插件不会自动创建或改写用户配置。配置缺失时使用 `version: 1`、`actionFusion: false`；已有文件必须有 `version: 1`，未知字段、非布尔开关值、无效 JSON 均报错。仅支持上例两个字段，改配置后重启 OMP，不做热更新。

旧 `sol-omp.json` 必须删除所有 `evidencePreservingReducer*` 字段（包括开关、provider/model、超时和大小门槛）以及 `observationPack`，不能仅将旧开关改成 false；这些键均会触发 unsupported key，没有兼容 shim。无需更改主模型、认证或宿主原生 Code Mode。

OMP 入口只注册主模型用量遥测和 `session_start` 加载通知；不注册 `tool_call`、`tool_result` 或 `context` hook，不注册工具、不覆盖 edit/write，不发送辅助模型请求、不替换工具结果或上下文。`actionFusion: true` 仍会在注册任何事件前明确报错；改回 false 后才能加载。

## ObservationPack 移除（2026-12-04）

ObservationPack 把超过 10 KiB 的工具结果在第一次 provider 请求前换成占位，需要时由模型调用 `obs_recall`/`obs_search` 取回。按 2026-11-19 至 12-03 的 238 个真实会话统计（1361 个占位，obs id 与磁盘归档全部对上）：

- 43% 的占位之后被召回，38% 的打包字节回到上下文；21% 的占位之后模型直接重跑了原工具，弱模型会反复重读同一文件。
- 毛减少约 22% 的 prompt token，扣除召回、重跑、占位和 572 次只做召回的额外请求后净减少约 8.4%；各 provider 缓存命中率 77–100%，折合输入侧费用约 $5 / 14 天。
- 上下文峰值中位数只降 5.7k token；期间没有发生 compaction。

收益不足以抵消额外轮次、错误信息和重跑循环，因此删除 Context 投影、两个恢复工具、`observationPack` 配置及相关测试、benchmark 和模型验证 fixture。Codex adapter 自有的观察存储不受影响。已有归档 `<session-dir>/sol-omp/<session-id>/observation-pack/` 保留在磁盘、不自动删除；占位只存在于发往 provider 的副本中，会话历史仍是原文，恢复旧会话不需要这些归档。

## 主模型用量统计

每次主会话 settle 后，OMP 文件日志中的 `SOL_OMP_USAGE=` JSON 使用 `schema: "sol-omp-usage/2"`，仅统计主模型：

- 顶层字段：`schema`、`session`、`scope: "observed-in-this-extension-process"`、`elapsedMs`、`main`。
- `main` 字段：`requests`、`attempts`、`input`、`output`、`cacheRead`、`cacheWrite`、`totalTokens`、`knownCostEstimateUsd`、`usageComplete`、`durationMs`、`durationComplete`、`costEstimateUsd`。
- 不再输出 `reducer` 或 `total` 桶；`main.totalTokens` 仍是主模型 token 总数。

`elapsedMs` 是本进程观测期的墙钟时间，不等于累计响应耗时。缺失、错误或取消响应使 `usageComplete=false`、`costEstimateUsd=null`；`knownCostEstimateUsd` 仅表示已观测部分，不能把未知消耗当免费。没有对应开始事件时 `durationComplete=false`。

统计只覆盖当前扩展进程收到的主模型事件；重启不重建历史账目，不包含宿主未报告的重试或其他插件/子代理调用。价格来自宿主 usage，是目录标价估算而非实付账单。日志不包含提示词、输出正文、命令或凭证；遥测记录失败不应影响会话。

## OMP LLM EPR 移除（2026-12-04）

OMP 的候选收集、归档恢复、辅助 provider 调用、receipt 缓存和 Context 投影均已删除，不再有 EPR 准入大小、压缩比例或生命周期设置。删除与保留的共享源码边界见 [UPSTREAM.md](UPSTREAM.md)；Codex 本地确定性 receipts、原版 Pi 和 OMP core 不受影响。

已有 `<session-dir>/sol-omp/<session-id>/evidence-preserving-reducer/` 和 `observation-pack/` 归档保留，不自动删除。旧会话历史仍为原文，旧报告、结构化证据和历史模型结果也原样保留；其中的 EPR 路由、开关、费用桶和恢复流程只描述移除前的实现，不是当前使用说明。

历史对照包括 2026-09-12 的 [验证报告](docs/validation-report.md) 和 [EPR 结构化证据](docs/epr-comparison-2026-09-12.json)，以及 [2026-11-17 优化报告](docs/optimization-2026-11-17.md)。保留这些 PASS、失败和 NOT_RUN 记录，不将其改写为本次移除后的验证。

## OMP 原生 eval 顺序融合（独立替代方案）

用户在确认扩展接口阻塞后选择此方案。**它不是 sol-omp Action Fusion，没有 `then_run`，`sol-omp.json` 中 `actionFusion` 仍须为 false。**

2026-09-12 曾在当时用户默认 profile 的 OMP 18.1.18 上通过宿主 CLI 配置（历史记录，不代表当前用户设置）：

```bash
omp config set providers.openai-codex.codeMode on
omp config set bash.autoBackground.enabled false
```

当时 `eval.autoBackground.enabled` 原本为 false，保持不变。关闭 bash 自动后台化是为了让有限时的验证在该 eval 内返回最终结果；`async:false` 本身不足以禁止宿主自动后台化。长命令会等待结束或超时，显式后台任务仍可使用。当时原有 `tools.approvalMode=yolo`、`tools.approval={}`、模型和认证均未改动。

Code Mode 的宿主提示会鼓励把已知操作合入一个单元，但不会强制每次编辑自动融合。日常任务可明确要求：

> 在一个 JS eval 内顺序 await 原生 tool.read → tool.edit → tool.bash。使用 read 返回的真实快照生成编辑。检查每一步返回的 hasError；错误、拒绝或取消后停止依赖步骤，不重试编辑、不回滚已成功的编辑。不要用 Promise.all 并行编辑与验证，不要用原始 fs/Bun.$ 替代原生工具。

桥接工具既可能抛异常，也可能返回 `{hasError:true}`；单纯 `try/catch` 不够。如果显式选择后台验证，拿到 `details.async.state="running"` 只表示已启动，不能报告验证通过。此方案不提供 sol-omp 文件队列或执行命令前的外部改动检查。

2026-09-12 的真实模型测试通过：单元内原生 edit/write 和验证、编辑失败停止 bash、命令退出 7 保留编辑、独立 bash 审批通过/拒绝、deny 策略、扩展拦截、批准前取消、运行中取消和超时。原生 `tool.*` 逐次经过当前会话的权限/拦截；这不是对原始 JS I/O 的权限保证，也不是本次移除后的新验证。

2026-09-12 同步配置下三对受控样本：模型可见工具调用每任务 **2 → 1**，模型响应 **3 → 2**，累计 token **−33.5%**，实际 read/edit/bash 调用仍 **3 → 3**。缓存状态不同，三对合计宿主标价估算反而 **+12.7%**；不承诺普遍省钱。详见 [历史报告](docs/validation-report.md) 和 [原生融合数据](docs/native-fusion-comparison-2026-09-12.json)。

若需恢复上述 2026-09-12 两项设置修改前的值，先确认它们仍适用于当前宿主配置：

```bash
omp config set providers.openai-codex.codeMode off
omp config set bash.autoBackground.enabled true
```

## 已知限制

[Action Fusion 阻塞](docs/action-fusion-blocker.md)：同名 `ctx.invokeTool()` 不能从 edit 调用 bash，直接 `api.exec()` 不经过 bash 审批和 tool_call 拦截；适配包当前没有 then_run、队列或融合执行实现。上面的原生 eval 方案由 OMP 自己执行，不解除该扩展接口阻塞，也不能计为 sol-omp Action Fusion 验收通过。

不接管 Compact，不自动中断/续跑/清理，不做上游自动同步、Marketplace 或 npm 发布。历史合成文本、模型与 OMP 生命周期验证的日期和范围以原报告为准，不能据此声称当前删除后的路径已经重新验证。源码映射和适配理由见 [UPSTREAM.md](UPSTREAM.md)。

## 历史优化（2026-11-17）

当时对 OMP Reducer 的内存预算、候选去重、session 清理和取消处理所做的优化已随该模块删除，不再构成当前运行能力；原始结果保留在 [优化报告](docs/optimization-2026-11-17.md)。

该次还将 Codex 安装器改为只合并 Hook，保持原生输出预算和全局指令不变；2026-11-17 未在用户配置中安装 Hook。
