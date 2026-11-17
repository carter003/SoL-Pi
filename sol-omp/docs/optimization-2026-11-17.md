# 2026-11-17 优化与验证报告

## 结果与范围

在 `main@1d243a4e9f2906ee7ee43bc03e8141efb2c9c1da` 的干净工作树上修改，未提交或推送。
仓库：`/home/carter003/project/sol-omp`。本次范围为源码/开发依赖与隔离验证，不是全局安装。
未更改用户模型、认证、Hook 信任或全局配置；未修改 NVIDIA 根运行源码或 OMP/Pi core。

OMP 18.16.0 → **18.22.0**；Vitest 4.1.11 → **4.1.12**。
Bun 1.4.4、原版 Pi 1.5.0 保持固定。NVIDIA main 仍为 `2195680`，没有待同步源码。
OMP 标签提交：`3e8cff3b7ce19a805c11a26a6dd1703066435851`。
Node v24.22.2，npm 11.19.1；Codex 版本只读预检为 0.169.0。

## 已实现

1. ObservationPack 缓存稳定内容的元数据/占位，最多 128 项、4 MiB 保守文本估算；缓存按内容及 session root 隔离，切换/关闭清理。首尾摘录改为有界行扫描，避免整份日志 split 和反复生成元数据。
2. 归档校验没有降级：缓存命中仍完整读取并校验 hash；同尺寸损坏保留原文，删除后从原会话重建，符号链接防护和逐字节恢复保留。
3. Reducer 限制会话数、候选数和保留正文；失败后释放正文，settle 时释放已不在上下文的日志。保留小型 attempted 标记，避免清理触发再次付费。会话切换/退出协作取消在途请求。
4. Codex 安装器仅合并 Hook，不再写全局 12000 token 预算或强制调用指令。此次没有在真实用户目录安装 Hook。
5. OMP 烟测从 manifest 读取固定版本，新增 Codex 适配器独立进程烟测并接入 CI；补充本地对照 benchmark，修正文档版本漂移与历史状态混用。

Reducer 每会话最多 2048 个候选身份、4 MiB 保留文本，最多 4 个会话。
达到上限后相应新辅助工作不再接纳，原文/ObservationPack 仍可用；不会淘汰去重标记后重新收费。
切换后再返回旧会话与进程重启相同，不恢复内存 receipt，历史原文和归档仍可读取。
这些是保留文本预算，不是进程 RSS 上限；在途请求取消依赖供应商协作。

## 实际验证

| 命令 | 结果 |
|---|---|
| `npm install --package-lock-only --ignore-scripts`，然后 `npm ci --ignore-scripts` | PASS；更新 Vitest 后从新锁安装 |
| `npm run check` | PASS：268 测试、类型检查、包检查 |
| `npm audit --audit-level=high` | PASS：0 vulnerabilities |
| `node scripts/check-pi-compat.mjs --strict` | PASS：Pi 1.5.0 |
| `npx --no-install vitest run tests/all-mechanisms.test.ts` | PASS：4 项（完整套件的子集） |
| `python3 -m unittest discover -s examples/sol-pi-skill/tests -v` | PASS：15 项 |
| `bun install --ignore-scripts`，然后 `bun install --frozen-lockfile --ignore-scripts` | PASS |
| `bun audit --audit-level=high` | PASS：0 vulnerabilities，72 packages |
| `bun run typecheck` | PASS |
| `bun test` | PASS：112 项，比原 103 项增加 9 项 |
| `bun run smoke` | PASS：真实 OMP 18.22.0 开/关加载、工具来源、搜索、28024 字节完整回读及正常退出 |
| `bun run smoke:codex-process` | PASS：真实适配器子进程、13983 字节合成输入、1014 字节 receipt、精确回读/隔离/状态/失败回退 |
| 本地投影 benchmark | PASS：优化前后投影逐字节一致，持续完整校验归档 |

新增测试覆盖克隆消息缓存、内容/状态变化、容量和 session 隔离、同尺寸损坏与删除恢复、
完整行/UTF-8 摘录契约、Reducer 饱和/失败释放/压缩后释放/去重/切换取消，以及安装器不改预算。
首次类型检查在新增测试上出现 TS2339（未缩窄 AgentMessage 即访问 content），已修正并通过后续检查；
第一次组合 patch 因同一目标重复删除/新增被工具拒绝，未应用，重新读取文件后以单一更新修正。
未将失败隐藏或记为 PASS。

## 本地性能结果

固定 6 条约 80000 字节合成观察，每个样本重复投影 20 次，5 个样本，交替测试顺序。
基线的 20 个适配器运行源码文件逐一核对为起点 HEAD；测量包含宿主风格的 structuredClone、磁盘读取和 hash 校验。

| 实现 | 每样本中位数 |
|---|---:|
| 起点基线 | 290.385 ms |
| 新算法、关闭缓存 | 206.324 ms |
| 新算法、开启缓存 | 185.023 ms |

相对基线的本地重复投影耗时下降 **36.28%**。
缓存命中 600 次，保留 6 项、约 1.63 MiB 的保守文本估算。
这是单机合成热路径结果，不是整次代理任务提速、任务质量、token 或费用节省结论；模型调用为 0。

复现：

```bash
cd sol-omp
bun run benchmark:observations --baseline /absolute/path/to/baseline/sol-omp
```

不传 baseline 时比较当前实现的关闭/开启缓存两组。基线目录可从起点提交另行导出。

## 尚未验证与保留限制

- Codex 当前宿主的 Hook 信任/触发、下一次模型请求替换及 Code Mode 行为：**NOT_RUN**。
  `smoke:codex-process` 只证明适配器进程合约；`codex --version` 不证明宿主兼容。
- 真实 EPR 模型、净费用和任务质量对照：**NOT_RUN**；未发送模型请求。
- 远端 CI：**NOT_RUN**；只修改了工作流并在本地运行对应命令。
- Action Fusion：**BLOCKED**，继续关闭；Online Context Compact 仍未移植。

完整结构化数据、耗时样本、源码及依赖锁校验值见 [JSON 证据](optimization-2026-11-17.json)。
本机详细日志：`/tmp/sol-omp-optimize-20261117-hgbg2fmi`（临时目录，可能随系统清理；持久摘要保存在上述 JSON）。
