# sol-omp — Evidence-Preserving Reducer + ObservationPack

在独立 `sol-omp/` 中将 NVIDIA SoL-Pi 的 Evidence-Preserving Reducer 与 ObservationPack 接入 OMP，不修改原版 SoL-Pi 或 OMP core。用户任务原文见 [实施计划](docs/implementation-plan-mvp.md)，实际结果见 [验证报告](docs/validation-report.md)。

同一仓库现提供一个不依赖 MCP 的 Codex CLI MVP adapter：源码、Markdown、配置、diff、搜索和普通文件读取始终沿用 Codex 原路径；只有明确的测试、构建、类型检查、lint 和运行日志命令在模型可见输出达到 4 KiB 时才同步归档，并返回经过精确引用校验的 EPR receipt。配置、边界和读取命令见 [Codex adapter 文档](docs/codex.md)。

**功能边界：** 已实现观察归档、首次请求前占位、关键词检索、分页恢复和严格用户级配置。当前固定 OMP 18.22.0 / Bun 1.4.4；本轮优化和命令结果见 [2026-11-17 报告](docs/optimization-2026-11-17.md)。以下历史验证记录保留为证据，不能代表本轮模型 E2E：Action Fusion 保持关闭；Online Context Compact 未移植。

## 固定环境

- SoL-Pi 源码：`219568034fa54ed121ede80961655e33dfb9d0e3`（2026-10-19 同步）。本轮差异、适配判断与验证见 [升级报告](docs/upstream-sync-2026-10-19.md)。
- OMP：本地固定 npm 包及本轮验证目标为 `18.22.0`；此前 18.1.18/18.1.19/18.2.5/18.12.2/18.16.0 的记录保留为历史证据。
- Bun：`1.4.4`。CI 使用 GitHub Actions `ubuntu-22.04` Linux runner。OMP 的运行时导出包含 `node_modules` 内 TypeScript 源码，因此使用 Bun，不提供 Node-only fallback。

`upstream.lock.json` 保留来源、适配文件校验值和分阶段验证记录，不是依赖解析锁。`bun.lock` 是已提交的依赖锁；使用下述 frozen 命令复现依赖。当前安装和实测数据见 [验证报告](docs/validation-report.md)。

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


`smoke` 从本目录已安装包的 `package.json#bin.omp` 获取真实 CLI，严格检查 OMP/Bun 版本；不使用 PATH 中另一个 OMP。它启动隔离 RPC 会话，检查扩展来源、工具注册、配置路径和 session 接口，再由客户端关闭 stdin，让 OMP 正常清理退出。分别测试关闭/开启打包和 manifest 目录/显式 TS 入口。没有探针、非零退出或超时均失败。

测试只在临时 HOME、agent 和项目中写配置，不继承模型密钥。通过 `--model openai/gpt-5` 选择宿主内置目录条目以避免无凭证的自动默认选择；**不发送提示词、不注入假密钥、不调用模型**。测试里的 `--no-extensions` 仅隔离测试环境，正常使用时不要据此关闭已有权限/拦截扩展。

## 使用和配置

正常使用继续由 OMP 管理模型和认证。本轮只更新 checkout 依赖，不改全局 OMP 或用户配置。已有持久链接的宿主也须先确认版本为 18.22.0；需建立新链接时，按所选范围使用宿主命令，例如 user 范围：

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
[sol-omp] loaded observationPack=false actionFusion=false config=<实际路径>/sol-omp.json
```

用户在该位置手动创建：

```json
{
  "version": 1,
  "observationPack": true,
  "actionFusion": false
}
```

路径来自公开 `api.pi.getAgentDir()`，尊重当前 profile/宿主目录设置，不硬编码 home、不读取项目级配置。插件不会自动创建或改写用户配置。配置缺失时功能开关默认 false；已有文件必须有 `version: 1`，未知字段、非布尔值、无效 JSON 均报错。Reducer 开启还必须显式提供非空 provider/model；可选超时只能为 1–90000 的整数毫秒。改配置后重启 OMP，本次不做热更新。

同时关闭 ObservationPack 与 Reducer 后不注册 Context hook，但仍保留只读 `obs_recall` 以恢复已有引用。不覆盖 edit/write。`actionFusion: true` 会在注册任何工具和事件前明确报错；改回 false 后才能加载本阶段插件。

## 观察规则和存储

超过 **10 KiB** 的非空纯文本工具结果都会参与，包括源码、Markdown、配置、diff、搜索、读取、编辑、eval、Bash 和错误结果。工具级例外是受 16 KiB/400 行硬限制的 `obs_recall` 和 `obs_search`，避免把恢复页再次归档。小结果、混合图像以及已验证的 Reducer receipt 跳过。

Context hook 在 provider 请求组装前先成功归档，再从**第一次 provider 请求**开始使用稳定占位；不再把前两次大结果发送给主模型。只改模型 Context 副本，不覆盖原会话消息。保存或校验失败保留原文。

若 OMP 已把大输出截成带 `artifact://<id>` 的预览，插件先通过公开 session artifact API 读取并验证完整 artifact，再归档完整内容并生成占位。artifact 缺失、仍含截断标记或读取失败时保留宿主预览并告警，不会把不完整预览伪装成可恢复原文。多个 text block 仍按上游规则用换行拼接。

```text
<ctx.sessionManager.getSessionDir()>/sol-omp/<session-id>/
  observation-pack/objects/obs_<24位十六进制>.txt
```

每次调用解析当前 session，不缓存首个 session 路径；恢复工具只接受当前 session 的 observation id，不接受任意路径。默认保留归档，关闭/卸载不删除。新文件为 `0600`、对象目录 `0700`；日志可能含代码或敏感内容，勿公开归档。符号链接检查不是对恶意同用户进程的原子安全沙箱。

使用占位中真实 id 调用 `obs_recall`，从 `offset: 0` 开始，跟随返回的 `next_offset`，直到 `eof: true`。偏移为 UTF-8 字节，不是字符。每页含头部最多 16 KiB/400 行；非法 id、负数、非整数或超出文件大小的偏移会拒绝。落在 UTF-8 字符中间时自动向前对齐（最多 3 字节），当次调用直接返回完整字符；头部 `offset` 为实际起点，发生对齐时另附 `requested_offset`。后续继续使用 `next_offset`，避免重复读取。

只需定位错误、文件名或标记时，优先调用 `obs_search({"id":"obs_…","query":"ERROR"})`，避免从头回读。检索为区分大小写的字面量匹配，query 为 1–256 个 UTF-8 字节，不解释正则；每页最多 10 个命中，返回原文 byte `offset`、附近的 `excerpt_offset` 和 JSON 转义摘录。继续传 `next_offset` 搜索，或用 `obs_recall` 在 `excerpt_offset` 处读取精确上下文。检索按当前 session 隔离，关闭打包后仍可读取既有归档，不会重新打包检索结果。

## 真实模型验证与对照

本次已执行下面的功能链路，详见 [实测报告](docs/validation-report.md) 与 [结构化数据](docs/omp-comparison-2026-09-12.json)。复现时在已有真实模型配置的 OMP profile 中开启打包，追加测试工具，保持正常权限设置：

```bash
omp --extension "$SOL_OMP_ROOT/tests/fixtures/model-observation.ts"
```

提示模型：

```text
先调用 sol_omp_test_observation，再依次调用三次 sol_omp_test_tick。
必须分成独立回合，不要并行。旧观察变成 obs_ 引用后，使用 obs_recall，
从 offset=0 逐页跟随 next_offset，直到读取到中间标记。
报告标记、真实 observation id 和该页偏移；不要仅凭初始记忆回答。
不要编辑文件，不要执行 shell 命令。
```

必须保留实际 `SOL_OMP_MODEL_CONTEXT` 中大于阈值的观察、早期全文/后期占位、真实 recall 调用及分页结果，以及会话原文未覆盖的证据。模型答对标记不等于验证通过。随后退出并恢复同一 session，验证同 id 能读取；关闭打包后重启，验证不再产生新占位而旧引用仍能恢复。测试 fixture 只提供证据，不自动宣告 MODEL_E2E=PASS。

对照只切换 ObservationPack，保留 `obs_recall` 工具及原有权限/插件；这不是卸载扩展的纯原生 OMP 大规模基准。同样 8 次模型响应中，观察重放累计字节减少 68.5%，宿主报告累计 token 减少 25.6%。但追加强制完整回读后，该轮累计 token 增加 4.0%、宿主标价估算增加 37.0%；不是实付账单或普遍省钱承诺。适合旧观察较少再被完整读取的场景，按需分页，勿为了“验证使用”在每次正常任务中完整回读。

## EPR 门槛和统一用量统计（2026-10-19）

辅助模型的默认准入门槛从 4 KiB 提高到 **32 KiB**。有效 receipt 还须比原始日志至少缩小 **50%**；未达到时继续使用原文或本地 ObservationPack。两个字段均为可选，已有配置无需改写：

```json
{
  "version": 1,
  "evidencePreservingReducerMinBytes": 32768,
  "evidencePreservingReducerMinReductionRatio": 0.5
}
```

`MinBytes` 接受 4096–2400000 的整数；`MinReductionRatio` 接受 `[0, 1)` 的有限数值。若要保留旧准入条件，可显式设置 4096 和 0；只有在原有 EPR 开关和 provider/model 已配置时才会调用模型。字节门槛在辅助请求前执行；压缩比例在已付出调用后检查，拒绝的 receipt 费用仍计入统计。这些是大小门槛，不证明经济收益；本轮未重跑真实模型费用基准。

每次主会话 settle 后，OMP 文件日志中的 `SOL_OMP_USAGE=` JSON 汇总 `main`、`reducer` 和 `total`：请求数、已观测 attempts、input/output/cacheRead/cacheWrite/totalTokens、目录标价费用估算和累计响应耗时。`elapsedMs` 是本进程观测期的墙钟时间；累计耗时不等于它。辅助调用中被拒绝的 receipt 仍计入总数。缺失、错误或取消响应使 `usageComplete=false`、`costEstimateUsd=null`，`knownCostEstimateUsd` 仅表示已观测部分，不能把未知消耗当免费。没有对应开始事件时 `durationComplete=false`。

统计只覆盖当前扩展进程收到的前台事件和本扩展辅助调用；重启不重建历史账目，不包含宿主未报告的重试或其他插件/子代理调用。主模型与 reducer 的价格来自宿主 usage，数值不是实付账单。即使关闭 EPR，仍记录前台用量供同口径对照；日志不包含提示词、输出正文、命令或凭证。

## Evidence-Preserving Reducer：配置、外发与运行边界

历史用户配置在 2026-09-12 切换为 **`opencode-go/deepseek-v4.1-flash`**；本轮没有读取或改写当前用户配置。当天 DeepSeek 在与历史 GLM 完全相同的 288,054 字节大日志上生成 1,781 字节有效 receipt，六条 `CRITICAL_STATE` 全部保留，单样本 E2E **PASS**。但同源对比中 DeepSeek Reducer 为 8,995.8 ms / 82,816 tokens / $0.01301955 / `uncertain=true`，GLM 为 4,592.7 ms / 69,242 tokens / $0.0052481 / `uncertain=false`；这一个样本中 GLM 在速度、token、费用和 receipt 确定性上更优，两者关键状态均为 6/6。Muse 的失败、修复与成功证据也继续保留；单次样本不证明稳定性或普遍收益。当前实现不传 reducer reasoning，实际档位由服务端默认决定。历史路由配置示例：

```json
{
  "version": 1,
  "observationPack": true,
  "actionFusion": false,
  "evidencePreservingReducer": true,
  "evidencePreservingReducerProvider": "opencode-go",
  "evidencePreservingReducerModel": "deepseek-v4.1-flash"
}
```

关闭时只将 `evidencePreservingReducer` 改为 `false` 并重启；保留模型字段无妨。不要调整原生 Code Mode、主模型或 `actionFusion` 来代替这个开关。配置超时默认 90000 ms，可用 `evidencePreservingReducerTimeoutMs` 调小。生命周期补修后，整个 settle 队列另受 `min(25000 ms, 配置超时)` 的共享预算约束，为 OMP 18.1.19 的 30 秒 handler 预算预留取消清理时间；预算耗尽保留原文、不接受迟到 receipt、不重试。该余量不保证不响应取消的供应商或卡死 I/O 能按时退出。启用开关不是“合成数据沙箱”：将来符合条件的业务诊断日志也会发送到该路由；若仍仅允许合成数据，进入业务工作前先关闭该开关。

**外发和费用：** 辅助请求包含日志全文、命令 hash、来源 hash、大小、行数及失败状态，不带完整会话或明文命令。日志本身可能含代码或凭证；沿用上游的疑似敏感内容过滤只是保守启发式，不保证检出全部秘密。凭证只由 OMP 公开认证 API 在请求中解析，不复制认证文件、不持久化密钥、不用私有会话接口。2026-09-12 目录标价：当前 DeepSeek 输入 $0.15、输出 $0.60、cache read $0.003；Muse 输入 $0.10、输出 $0.20、cache read $0.002；历史 GLM 输入 $0.075、输出 $0.25、cache read $0.015，均为每百万 token。目录标价、订阅额度与实际账单不是同一口径。辅助调用不自动进入前台 `get_session_stats`；须另查 OMP 轮转日志中的 `SOL_OMP_EPR` response，读取 attempts、usage、cost 和 durationMs。成功遥测使用 OMP 公开文件日志器，不写 stderr 或交互输入区；`usageComplete=false` 的错误/取消请求不能按零成本结算。

**时序：** OMP 18.1.19 的 `tool_result` / `context` 没有公开取消 signal，因此 EPR 只收集候选；在公开 `session_stop.signal` 下依次等待辅助请求，不创建后台任务或自动续跑。EPR receipt 从后续 Context 开始使用，但启用 ObservationPack 时，超过 10 KiB 的结果从第一次 provider 请求起已由本地可恢复占位保护。宿主不向子代理发出 settle hook，子代理不承诺 reducer 调用；这不影响通用 Context 投影。

**候选：** 沿用锁定上游的诊断命令正则，大小门槛默认 32768 字节（可配置，最低 4096），最多 600000 字符、最多 2048 输出 token、12 条逐字引用、每条最多 600 字符。只处理实际观察到的纯文本 native bash 结果；支持 native eval 内 bash，但必须能唯一关联外层调用，并在外层完整观察里找到原文的唯一精确文本或 JSON 转义形式。并发父调用歧义、被 eval 截断/重新格式化的结果均保留，不把 native eval 当成 `then_run`。

**失败与组合：** 不返回任何 `tool_result` 改写。除事件布尔值外，还检查实际 `exitCode`、details 错误/超时状态和明确的宿主失败尾注；结构化错误/超时标记优先，存在数字 `details.exitCode` 时该值对进程退出状态具有权威性，正文中的 `Command exited with code N` 只在没有结构化退出码时作为保守回退，避免日志示例覆盖真实 exit 0。矛盾的成功诊断不交给辅助模型。已确认失败日志可以形成 `status=failure` receipt，原消息错误字段保持不变。模型失败、超时、取消、可疑内容、归档/引用/状态校验失败时，EPR 不生成 receipt；启用 ObservationPack 时，通用本地归档继续处理这些超过 10 KiB 的纯文本回退。已验证 receipt 保持原样。

**存储与恢复：**

```text
<ctx.sessionManager.getSessionDir()>/sol-omp/<session-id>/
  evidence-preserving-reducer/objects/<hash前2位>/<完整SHA256>.txt
```

归档是 OMP 实际交给扩展的完整观察文本；不是工具截断前的全部 stdout。此适配不读取 Pi 临时文件或猜测 OMP artifact 私有路径。文件 `0600`，目录 `0700`；新文件 fsync 后才使用，已有对象逐字节/hash 校验，Context 使用前也复核归档。原会话不改写；关闭、重启或卸载不删除归档。按 receipt 的 `source_artifact` 用原生 `read` 加明确行范围读取；已验证退出后恢复同一 session 能完整读回。引用真实不代表摘要完整，证据分类也不是语义证明；诊断、修复和最终通过判定仍由主模型负责。

**历史 GLM 对照收益：** 在 ObservationPack 已开启的三对短任务中，前台 token −5.55%，但加上 3 次 reducer 后总 token **+2.59%**、标价估算 **+29.29%**、累计耗时 **+8.91%**。累计观察重放字节 −44.68%。这组样本没有总体省钱或提速收益；不能外推到当前 Muse 路由。完整调用/故障/费用见 [验证报告](docs/validation-report.md) 和 [历史结构化证据](docs/epr-comparison-2026-09-12.json)。

复现：在没有业务文件的临时 npm 项目中生成合成诊断输出，执行 `npm test`，随后发送两个不调用工具的证据复核问题；两组仅切换 reducer。数据文件保留完整测试脚本及三个相同提示词。Code Mode 应 `display(result.text)`；直接打印巨大的结果对象可能先被宿主截断，适配会拒绝用完整日志的 receipt 替换无法精确对应的投影。

## OMP 原生 eval 顺序融合（独立替代方案）

用户在确认扩展接口阻塞后选择此方案。**它不是 sol-omp Action Fusion，没有 `then_run`，`sol-omp.json` 中 `actionFusion` 仍须为 false。**

2026-09-12 在当前用户默认 profile 的 OMP 18.1.18 上通过宿主 CLI 配置：

```bash
omp config set providers.openai-codex.codeMode on
omp config set bash.autoBackground.enabled false
```

`eval.autoBackground.enabled` 原本为 false，保持不变。关闭 bash 自动后台化是为了让有限时的验证在该 eval 内返回最终结果；`async:false` 本身不足以禁止宿主自动后台化。长命令会等待结束或超时，显式后台任务仍可使用。原有 `tools.approvalMode=yolo`、`tools.approval={}`、模型和认证均未改动。新会话可直接使用；已有会话建议重启。

Code Mode 的宿主提示会鼓励把已知操作合入一个单元，但不会强制每次编辑自动融合。日常任务可明确要求：

> 在一个 JS eval 内顺序 await 原生 tool.read → tool.edit → tool.bash。使用 read 返回的真实快照生成编辑。检查每一步返回的 hasError；错误、拒绝或取消后停止依赖步骤，不重试编辑、不回滚已成功的编辑。不要用 Promise.all 并行编辑与验证，不要用原始 fs/Bun.$ 替代原生工具。

桥接工具既可能抛异常，也可能返回 `{hasError:true}`；单纯 `try/catch` 不够。如果显式选择后台验证，拿到 `details.async.state="running"` 只表示已启动，不能报告验证通过。此方案不提供 sol-omp 文件队列或执行命令前的外部改动检查。

真实模型测试通过：单元内原生 edit/write 和验证、编辑失败停止 bash、命令退出 7 保留编辑、独立 bash 审批通过/拒绝、deny 策略、扩展拦截、批准前取消、运行中取消和超时。原生 `tool.*` 逐次经过当前会话的权限/拦截；这不是对原始 JS I/O 的权限保证。

最终同步配置下三对受控样本：模型可见工具调用每任务 **2 → 1**，模型响应 **3 → 2**，累计 token **−33.5%**，实际 read/edit/bash 调用仍 **3 → 3**。缓存状态不同，三对合计宿主标价估算反而 **+12.7%**；不承诺普遍省钱。详见 [本轮报告](docs/validation-report.md) 和 [原生融合数据](docs/native-fusion-comparison-2026-09-12.json)。

恢复本轮修改前的两项 OMP 设置：

```bash
omp config set providers.openai-codex.codeMode off
omp config set bash.autoBackground.enabled true
```

## 已知限制

[Action Fusion 阻塞](docs/action-fusion-blocker.md)：同名 `ctx.invokeTool()` 不能从 edit 调用 bash，直接 `api.exec()` 不经过 bash 审批和 tool_call 拦截；适配包当前没有 then_run、队列或融合执行实现。上面的原生 eval 方案由 OMP 自己执行，不解除该扩展接口阻塞，也不能计为 sol-omp Action Fusion 验收通过。

不接管 Compact，不自动中断/续跑/清理，不做大规模性能基准、上游自动同步、Marketplace 或 npm 发布。本次仅完成单一合成文本的开关对照及实际 OMP 生命周期验证；分支导航、Compact 组合、跨机器迁移和 Windows 原生环境未验证。源码映射和适配理由见 [UPSTREAM.md](UPSTREAM.md)。

## 2026-11-17 长会话优化

ObservationPack 缓存稳定文本的元数据和占位，最多 128 项、保守估计 4 MiB 文本。
缓存按实际内容校对，根目录变化或 session 切换时释放；不会缓存文件完整性结论。
每次投影仍逐字节/hash 检查现有归档，损坏时保留原文，删除时由原会话重建。
首尾摘录只扫描预算内的完整行，不再为整个日志分配行数组。

Reducer 每个会话最多保留 4 MiB 文本和 2048 个候选身份，最多同时跟踪 4 个会话。
失败后释放正文；settle 时释放已离开上下文的正文，但保留 attempted 标记防止重复付费。
达到上限时不再接纳相应的新辅助工作，原文/ObservationPack 回退继续有效。
session 切换/关闭清空内存并取消在途请求，不删除归档；返回旧会话与重启一样，不复用旧 receipt。
取消仍依赖宿主/供应商协作，以上是保留文本的预算，不是整个进程 RSS 上限。

`bun run benchmark:observations --baseline /path/to/baseline/sol-omp` 可对照本地投影热路径。
它使用合成文本，验证投影字节一致，不调用模型、不估算净费用或任务质量。
Codex 安装器现只合并 Hook，保持原生输出预算和全局指令不变；本轮未在用户配置中安装 Hook。
