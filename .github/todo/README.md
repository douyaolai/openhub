# OpenHub 微信待办与定时提醒部署指南（Windows Server 2022）

本目录仅包含**不含任何个人数据的通用脚本**，可通过 `git pull` 自动同步到运行微信 ClawBot 的 Windows 2022 ESXi 虚拟机。  
所有私人待办记录、推送配置与日志均保存在被 `.gitignore` 忽略的 `tools/` 目录中，**绝不会上传到公开 GitHub 仓库或 GitHub Pages**。

## 1. 数据与配置文件（仅存在于本机 `tools/`）

- `tools/todos.json`：私人待办数据（由 `todo.py` 自动创建与原子写入）
- `tools/todo_notify.json`：微信主动推送适配器配置（对接 `send_wechat`）
- `tools/todo_remind.log`：提醒发送与异常日志

## 2. 在 Windows Server 2022 上一键启用（3 步）

### 第 1 步：拉取最新代码并注册 Windows 计划任务
在仓库根目录以管理员 PowerShell 执行：

```powershell
git pull
powershell -ExecutionPolicy Bypass -File .github\todo\setup-windows-tasks.ps1
```

默认注册两个计划任务：
- `OpenHub-Todo-Remind`：每 1 分钟巡检一次到期提醒
- `OpenHub-Todo-Digest`：每天 `09:00` 推送今日待办早报（无超期且无今日到期时自动静默）

> 如需指定 Python 路径或修改早报时间：
> `powershell -ExecutionPolicy Bypass -File .github\todo\setup-windows-tasks.ps1 -PythonExe "C:\Python312\python.exe" -DigestTime "08:30"`
>
> 注册脚本会自动改用同目录的 `pythonw.exe`（无控制台窗口），每分钟巡检不会闪出黑窗。

### 第 2 步：在 `tools/todo_notify.json` 填入 `send_wechat` 调用方式

支持两种常见对接方式（二选一）：

**方式 A：命令行调用（推荐 `stdin: true`，避免多行中文转义问题）**
```json
{
  "mode": "command",
  "command": ["python", "tools/send_wechat.py"],
  "stdin": true,
  "timeout": 30
}
```
或通过参数占位符 `{message}`：
```json
{
  "mode": "command",
  "command": ["python", "tools/send_wechat.py", "--text", "{message}"],
  "stdin": false,
  "timeout": 30
}
```

**方式 B：HTTP Webhook 接口**
```json
{
  "mode": "http",
  "url": "http://127.0.0.1:8080/send_wechat",
  "body_field": "message",
  "headers": {
    "Authorization": "Bearer YOUR_TOKEN"
  },
  "extra_body": {}
}
```

### 第 3 步：运行连通性测试

```powershell
python .github\todo\remind.py --test
```

微信收到 `✅ OpenHub 待办提醒通道测试成功` 即大功告成。

## 3. 常用 CLI 命令速查（供 ClawBot 调用）

```bash
# 新建待办 / 周期提醒 / 待定
python .github/todo/todo.py add "续费 Claude" --remind "2026-12-21 10:00"
python .github/todo/todo.py add "检查美国卡余额" --remind "2027-01-01 09:00" --repeat monthly
python .github/todo/todo.py add "研究知识库小程序" --status pending

# 查询
python .github/todo/todo.py list                   # 待办 + 待定
python .github/todo/todo.py list --today           # 今日到期及超期
python .github/todo/todo.py list --status pending  # 仅待定
python .github/todo/todo.py list --status done     # 已完成

# 状态流转与推迟
python .github/todo/todo.py done 1                 # 完成（周期任务会自动顺延下一次）
python .github/todo/todo.py done 1 --stop          # 彻底终止周期任务
python .github/todo/todo.py status 1 pending       # 改为待定
python .github/todo/todo.py status 1 dropped       # 取消
python .github/todo/todo.py snooze 1 +2h           # 推迟 2 小时（支持 +30m / +2h / +1d 或具体时间）

# 周报汇总
python .github/todo/todo.py weekly --days 7
```
