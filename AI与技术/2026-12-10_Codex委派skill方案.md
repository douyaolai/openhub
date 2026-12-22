---
title: Codex委派skill方案
date: 2026-12-10
category: AI与技术
type: 文字
source: 手动输入
series: Codex 委派与桥接
tags: [Antigravity, Codex CLI, Agent Skill, 任务委派, GEMINI.md]
---

# Codex委派skill方案

## 一句话摘要
> 讨论如何让 Antigravity 只负责分析出方案、把编码执行交给 Codex：给出自建异步 skill 包装 codex cli 与使用现成 codex-delegate skill 两种做法，并可用 GEMINI.md 约定自动委派。

## 原文 / 原始资料

有什么比较好的 antigravity 控制 codex 的方案吗？
当前用 Astra 高及以上优化算法。发现一些问题定位不出来。反而是发给 antigravity 和 gemini 很快就发现问题。不过 antigravity 用的是 20 刀的年套餐，看能不能把 coding 任务给 codex，让 antigravity 只出方案和分析。
现在没找到一种比较好的使用方案，不知道大家怎么用的？

方案1：
"帮我把 codex cli 做成一个类似 subagent 的附带脚本的 skill，默认异步启动返回 task id，并提供按 id 查询状态和阻塞等待的工具"

方案2：
https://www.skills.sh/amelnagdy/delegate-skills/codex-delegate

我用的这个 skill，实际就和一楼的方案类似，在 antigravity 中通过 skill 调用 codex cli 执行任务。

然后你可以每次会话的时候显式调用 skill，或者在 GEMINI.md 中让其自动调用：

## 规划与验收

Gemini 负责理解需求、制定计划、明确任务范围和验收标准，使用 codex-delegate skill 委派 Codex 执行调查、代码修改和检查。
