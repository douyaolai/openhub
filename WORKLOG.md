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

---

## 决策与进度流水（按日期倒序）

### 2026-12-20 · [Windows / DSH] 完成私人待办定时提醒本机部署
- **进度**：Windows Server 2022 本机注册 `OpenHub-Todo-Remind`（每 1 分钟）与 `OpenHub-Todo-Digest`（每日 09:00）计划任务，首轮巡检 `LastResult=0`；`remind.py --test` 已送达微信。
- **修复**：`setup-windows-tasks.ps1` 的每分钟重复触发器原用 `[TimeSpan]::MaxValue`，Windows Server 2022 报任务 XML 时长超界；改为省略 `RepetitionDuration`（永久重复）。
- **对接**：本地新增（gitignored）`tools/send_wechat.py`，复用本机 `dsh-wechat` 登录态直连 iLink `sendmessage`；`tools/todo_notify.json` 配置为 `command` + `stdin`，无需外部 Webhook。
- **注意**：该主动推送通道仍受 iLink 限制——24 小时互动窗口、同一窗口最多连发 10 条；依赖 DSH 微信插件保持已登录。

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
