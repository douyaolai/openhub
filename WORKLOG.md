# 协作决策与进度日志（WORKLOG）

> 本文件是**多设备、多 AI 协作的共享工作记忆**（目前主要是 Mac 端开发/架构调整 + Windows Server 2022 ESXi 虚拟机微信 ClawBot 日常运行）。
>
> **维护原则**：
> - **只记系统级变化**：架构决策（Why）、功能进度（Done）、跨端交接（Handoff）、踩坑约束（Gotchas）。
> - **不记日常内容归档**：单篇知识归档已在 `README.md` 与 `git log` 中记录，不写入本文件。
> - **严守隐私红线**：本仓库公开可见，**严禁写入**私人待办具体内容、Token/密钥、内网 IP 或个人隐私信息。

---

## 当前跨端交接 & 进行中

- [x] **[Windows 2022 虚拟机端 · 2026-12-20 已完成]** 启用私人待办定时提醒：
  1. ✅ 已拉取 `.github/todo/` 与最新 `AGENTS.md`；
  2. ✅ 已注册 Windows 计划任务 `OpenHub-Todo-Remind`（每 1 分钟巡检）与 `OpenHub-Todo-Digest`（每天 09:00 早报），首轮运行 `LastResult=0`；
  3. ✅ 本地 `tools/send_wechat.py`（gitignored）复用本机 `dsh-wechat` 插件登录态直连 iLink，`tools/todo_notify.json` 已配置为 `command` + `stdin`；
  4. ✅ `python .github\todo\remind.py --test` 已通过并送达微信测试消息。

---

## 已锁定的核心架构决策（速查）

| 主题 | 已定方案 | 核心原因（请勿轻易推翻） |
|---|---|---|
| GitHub Pages 构建 | 零第三方框架依赖，纯 Python 标准库 `.github/pages/build.py` + Actions 自动部署 | 构建快、根目录零污染、跨 macOS/Windows/Linux 零环境依赖 |
| 内容归档模板 | 极简原则：仅保留「一句话摘要 + 原文/原始资料」，**取消「核心分析与要点」** | AI 长篇扩写喧宾夺主；网页端自动将历史文章的旧分析折叠到底部 |
| PDF / Word / MD 预览 | PDF 用**同源内置自托管 PDF.js**（Actions 打包 `pdfjs-dist` + 中文 `cmaps/`）；`.docx`/`.md`/`.txt` 构建期转高保真 HTML | 脱离外网 CDN 与浏览器原生 `<iframe>` 限制，消除跨域 Worker 报错与移动端白屏 |
| 私人待办与提醒 | 通用脚本放 `.github/todo/` 随 Git 同步；数据/配置/日志严格留本地 `tools/`（`.gitignore` 忽略） | 本仓库与 Pages 公开，私人待办绝不入 Git；由 24 小时在线的 Windows 2022 ESXi 虚拟机定时任务主动推微信 |
| 定时推送分工 | 每周简报走 DSH 内置计划任务（每周一 09:00）；待办提醒走 Windows 计划任务调用 `.github/todo/remind.py` + 本地通道脚本 | 周报由 DSH 调度生成；待办提醒不依赖 DSH 会话常驻，由系统级任务每分钟巡检并直推微信 |
| 系列脉络聚合 | 单篇 Frontmatter 可选 `series:` 字段 + AI 归档自动识别与回补前序旧篇；Pages 生成按时间正序的「系列脉络条」与 `#/series` 总览 | 精准串联同一产品版本演进（如 v6.2 → v6.3）与同专题连续笔记，支持跨行业目录，并与底部松散关键词推荐自动去重 |

---

## 决策与进度流水（按日期倒序）

### 2026-12-22 · [Mac / Antigravity] 新增「系列脉络（series）」演进聚合功能
- **需求与决策**：为满足同产品多版本演进（如 Astra 6.2 → 6.3）与同专题连续笔记的精准串联，在 `AGENTS.md` 模板新增可选 `series:` 字段与归档时自动识别/回补前序旧篇的规则（支持跨行业串联）。
- **实现**：为存量 8 组天然系列（30 篇：`Claude 账号与环境`、`DeepTutor`、`Pi 智能体生态`、`Codex 委派与桥接`、`DSH 生态`、`微信本地归档与工具`、`美区账号与跨境支付`、`自媒体起号与定位`）补齐 `series:` 元数据；`build.py` 按时间正序生成系列时间轴并与底部相似推荐自动去重；前端新增阅读区顶部「系列脉络条」、左栏「系列脉络（`#/series`）」总览与「在中栏连读」正序筛选。
- **验证**：120 篇本地全量构建（488 标签 / 8 系列）与桌面（1440px）+ 手机（390px）浏览器实测通过（0 JS 报错、0 溢出）。

### 2026-12-21 · [Mac / Antigravity] 视觉体系全面改版：三栏笔记工作台 + 温润纸感护眼风
- **背景与决策**：原三列卡片网格胶囊/边框元素过多、视觉偏后台导航站，不利于静心阅读；改为参考 Apple Notes / Bear / Readwise Reader 的**三栏笔记工作台**（左分类目录 `#F2EFE9` + 中极简纯文字列表 `#F8F6F1` + 右常驻阅读画布 `#FDFCFA`，配温润炭黑夜色 `#1F1E1C` 与单一墨绿强调色 `#2A6F5E`）。
- **实现**：彻底移除列表区卡片边框与杂乱标签胶囊，筛选面板折叠至右上角按需展开；右栏常驻零切换连读，支持「专注阅读」全宽模式（`F` 键）、`↑`/`↓`/`J`/`K` 键连翻、时间线热力图与关键词专题融入右画布；平板自动收左栏为抽屉、手机端切换为「单栏列表 ↔ 全屏阅读」原生体验；顺带修复分段有序列表 `<ol start="N">` 序号保留。
- **验证**：桌面端（1440×900 浅/深双色 + 专注模式 + PDF.js）与手机端（390×844）双端浏览器实测通过（0 JS 报错、0 失败请求）。

### 2026-12-21 · [Mac / Antigravity] GitHub Pages 双端交互重构与关键词串联回忆
- **痛点与决策**：知识库增至 118 篇 / 478 标签后，整页跳转易丢滚动位置、首屏筛选过重、手机端折行多且孤立标签占比 85%；决定升级为「右侧滑出详情抽屉（移动端全屏 sheet）+ 关键词跨篇串联回忆 + 精简首屏与移动端专项优化」。
- **实现**：`build.py` 构建期生成 TF-IDF 领域关键词与跨行业相似文章图谱（附共同关键词高亮）；前端落地侧滑抽屉（支持上下篇切换、抽屉内串联返回栈与 `ESC` 关闭不丢滚动）、近 7/30 天筛选、本地收藏夹（支持导出/导入）、随机回顾、网址首个摘录自动展开、标签页默认聚合（≥2 篇）以及手机端单行横向分类栏 + 悬浮搜索/回顶按钮。
- **验证**：本地 118 篇全量构建与桌面（1280px）+ 手机（390px）双端浏览器实测通过（0 JS 报错、0 失败请求）。

### 2026-12-20 · [Windows / DSH] 待办计划任务改为静默运行
- **问题**：`OpenHub-Todo-Remind` 每分钟用 `python.exe` 启动，会闪出控制台窗口。
- **修复**：`setup-windows-tasks.ps1` 注册任务时自动改用同目录 `pythonw.exe`（无控制台）；`remind.py` 派发推送子进程时加 `CREATE_NO_WINDOW`，避免发消息时再闪窗。
- **验证**：重注册后两个任务动作均为 `pythonw.exe`，22:16 巡检 `LastResult=0`；`remind.py --test` 通过。改动提交 `a5d0005` 并推送。

### 2026-12-20 · [Windows / DSH] 完成私人待办定时提醒本机部署（回溯记录）
- **部署结果**：Windows Server 2022 本机注册两个计划任务，运行账户 `Administrator`（交互式登录），Python 使用绝对路径：
  - `OpenHub-Todo-Remind`：每 1 分钟执行 `remind.py --check`，从注册后 1 分钟开始、无结束时间（XML 中 `Interval=PT1M`、无 `Duration`）；22:06 实测 `LastResult=0`，`NextRun` 正常滚动。
  - `OpenHub-Todo-Digest`：每天 09:00 执行 `remind.py --digest`，`NextRun=2026-12-21 09:00`；无超期且无今日到期时静默。
- **微信推送通道**：本地新增（gitignored）`tools/send_wechat.py`（纯标准库 urllib），读取 `~/.dsh-wechat/auth/token.json` 与 `state.json`，复用本机 `dsh-wechat` 插件登录态直连 iLink `sendmessage`；`tools/todo_notify.json` 配置为 `command` + `stdin`，日志写 `tools/todo_remind.log`。私人数据/配置/登录态全部留在本地，不入 Git。
- **验证**：`python tools/send_wechat.py --test`、`python .github\todo\remind.py --test` 均 exit 0；日志有 `SENT test notification`；计划任务首轮巡检 `LastResult=0`。
- **踩坑修复**：
  - `setup-windows-tasks.ps1` 原用 `-RepetitionDuration ([TimeSpan]::MaxValue)`，Windows Server 2022 报 `The task XML contains a value which is incorrectly formatted or out of range`（`Duration:P99999999DT23H59M59S`）；改为省略 `RepetitionDuration` 实现永久重复。
  - 该 `.ps1` 含中文，必须保持 UTF-8 BOM；无 BOM 会被 Windows PowerShell 5.1 按 ANSI 解析而报语法错误，编辑后需恢复 BOM。
  - Python 运行会在 `.github/todo/` 生成 `__pycache__/`，已在 `.gitignore` 增加 `__pycache__/`、`*.pyc`。
- **限制与交接**：主动推送仍受 iLink 限制（24 小时互动窗口、同一窗口最多连发 10 条）；依赖 DSH 微信插件保持已登录，登录态失效需重新扫码。以上改动以 `5a1c71f` 提交并推送 `origin/main`。

### 2026-12-20 · [Mac / Antigravity] 建立跨端协作日志规范（WORKLOG.md）
- **决策**：在根目录新增 `WORKLOG.md` 作为双端多 AI 共享记忆，顶部维护「当前跨端交接」，下方倒序记录系统决策与进度；同步在 `AGENTS.md` 新增第九章约定。
- **进度**：✅ 已初始化 `WORKLOG.md` 并补齐 11-30 至今的历史关键决策。

### 2026-12-20 · [Mac / Antigravity] 新增私人待办模块与 Windows 定时提醒方案
- **决策**：通过微信 ClawBot 统一承载「知识归档 + 私人待办」两个入口；数据严格保留在 gitignored 的 `tools/todos.json`，统一经 CLI 原子读写（禁止 AI 手改 JSON），支持 `todo/pending/done/dropped`、单次与周期重复（`daily/weekdays/weekly/monthly`）、精确到点推送与早 9 点静默早报。
- **进度**：✅ 已落地 `.github/todo/{todo.py,remind.py,setup-windows-tasks.ps1,README.md}` 及 `AGENTS.md` 第八章路由防误判规则，并通过本地全流程测试，已推送 `b0b8615`。
- **交接**：⏳ 等待 Windows 2022 虚拟机端拉取代码并对接 `tools/todo_notify.json` 中的 `send_wechat`。

### 2026-12-15 · [Mac / Antigravity] 升级同源内置 PDF.js 阅读器并支持 MD/TXT 附件预览
- **背景与踩坑**：线上实测原生 `<iframe src="...pdf">` 在部分浏览器/移动端白屏或触发下载；旧兼容模式依赖 `cdn.jsdelivr.net` 易超时、且跨源 `pdf.worker.min.js` 触发浏览器同源安全拦截、缺少中文 `cmaps/`。
- **决策**：GitHub Actions 构建时自动拉取 `pdfjs-dist@3.11.174` 打入同源 `_site/vendor/pdfjs/`（不进 Git 仓库），默认启用同源 PDF.js 懒加载 Canvas 渲染（带进度条、翻页、60%–220% 缩放）；顺带支持 `.md`/`.txt` 附件内嵌预览与全文索引。
- **进度**：✅ 本地 109 篇与浏览器中文 PDF 实测通过，已推送 `f8d4dfb`。

### 2026-12-01 · [Mac / Antigravity] 精简归档规范并重构详情页原内容展台
- **决策**：更新 `AGENTS.md` 彻底移除「核心分析与要点」；网页详情页主次翻转——文字原稿卡（带一键复制）、图片置顶展台（带缩放灯箱）、`.docx` 零依赖构建期解析（完整支持 `colspan`/`rowspan` 合并表格）与 PDF 预览置顶，78 篇历史文章的旧 AI 分析自动折叠至底部。
- **进度**：✅ 本地与浏览器全量验收通过，已推送 `a1c2ff0`、`81f42d0`。

### 2026-11-30 · [Mac / Antigravity] 上线 GitHub Pages 静态知识库站点
- **决策**：采用方案 A（现代极简 Notion/Linear 双色风格）+ 零框架依赖 Python 构建脚本（存放于 `.github/pages/` 保持根目录整洁），每次 `push` 到 `main` 由 `.github/workflows/deploy-pages.yml` 自动发布至 `https://douyaolai.github.io/openhub/`。
- **功能**：`⌘K` 全局全文检索、行业/类型/标签多维筛选、卡片与紧凑列表双视图、52 周活动热力图与时间线、标签专题页、详情 TOC 与相关归档推荐。
- **进度**：✅ 已上线并推送 `d6c6e4d`。

### 2026-11-24 · [Windows / DSH] 新增每周知识库简报定时任务（回溯补记）
- **进度**：在 DSH 计划任务中创建「生成知识库每周简报并推送到微信」，每周一 09:00（Asia/Shanghai），首次 2026-11-30；简报内容为近 7 天新增归档（按行业分组摘要）+ 本周值得看 + 全库盘点，全文 1500 字以内纯文本。
- **投递**：任务在会话中调用 `send_wechat` 推送到绑定微信；只读仓库，不写文件、不改 `README.md`、不执行 git 操作。
- **后续**：2026-12-14 该任务提示词已更新为读取 `tools/weekly-report.md`，按其中「定时任务」档生成并推送。
