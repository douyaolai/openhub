---
title: everyoneCoding
date: 2026-12-18
category: AI与技术
type: 网址
source: https://github.com/2595001965/everyoneCoding
series: Pi 智能体生态
tags: [Pi, 桌面工作台, Electron, RPC, 前端可视化, 源码图谱]
---

# everyoneCoding

## 一句话摘要
> 基于开源项目 Pi 二次开发的桌面编程工作台：通过 RPC 接官方 Pi CLI、不改源码，最大特色是能点选前端页面元素或后端源码节点，让 Pi 只改选中的那部分代码。

## 原文 / 原始资料

原网址：<https://github.com/2595001965/everyoneCoding>

<details>
<summary>展开查看：仓库速览</summary>

| 项 | 值 |
|---|---|
| 仓库 | `2595001965/everyoneCoding`（everyonecoding） |
| 描述 | 捕捉HTML元素，逐元素用ai修改代码 |
| Star / Fork | 4 / 0 |
| 语言 / 许可 | TypeScript / MIT |
| 创建 / 最近推送 | 2026-09-17 / 2026-12-05 |
| 架构 | 渲染进程 ──IPC──> Electron 主进程 ──JSONL──> `pi --mode rpc` |
| 平台 | Windows（便携 EXE / ZIP；源码可跨平台 `npx electron .`） |
| 内置运行时 | 官方 Node.js 24 + Pi CLI 1.7.0 + 源码图谱 |

</details>

<details>
<summary>展开查看：README 摘录（逐字照录）</summary>

**它是什么**

> everyonecoding 是基于开源项目 [Pi](https://github.com/earendil-works/pi) 二次开发的桌面编程工作台。它通过 RPC 连接 Pi 官方 CLI，无需修改 Pi 源码。everyonecoding 采用 [MIT 许可证](https://opensource.org/license/mit) 开源。

**核心特色：选中元素让 Pi 改代码**

> - **改前端**：在「前端可视化」中右键点选页面元素，把元素引用加入对话草稿。例如，选中一个按钮，告诉 Pi：“把这个按钮的文字改为‘保存草稿’。”

> - **改后端**：在「源码图谱」中右键点选对应的后端代码节点，把源码位置加入对话草稿。例如，选中校验函数，告诉 Pi：“输入为空时，返回明确的错误提示。”

> 选中元素只会添加引用，不会立即改动代码。确认目标、补充要求并发送后，Pi 才会按当前工具权限处理。

**为什么用 RPC 而不是 SDK**

> - **进程隔离** —— pi 崩了界面不崩，点「重启 pi」即可恢复
> - **零侵入** —— 不改 pi 源码，官方升级后界面照常可用
> - **协议完整** —— 提示、转向、排队、中止、分叉、压缩、模型切换全覆盖

**三档权限**

> - **计划**：只给 Pi 提供 `read`、`grep`、`find` 和 `ls`，禁用「可用命令」里的「运行终端命令」。
> - **帮我批准**：只读工具直接运行，写入、编辑和命令执行需逐次批准。批准只对当前调用有效；关闭、拒绝或超时均不执行。
> - **完全允许**：二次确认后取消工作台加的工具审批，恢复 Pi 原有配置。前两档不加载其他扩展和 MCP，以避免绕过审批。

**已知限制**

> - **权限范围**：权限控制 everyonecoding 的工具与「运行终端命令」入口，不是操作系统沙箱；放行的命令以运行工作台的用户身份执行，可访问该用户有权限的路径。

> - **会话删除**：界面目前只支持切换和新建会话，不支持删除。删会话需要直接删 `~/.pi/agent/sessions/` 下的 `.jsonl` 文件。

</details>
