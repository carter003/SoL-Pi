# Codex adapter：本地观察归档与证据摘录

## 当前状态（2026-11-17）

该适配通过同步 `PostToolUse` 命令 Hook 处理 Codex 已交付的工具输出，不修改 Codex 源码、命令、认证或审批。
当前属于实验性适配：`decision: "block"` 的真实宿主输出替换证据来自 Codex 0.154.0；
独立 Hook 进程测试不证明当前 Codex 宿主合约。当前命令结果及宿主验证范围见
[本轮报告](optimization-2026-11-17.md)，历史 E2E 见 [验证记录](codex-validation-report.md)。

用户级集成曾因输出预算耦合而移除，见 [已确认问题](codex-context-budget-issue.md)。
本次修正安装器，让它只合并 Hook，**不修改 `config.toml` 或 `AGENTS.md`，不统一提高输出预算**。
本次未重新安装用户 Hook，也未修改信任记录。既有的手工预算配置不会被自动删除。

## 行为与证据边界

模型可见输出小于 4096 个 UTF-8 字节时原样处理。达到阈值后，只有明确的测试、构建、编译、
typecheck、lint、`docker logs`、`kubectl logs`、`journalctl` 等诊断命令进入归档与摘录。
源码、文档、配置、diff、搜索、普通读取和不确定命令均保留原路径。
包含高密度读取的组合命令也不压缩。

本地确定性 reducer 选取原文中的错误、警告、文件行号、堆栈和摘要，并验证逐字引用。
它不调用模型。引用真实不代表内容完整，摘录不能独立证明测试全部通过。

退出状态只接受 `tool_response.exitCode/exit_code` 或其 `details` 中的整数。
缺失结构化状态时输出 `status=unknown`、`exit_code=unknown`；正文中的退出码样例不作为状态。
独立进程烟测传入结构化退出码只验证适配器解析能力，不证明真实 Codex 当前会提供该字段。

`decision: "block"` 在历史实测中替换模型可见结果，但也将已经执行完成的工具标成拒绝/错误，
Code Mode 的嵌套 Promise 会拒绝。命令副作用不会撤销。本轮保留该历史兼容行为，未凭文档推测改成其他协议。

## 原文与预算

存储位置：

```text
~/.sol/observations/projects/<project-key>/obs_<24位十六进制>/
├── meta.json
├── raw.txt
└── reduced.txt
```

项目 key 来自规范化项目根目录，其他项目不能只凭 observation ID 跨项目读取。
`raw.txt` 保存 Hook 实际收到的输出，并不保证等于进程完整 stdout/stderr；
`captureComplete` 保持 `unknown`。适配器不能恢复宿主在 Hook 之前已经截掉的内容。

历史实测中，同时把 `tool_output_token_limit` 和每次 `max_output_tokens` 提高到 12000，
虽然让更多诊断进入 Hook，也让不被替换的源码/搜索结果进入更大的模型上下文。
因此现在保留原生预算，接受 Hook 输入可能已截断的限制，不再安装全局提高预算的指令。
完整采集需要执行源或 App Server 流事件接入，是另一项设计工作。

## 安装与信任

显式安装时，在 checkout 的 `sol-omp/` 下运行：

```bash
bun src/codex/cli.ts codex install-user
```

安装器幂等合并用户 `hooks.json`，保留其他 Hook，只追加同步 Bash PostToolUse。
它不创建或更改 `config.toml` 和 `AGENTS.md`，也不写入 Hook 信任。
启动新 Codex 会话后通过宿主 `/hooks` 审查和信任命令。路径或 Hook 定义变化后须重新审查。
移动/删除 checkout 前应更新或移除相应 Hook。

项目级手工配置可参考 [`codex-hooks.example.json`](../codex-hooks.example.json)。
不要启用异步 Hook；异步结果不能承担同步输出替换。

## 验证

```bash
bun run typecheck
bun test
bun run smoke:codex-process
```

进程烟测使用临时 HOME、临时项目和合成日志，不继承模型凭证、不安装用户 Hook。
它实际启动适配器 CLI，验证结构化退出状态、未知状态、精确归档回读、项目隔离、
小输出/源码放行以及失败回退；同时只读查询可用 Codex CLI 版本。
输出中的 `hostHookE2E=NOT_RUN`、`modelE2E=NOT_RUN` 不得改记为 PASS。
当前宿主端的 Hook 信任、事件载荷、下一次模型请求替换及 Code Mode 行为仍须单独验证。

## 恢复

```bash
bun /absolute/path/to/SoL-Pi/sol-omp/src/codex/cli.ts observation meta obs_...
bun /absolute/path/to/SoL-Pi/sol-omp/src/codex/cli.ts observation search obs_... --query FAIL --context-lines 3
bun /absolute/path/to/SoL-Pi/sol-omp/src/codex/cli.ts observation read obs_... --offset 0 --max-bytes 12000
```

已暴露 `sol` 命令时可省略 Bun 和脚本路径。恢复命令不会递归打包。
默认分页最多 12000 字节，只有显式 `--all` 才读取全部。

归档、摘录、解析、超时或校验失败时输出原样回退；错误诊断不回显输入正文或认证信息。
