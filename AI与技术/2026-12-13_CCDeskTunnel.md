---
title: CCDeskTunnel
date: 2026-12-13
category: AI与技术
type: 网址
source: https://github.com/sun168567/cc-desk-tunnel
tags: [Claude Code, 集中部署, 远程执行, 加密隧道, 多端会话, 安全边界]
---

# CCDeskTunnel

## 一句话摘要
> 把 Claude Code 集中跑在自己的 Linux 服务器上，让每台电脑（含无公网 IP 的内网机器）主动连出成为执行端：项目与工具链留在本地，会话、记忆与账号集中在服务端并跨桌面、浏览器、手机和终端共用。

## 原文 / 原始资料

原网址：<https://github.com/sun168567/cc-desk-tunnel>

<details>
<summary>展开查看：仓库速览</summary>

| 项 | 值 |
|---|---|
| 仓库 | `sun168567/cc-desk-tunnel`（CC Desk Tunnel） |
| 描述 | 在一台服务器上集中运行 Claude Code，让它在多台电脑上执行开发与操作，无公网机器也能连入；会话跨桌面、手机和终端共用 |
| Star / Fork | 1,715 / 289 |
| 语言 / 许可 | TypeScript / Apache-2.0 |
| 创建 / 最近推送 | 2026-10-07 / 2026-12-13 |
| 客户端 | Windows / macOS / Linux；服务端 Linux + Docker |
| 端口 | 服务器只需放行一个 TCP 端口（默认 8787，nginx 下为 443） |

</details>

<details>
<summary>展开查看：README 摘录（逐字照录）</summary>

**它是什么**

> Claude Code（简称 CC）运行在你自己的 Linux 服务器上，会话、上下文、记忆和 Claude 账号都集中在那里。你的每台电脑，包括没有公网 IP 的内网机器，主动连出一条加密通道，就成为 Claude 的执行端：项目代码、工具链和文件留在各自的电脑上，Claude 经通道在那里读写文件、运行命令。

**与常见做法的差别**

> 个人用的 agent 通常装在代码所在的电脑上，远程和网页端是这台电脑的延伸；要么在云端沙箱里另外克隆一份代码来跑。CC Desk Tunnel 反过来：**agent 常驻在服务器上，你的电脑是它的手。**

**维护状态（自述）**

> **本项目主要由 AI 编写**，个人维护，没有经过专业安全审计。它让一台服务器能在你的电脑上执行命令，使用前请读完[安全须知](#安全须知)和[账号须知](docs/account.md)，自行评估风险。

> 本项目与 Anthropic 没有隶属或合作关系；“Claude”“Claude Code”是 Anthropic 的商标。

**安全边界**

> **服务器必须是你自己控制、可信的机器。** 连接期间，服务器能以你的用户身份在每台已连接的电脑上执行任意命令。服务器被攻陷，等于这些电脑都被攻陷；接入的电脑越多，影响面越大。

> **不是沙箱。** Claude 能访问你的用户在那台电脑上能访问的一切，不只是项目目录，也能连到你其他在线的电脑。

**账号与额度**

> 📍 **服务器所在地就是你的使用地点**：全部请求都从服务器发出。请选择位于 [Anthropic 支持的国家和地区](https://www.anthropic.com/supported-countries)、来源正常的服务器；放在不支持的地区或被滥用过的 IP 上，可能触发风控。

> ⏱️ **5 小时额度**：据社区实测（[#136](https://github.com/sun168567/cc-desk-tunnel/issues/136)），经 Agent SDK 运行时计入 5 小时额度的比例约为交互式 CLI 的两倍，每周额度不受影响；额度紧张时在 `ccdt` 里做长任务。

</details>
