# 来源与本地适配记录

## 当前范围（2026-12-04）

OMP 适配器现只保留主模型用量遥测与 `session_start` 加载通知；不注册工具、覆盖 edit/write、订阅 `tool_call`/`tool_result`/`context`，不发送辅助模型请求或改写上下文。配置仅支持 `version: 1` 和 `actionFusion: false`；旧用户 `sol-omp.json` 必须删除全部 `evidencePreservingReducer*` 和 `observationPack` 字段，而不是把开关设为 false。`actionFusion: true` 仍在注册前报错。加载信息为 `[sol-omp] loaded actionFusion=false config=<path>`。

`SOL_OMP_USAGE=` 改用 `sol-omp-usage/2`：顶层只有 `schema`、`session`、`scope`、`elapsedMs` 和 `main`，没有 `reducer`/`total` 桶；主模型缺失 usage、错误、取消、去重和安全日志语义保留。完整字段见 README。

- 删除 OMP 专用 `src/omp/evidence-preserving-reducer.ts`、`reducer-provider.ts`、`artifact-source.ts`、`runtime-root.ts`，以及 `src/upstream/sol-pi/evidence-preserving-reducer/` 下的 `archive.ts`、`candidate.ts`。
- 同目录 `config.ts` 仅保留 Codex 使用的通用常量与 helpers；移除 OMP 辅助模型配置加载、路由和提示词。`receipt.ts` 保留共享引用校验器，直接接收来源 SHA-256、正文和错误状态，不再依赖 OMP `ArchiveObject`；OMP 专用 receipt 生成/格式化入口移除。
- Codex 的本地确定性诊断归档与 receipts 保留，不调用辅助模型，对外行为不变；`observation-pack/observation.ts` 的共享 hash、行计数和字节分页用途也保留。
- 不修改根 `src/sol-pi`、原版 Pi、OMP core/node_modules 或认证；不删除已有归档、历史报告和结构化证据。没有永久辅助模型路由。

下文是按各节日期保留的来源、适配与验证历史，不是当前功能清单。已删除文件的映射仅说明历史来源；其中旧 EPR/ObservationPack 配置、生命周期、能力、测试数量及 PASS/失败/NOT_RUN 均保持当时语境，不能作为本次移除后的验证结果。


## 基线

- fork：`carter003/SoL-Pi`，读取到的 main：`d7ecfc089944f0d04b80122a0a9a6ca0d786f3d0`。
- 上游项目：NVIDIA `NVlabs/SoL-Pi`；当前基线为 `219568034fa54ed121ede80961655e33dfb9d0e3`（2026-10-19 同步）。相对 9 月基线，10 项来源映射中 5 项变化；逐项判断见下节，不自动追踪 main。
- OMP：当前固定 npm 包 `@oh-my-pi/pi-coding-agent@18.22.0`，release tag `v18.22.0` 指向 `3e8cff3b7ce19a805c11a26a6dd1703066435851`。历史记录中，7 个扩展审计文件的 Git blob 与安装包一致（见 `upstream.lock.json` 的 `omp.auditedFiles`）；112 项 Bun 测试、真实加载/关闭、归档检索/恢复烟测通过。此前 18.16.0（`650f3a108229ee11bf68ba3377f4e8c3391cd424`）的 103 项测试记录保留为历史证据。各项通过/阻塞范围以 `docs/validation-report.md` 和 `docs/optimization-2026-11-17.md` 为准，不泛称模型 E2E 兼容；这些都不是 2026-12-04 EPR 移除后的新验证。
- 用户任务原文：`docs/implementation-plan-mvp.md`，按上传文件原样保留。

初次交付历史：当时未克隆完整仓库，本地容器 GitHub DNS 解析失败，GitHub 连接和远端 Actions 可用；通过固定源文件新增 `sol-omp/`，未改变根 SoL-Pi。后续按明确的上游同步任务更新根扩展，当前根运行源码与所选 NVIDIA 提交逐文件一致。

## 2026-10-19 同步与适配

上游压缩计费、失败恢复、Pi 1.x/codemode、shell 设置和临时会话修复同步至根项目。94 个下载 blob 经 Git tree 校验，25 个根运行源码文件与上游相同。保留根测试范围和 npm JSON 报告兼容差异；另加 fork 导航和新 Skill 示例的测试环境隔离。示例仅同步源码，没有安装其 hooks 或运行其 setup。

| 变化的来源映射 | OMP 处理 |
|---|---|
| Observation 核心 | 同步错误文案变化；保留 FULL_SENDS=0、fsync、UTF-8 对齐，并加入检索提示。 |
| Observation Context hook | 新 Pi 使用克隆消息原地更新以保留缓存；OMP 的公开 emitContext 仍支持返回新消息数组，继续只改变投影副本，不直接照搬 Pi 的处理。 |
| runtime-paths | 临时会话支持进入根 Pi 扩展；OMP 本轮仍要求公开的持久 session 目录，无目录时保留原文，不扩大未经验证的会话支持范围。 |
| EPR candidate/index | Pi 的 structuredContent、融合标记和嵌套工具策略属于 Pi 接入。OMP 保留自身结构化 exitCode 优先、严格失败回退及 native eval 唯一原文关联，不移植 Pi 私有路径或融合逻辑。 |

新增独立适配文件 `src/omp/observation-search.ts`：只读、字面量 UTF-8 检索，64 KiB 扫描缓冲、每页至多 10 个有界摘录和精确字节位置，拒绝任意路径/符号链接。`obs_search` 与 `obs_recall` 一样在打包关闭后保留，结果不再打包。新增 `src/omp/usage.ts`：通过公开消息/settle 事件与 EPR 已有 response 遥测统计当前进程观测期的主模型、辅助调用、缓存、费用估算和耗时，不记正文或凭证，未知费用保持 null。

适配配置增加可选 `evidencePreservingReducerMinBytes`（默认 32768）及 `evidencePreservingReducerMinReductionRatio`（默认 0.5）。旧用户文件无需改写；不够大的日志避免辅助请求，receipt 比例不足则保留原文/本地打包，已经发生的辅助费用仍计入。两项仅约束大小，未宣称净经济收益。

OMP 固定宿主升级后旧锁仍保留有漏洞的可选依赖，审计失败。普通 `bun update` 没有刷新这些解析；随后在隔离目录从完全相同的精确 manifest 生成新锁，纳入项目并冻结安装，更新 transformers 4.3.1 / ONNX 1.30.0 / sharp 0.35.5 / adm-zip 0.6.1，最终审计 0 告警。没有强制 override 或手动改动宿主源码。Action Fusion 在最新公开接口下仍 BLOCKED。命令与中途失败见 [升级报告](docs/upstream-sync-2026-10-19.md)。
## 2026-11-03 同步与适配

- 根项目：Pi 开发依赖升级 `1.3.0` → `1.5.0`。适配 `scripts/check-pi-compat.mjs` 测试矩阵，更新文档与安装指引（`agents-install.md`、`README.md`、`docs/compatibility.md`、`THIRD_PARTY_NOTICES.md`）。在 `tests/helpers.ts` 中引入安全 `initTheme?.()` 初始化，解决 Pi 1.5.0 `write` 渲染器新增代码高亮导致测试中 Theme 未初始化的报错。根检查 268 项 Vitest 测试 PASS，Pi 兼容性严格检查 PASS，四机制集成测试 PASS，Skill 示例 15 项测试 PASS。
- OMP 适配器：升级 `@oh-my-pi/pi-coding-agent` 与 `@oh-my-pi/pi-ai` 至 `18.16.0`（tag `v18.16.0`，commit `650f3a108229ee11bf68ba3377f4e8c3391cd424`）。
- Bun 运行时：由于 OMP 18.16.0 引入了 `Bun.semver.order(Bun.version, "1.4.4") < 0` 强制门禁，升级 Bun `1.3.14` → `1.4.4`。CI 与 package.json 同步更新。
- 安全漏洞审计：OMP 传递依赖中的 `chromium-bidi` 依赖旧版本 `zod`（存在 GHSA-mrhx-c7xc-m3w5 内存耗尽高危风险），在 `sol-omp/package.json` 中配置 `"overrides": { "zod": "4.6.7" }`，重新生成 `bun.lock` 并冻结安装。最终 `bun audit --audit-level=high` 与 `npm audit --audit-level=high` 均为 0 高危漏洞。
- Action Fusion：最新 OMP 18.16.0 的 `ExtensionContext.invokeTool` 仍受限于同名委托，保持 **BLOCKED / actionFusion=false**。
- 验证：`bun run typecheck` PASS；`bun test` 103 PASS / 0 FAIL；`bun run smoke` PASS（OMP 18.16.0 / Bun 1.4.4 真实开/关加载、归档检索、28,024 字节精确逐字节回读与 EOF 正常退出）。


## 历史源码映射（已删除项不代表当前文件）

| 上游路径（相对 src/sol-pi） | 本地路径 | 处理 |
|---|---|---|
| `extensions/observation-pack/observation.ts` | `src/upstream/sol-pi/observation-pack/observation.ts` | 复制核心实现；原文件 8730 字节，Git blob SHA 经本地计算匹配 `42a08c6b3d5a4640a003c4693dad43873bb305f7` |
| `extensions/observation-pack/index.ts` | 无（`src/omp/observation-pack.ts` 已于 2026-12-04 删除） | 曾按真实 OMP API 改写注册、投影与恢复编排 |
| `runtime-paths.ts` | 曾派生至 `src/omp/runtime-root.ts`（2026-12-04 OMP EPR 移除时删除） | 当时同样使用宿主 session 目录与 id，名称空间由 sol-pi 改为 sol-omp |
| 仓库根 `LICENSE` | `LICENSE` | 原样保留 NVIDIA MIT 许可 |

各历史源文件 blob 和本地 SHA-256 的分阶段记录见 `upstream.lock.json`。已删除的 `runtime-paths.ts` 派生代码不曾宣称字节完全相同。`observation.ts` 仅保留给 Codex adapter 复用 hash、行计数和字节分页器；OMP 侧不再调用其占位与归档路径。下面"观察算法文件"和"OMP 编排层"两节是 ObservationPack 存续期间的历史记录。

## 观察算法文件的改动

1. 将原版 Pi 的类型导入替换为 OMP 公开 ContextEvent 类型，并从其 messages 推导 AgentMessage / ToolResultMessage / TextContent。均为 type-only；避免安装第二套 agent/AI runtime，也避免直接依赖宿主传递依赖的包布局。
2. 新写归档后调用 FileHandle.sync，再允许生成占位；保留原来的排他创建、O_NOFOLLOW、既有文件大小/hash 校验和私有权限。
3. 分页入口增加安全整数/非负 offset、有效页长校验，UTF-8 continuation byte 中间偏移自动向前对齐到字符开头（最多 3 字节），返回实际 offset，并按实际位置计算 next_offset，并对非空对象读取零字节的变化场景报错。
4. ID、hash、10 KiB 阈值、1024 字节完整行首尾摘录、receipt 识别和字节分页规则保持上游语义。OMP 本地适配将全文发送次数从 2 改为 0；多个 text block 仍用换行拼接。
5. OMP 编排层不再按工具名或命令密度排除大文本：除有硬分页上限的 `obs_recall` 和已验证 receipt 外，所有超过阈值的纯文本结果（包括错误、读取、搜索、编辑与 eval）都在首次 provider 请求前归档投影。这是针对上下文突增问题的本地适配。

## OMP 编排层的改动

- 使用 `api.typebox.Type` 与 `api.pi.getAgentDir()` 注入能力，不引入原版 Pi、通用 Runtime Contract 或私有工具执行器。
- 用户级严格配置；缺失默认关闭；没有项目级配置、配置热更新或安装时配置写入。
- `obs_recall` 明确标记 `approval: read`、`loadMode: essential`。关闭打包时保留该恢复工具，不注册 Context hook。
- 每次事件/调用解析当前 session；根路径异常也落入 fail-open，不让目录异常丢弃本次上下文。
- 投影使用新数组，仅为占位创建新消息；保留工具调用标识、错误状态和其他字段；不需要发送计数状态。
- 宿主截断标记存在时，通过公开 `getArtifactPath` / `getArtifactsDir` 恢复完整 artifact；完整源不可验证时 fail-open，不归档截断预览。
- 增加对宿主存储锚点以下已存在目录符号链接的拒绝。此检查不是对同用户恶意进程的原子安全沙箱，不承诺阻止全部文件系统竞态。
- 按 MVP 省略 ledger、TUI 节省量展示与性能收益估算，避免可选遥测失败影响核心链路。
- 不订阅或接管 Compact；不处理用户和 assistant 内容的压缩；不后台清理归档。

## 有意不复制的模块

Action Fusion 的受保护命令派发被 OMP 接口阻塞，未复制其 file-queue / then-run 形成不能运行的空实现。Online Context Compact 未移植。Evidence-Preserving Reducer 的历史来源和适配见下方 2026-09-12 节；OMP 实现已于 2026-12-04 删除。

`src/omp/action-fusion.ts` 只有明确报错的开关守卫。原因和固定源码链接见 `docs/action-fusion-blocker.md`。

## 测试分层

36 项测试在 Node v22.16.0 和 Bun v1.3.14 真正执行；完整 TypeScript 检查也在远端运行。fake-API 仅验证注册与回调编排，不能证明 OMP 加载或权限链。独立 `scripts/smoke.ts` 必须启动精确本地 OMP 包；测试扩展仅观测宿主、请求正常退出，不伪造宿主。冒烟通过宿主公开的显式模型选择绕过自动默认选择的凭证筛选，不发送提示词或注入假密钥；客户端在收到真实探针结果后关闭 RPC stdin，走宿主正常 EOF 清理。模型测试 fixture 不注册模拟模型/代理，不接触认证，也不自动宣告 MODEL_E2E=PASS。

## 后续同步

保留 fork 的上游 Git 历史。后续先取所选文件到候选目录，比较上述差异，更新来源与校验值，再执行固定版本类型检查、测试和真实 smoke。不要直接覆盖本地已适配源码，也不要在验证前提升支持版本或推送主分支。

## 上游同步（2026-09-26）

将来源基线从 `d7ecfc089944f0d04b80122a0a9a6ca0d786f3d0` 更新为 NVIDIA `1559b5cb12c72da4a485bc50fe326586b216fb19`。先下载固定提交至候选目录，再与旧基线和当前工作区三方比较。同步根项目的 reducer 路由 trim、Action Fusion Unicode 空格/Windows shell 路径修复及测试、兼容说明和论文链接。Pi 0.85.1 依赖更新已存在；保留本地根测试范围限制和 npm 包报告解析兼容处理。

所引用的 10 项来源文件（含许可证）Git blob 全部未变，因此无需重写 OMP/Codex 运行代码。OMP 配置解析已对 provider/model 调用 trim，新增空白归一化和纯空白拒绝回归。保留 UTF-8 recall 自动对齐、首次投影归档、EPR 生命周期和 artifact 恢复等本地适配；Action Fusion 继续禁用，宿主版本保持 OMP 18.2.5 / Bun 1.3.14。

复核并更新 `upstream.lock.json` 的当前来源；其中 `src/omp/evidence-preserving-reducer.ts` 的旧 localSha256 已过期，本轮仅修正为现有文件的实际值，未修改该运行文件。原始 fork 基线和历史验证记录保留。根项目检查 158 项、四机制专项 4 项、OMP 检查 93 项及真实加载/退出烟测通过；首次根检查的只读 npm 缓存失败和安全审计范围均见 [本轮报告](docs/upstream-sync-2026-09-26.md)。

## 历史 Evidence-Preserving Reducer 适配（2026-09-12，OMP 实现已删除）

继续使用同一个锁定 commit `d7ecfc089944f0d04b80122a0a9a6ca0d786f3d0`，未移动上游基线；各文件 Git blob 和当前本地 SHA256 写入 `upstream.lock.json`。根目录原版 SoL-Pi、OMP core/node_modules 均未改动，NVIDIA 版权和 MIT 许可保留。

| 上游 EPR 文件 | 当时本地文件 | 当时差异（当前保留范围见页首） |
|---|---|---|
| `config.ts` | `src/upstream/sol-pi/evidence-preserving-reducer/config.ts` | 字节不变，复用诊断/敏感正则、hash、阈值、schema、引用和输出上限；适配配置开启时强制显式路由，不暗用上游默认 |
| `archive.ts` | 同目录 `archive.ts` | 保留 hash 分片、排他创建及旧对象完整性检查；补齐逐层目录/文件 symlink 拒绝、O_NOFOLLOW、权限、fsync、原始字节和 UTF-8 校验；删除无意义 archiveRoot 包装 |
| `receipt.ts` | 同目录 `receipt.ts` | 引用、来源 hash、状态、数量/长度校验算法不变；替换 provider type-only import；去掉“lossless”误导措辞，显式声明引用/分类不保证完整性，恢复说明改用 OMP read |
| `candidate.ts` | 同目录 `candidate.ts` | 保留纯文本 native bash 基线；OMP 编排层再套用共享低密度策略，排除复合检查命令并扩展 Bun/typecheck/lint；不读取 Pi 临时日志，不猜 OMP 私有 artifact 路径，不实现 then_run；返回 command/body，不改写结果 |
| `provider.ts` | `src/omp/reducer-provider.ts` | 公开 ModelRegistry.find/getApiKey 与 pi-ai.completeSimple；真正父 signal + deadline；统计实际 completed attempts、usage/cost/duration，错误输出脱敏 |
| `index.ts` | `src/omp/evidence-preserving-reducer.ts` | 收集 tool_result；在公开 session_stop 下等待 reducer；缓存验证 receipt，仅修改随后 Context 投影；无结果改写、自动续跑、私有 session、后台 jobs |

### 与原上游及实施计划第 9 节的明确差异

1. **EPR 取消与通用投影分层。** OMP 18.1.18/18.1.19（审计面逐字节一致）`ExtensionContext`、`ToolResultEvent`、`ContextEvent` 没有公开 signal。EPR 仍使用 `session_stop.signal`，receipt 只影响后续 Context；ObservationPack 则在同步 provider 前的 Context 投影中完成本地归档，因此大结果首次请求即为占位，不等待 EPR。
2. **认证不绕路。** registry 没有 complete；公开 `getApiKey(model, sessionId, {signal})` 以请求内回调转交给 `completeSimple`。没有读取/复制认证文件或新存储密钥。未直接采用 `registry.resolver`：锁定版 `config/api-key-resolver.ts:53-55` 初次认证未传 signal；强制刷新分支才传递。没有复制其认证轮换策略，也没有适配层重试。模型对象保持宿主解析的 URL/headers，`systemPrompt` 适配为 OMP 的 string[]。
3. **依赖明确。** 将已经安装并锁定的 `@oh-my-pi/pi-ai@18.1.18` 声明为直接 peer/dev 依赖；仅补既有 `bun.lock` 的根声明，不升级依赖、不安装第二套 Pi。OMP loader 的 canonical bare pi-ai import shim 连接宿主运行时；真实选定路由的完成链路证明了正常调用可用，不泛化为任意自定义 API 覆盖都有效。
4. **错误状态不依赖事件顶层。** 补查 details.exitCode、isError/hasError、timedOut 和明确失败尾注；结构化错误/超时优先，数字 exitCode 存在时正文尾注不能覆盖它，只有缺少结构化退出码时才使用明确失败尾注。矛盾成功诊断保留原文。工具结果事件订阅返回 void，从不写回 content/details/isError。失败 receipt 仍为 failure，Context 消息其他协议字段原样保留。
5. **native eval 不是 Action Fusion。** 会话内依据事件关联唯一外层 eval，只替换同一已观察结果中的唯一精确原文（或 JSON 转义字符串）。父调用歧义、重复正文、截断或改格式都拒绝投影。不支持从任意 eval 输出猜回日志，也不生成 then_run。
6. **组合 fail-open。** EPR 先投影，ObservationPack 跳过已验证 receipt；EPR 没有 receipt 的大文本回退交给通用本地归档，不再用 `retained` 阻止投影。宿主 artifact 无法恢复时仍保留截断预览；每次投影复核归档，工具调用/内容变动不复用旧 receipt。
7. **去重范围。** 内存状态按 session-derived root、工具调用 ID、完整内容 hash。失败、取消也记录 attempted；重复 settle/context 不重新花费。无持久摘要数据库，重启不重新处理历史消息；归档和原会话保留。
8. **遥测边界。** `SOL_OMP_EPR` 记录 request/response/verified/fallback、hash、实际 completed-attempt usage/cost/duration。错误/取消响应的账单完整性为 false，不能把零使用字段当免费。没有复制上游 TUI、journal session entries 或节省量估算；receipt 的历史标记/schema 保留，与 ObservationPack 识别兼容。

单元测试、真实模型、故障注入与首次失败严格分层见验证报告。无效引用最终用“真实模型返回后、校验前”边界注入验证；临时注入入口/探针已移除，不向永久运行源码留下假模型或测试路由。三个 high 依赖告警仍未修复。

## 历史 EPR 生命周期补修（2026-09-12，经用户授权）

整个 settle 队列增加 min(25000ms, 配置超时) 的共享预算，给 OMP 18.1.18/18.1.19（审计面一致）默认 30 秒 handler 留 5 秒取消清理余量；预算覆盖归档与全部候选，父取消转发并等待辅助工作结束，预算耗尽/迟到 receipt 原文回退且不重试。与原版/初版每请求 90 秒不同；配置字段仍兼容且用户配置未改。真实 runner 的三候选探针在 25.032 秒返回、无活动辅助工作或宿主超时告警；模型未调用。非协作取消、卡死 I/O 不作硬截止保证。详细前后证据见 docs/epr-root-cause-analysis-2026-09-12.md 第12节。

### Artifact 恢复等待与取消补修

observe 仅同步收集，不执行 Artifact I/O；完整源恢复统一进入 session_stop 的 settle 预算。候选在任何恢复 await 前标记 attempted；共享 signal/deadline 在路径查询、目录枚举及读取前后检查，readFile 绑定 signal。取消/到期后不启动回退 I/O 或后续候选，不接受迟到源，也不重复恢复或花费。getArtifactPath 与目录枚举没有取消参数，已经开始的操作须等待结束，不通过 Promise.race 遗留后台工作。恢复后的秘密、大小、状态准入与不可用原文回退不变。

四项新回归及最终 68 项完整回归通过，tsc 与真实 OMP 加载/关闭烟测通过；未发送真实模型请求。此次真实宿主烟测仅覆盖加载/关闭，注册恢复路径另用无模型内存烟测验证。历史第15–16节的“双重恢复”说明由此更新；详细证据及非协作取消边界见根因分析第17节。

## UTF-8 recall 自动对齐（2026-09-20）

OMP 和共享分页器在模型猜测字节偏移时自动向前对齐，保留整个字符，避免反复报错。OMP 头部及 details 区分实际与请求位置；共享该分页器的 CLI 同步显示实际 offset 和 requested_offset。省略 offset 仍从 0 开始，分页硬上限不变。原版 Pi、OMP core 和 node_modules 均未修改。测试覆盖所有 2/3/4 字节字符内部位置、3800 偏移、多页完整恢复、页长、EOF 和空文件。

验证：`bun run typecheck` PASS；`bun test` 92 PASS / 0 FAIL；`bun run smoke` PASS（OMP 18.2.5 / Bun 1.3.14，ObservationPack 开/关真实加载与正常退出）。本次真实模型 E2E 为 NOT_RUN。

## 2026-11-17 升级与性能优化

来源基线仍为 NVIDIA `219568034fa54ed121ede80961655e33dfb9d0e3`，根目录 `src/sol-pi` 未改变。
OMP 固定到 `18.22.0`（`3e8cff3b7ce19a805c11a26a6dd1703066435851`），Pi 开发依赖保持 1.5.0，Vitest 修复到 4.1.12。

- `observation.ts`：用 indexOf 计行；receipt 标记保持整行匹配；首尾摘录只扫描预算内的完整行，保留原有 1024 字节和 UTF-8 语义。
- `observation-pack.ts`：最多 128 项/4 MiB 的元数据与占位缓存，按精确内容和当前 root 失效；每次投影仍执行全量归档 hash 校验。告警去重集合限制为 128 项。
- `evidence-preserving-reducer.ts`：最多 4 个会话，每会话 2048 个候选身份/4 MiB 文本；失败或上下文移除时释放正文，保留去重标记；上限饱和时安全回退。切换/退出释放状态并协作取消在途请求，保留磁盘证据。
- `user-install.ts`：只合并同步 Hook，不再改写全局输出预算和指令，避免重现已记录的上下文膨胀问题。本轮未运行用户级安装。
- 烟测版本从精确 manifest 读取；新增独立进程 Hook 合约烟测和无模型本地 benchmark。真实 Codex 宿主 E2E 与模型成本/质量对照保持 NOT_RUN。

当前文件 hash、锁文件 hash、运行命令和边界见 `upstream.lock.json` 的 `optimization20261117` 及
[优化报告](docs/optimization-2026-11-17.md)。上文历史结果不重写为当前结果。

## 2026-11-27 上游检查与 obs_recall 末页修复

检查结果：NVIDIA `main` 为 `097fad0105181dd93003eb4948a0d649a550bfe2`，相对基线 `2195680` 仅多一行 README（宣布 v2 开发中），`sol-omp` 复制的 5 个来源文件无变化，基线不变。OMP 最新为 19.2.1：在隔离副本中零代码改动通过 typecheck、112 项测试、两项烟测和审计，但 19.2.x 不再向扩展提供 `@earendil-works/pi-tui`，根 SoL-Pi 在其上加载失败（上游 issue #135，尚无修复 PR），因此 OMP 保持 18.22.0，不升级。原版 Pi 1.6.x 有 OCC 中止 turn 的已知问题（issue #134），Pi 开发依赖保持 1.5.0。

本次修复对应上游 issue #122 / 未合并 PR #123，本地适配层存在相同缺陷：

- `src/omp/observation-pack.ts`：`obs_recall` 末页（`eof=true`）的头部不再输出 `next_offset`，第二行改为 `final chunk; do not continue`；非末页显式输出 `eof=false`。只跟随 `next_offset` 的客户端此前会在同一空尾部无限重取（上游报告 35 秒内 24,018 次）。`details` 字段不变；现有单元测试通过 `details.eof` 终止，因此新增仅按头部文本终止的断言。
- 工具描述与 `offset` 参数说明补充 "until eof=true"。
- `src/omp/action-fusion.ts` 的拒绝文案由 18.16.0 更正为 18.22.0；本文件基线段落同步更正。19.2.1 的 `invokeTool` 仍为同名委托，Action Fusion 保持 BLOCKED。

验证与当前 hash 见 `upstream.lock.json` 的 `review20261127`。

## 2026-12-04 移除 OMP ObservationPack（同日 EPR 移除前的记录）

依据 238 个真实会话（1361 个占位）的统计：43% 的占位被召回，21% 之后模型重跑了原工具；扣除召回、重跑和 572 次额外召回请求后净 prompt token 仅减少约 8.4%，在 77–100% 的缓存命中率下约合 $5 / 14 天，期间无 compaction。详见 README 的"ObservationPack 移除"一节。

- 删除 `src/omp/observation-pack.ts`、`src/omp/observation-search.ts`、`scripts/benchmark-observations.ts`、`tests/observation-pack.test.ts`、`tests/observation-search.test.ts`、`tests/fixtures/model-observation.ts` 和 `benchmark:observations` 脚本。
- `runtimeRoot` 移到 `src/omp/runtime-root.ts`，语义不变。
- 原先由 ObservationPack 的 Context hook 一并投影的 EPR receipt，改由 `registerEvidencePreservingReducer` 自己注册 Context hook；`project()` 只返回消息数组，无 receipt 时返回原数组、hook 不改 Context。去掉只服务于两层投影协调的 `retained` 集合。
- `observationPack` 从配置中移除，旧配置含该键时报 unsupported key。加载信息改为 `evidencePreservingReducer=<bool>`。
- smoke 改为开/关 Reducer，探针断言扩展不注册任何工具，并检查加载信息；不再做归档检索与逐字节回读。
- 共享分页器的 UTF-8 对齐测试移到 `tests/codex-adapter.test.ts`，`runtimeRoot` 与 artifact 恢复测试移到 `tests/reducer.test.ts`。
- 已有 `observation-pack/` 归档不删除。

该阶段的验证与文件 hash 见 `upstream.lock.json` 的 `observationPackRemoval20261204`；不代表随后 OMP EPR 移除后的文件状态或验证。
