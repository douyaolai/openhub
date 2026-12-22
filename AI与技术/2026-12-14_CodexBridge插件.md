---
title: CodexBridge插件
date: 2026-12-14
category: AI与技术
type: 网址
source: https://github.com/wwwwwhj/antigravity-codex-brige
series: Codex 委派与桥接
tags: [Antigravity, Codex CLI, MCP 插件, 任务委派, 自动验收]
---

# CodexBridge插件

## 一句话摘要
> 把 Antigravity 接到本机官方 Codex CLI 的 MCP App 插件：Antigravity 拆任务与验收、Codex 负责实现与修 bug，Bridge 管队列与日志，支持长任务委派与自动返工闭环。

## 原文 / 原始资料

原网址：<https://github.com/wwwwwhj/antigravity-codex-brige>

<details>
<summary>展开查看：仓库速览</summary>

| 项 | 值 |
|---|---|
| 仓库 | `wwwwwhj/antigravity-codex-brige`（Antigravity Codex Bridge） |
| 描述 | 未填写 |
| Star / Fork | 22 / 1 |
| 语言 / 许可 | TypeScript / **未声明** |
| 创建 / 最近推送 | 2026-12-05 / 2026-12-10 |
| 版本 | v0.9.0 |
| 前置条件 | Node.js 22+ · 已登录的官方 Codex CLI 或 Codex Desktop · Antigravity 客户端 |

</details>

<details>
<summary>展开查看：README 摘录（逐字照录）</summary>

**它是什么**

> v0.9.0 是一款将 Antigravity 接入本地官方 Codex CLI 的 MCP App 插件，支持长任务委派、验收与自动返工。

**凭证边界（作者声明）**

> **本地官方 CLI，零凭证接触**：直接调用本机已登录的官方 Codex，不读取、不中转 `~/.codex/auth.json` 或任何凭证，无反代、无号池，遵循官方沙箱与限流护栏。

**分工**

> - **Antigravity** 拆解任务、审查结果并把关验收。

> - **Codex CLI** 负责代码实现与缺陷修复。

> - **Bridge 面板** 管理预设和队列，查看任务日志与 `git diff`。

**核心特性**

> - **并发调度** 提供 FIFO 队列、工作区写锁和可选独立 Git 工作树。

> - **会话与工作树复用** 返工可续跑原会话；同一 Antigravity 对话可按上下文 1 对 1 复用 Codex 会话，开启独立工作树时写任务也可复用同一工作树。

> - **桌面唤醒** Sidecar 在执行和验收结束后通知原 Antigravity 会话。

**已知故障点**

> - **本地诊断** 在「设置 → 本地 Codex CLI」点击「一键诊断」，或在仓库运行 `npm run doctor`。

**升级命令**

> git pull && npm install && npm run install-plugin

</details>
