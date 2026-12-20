<#
.SYNOPSIS
    Register Windows Server 2022 Task Scheduler jobs for OpenHub Todo Reminders & Daily Digest.
.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .github\todo\setup-windows-tasks.ps1
.EXAMPLE
    powershell -ExecutionPolicy Bypass -File .github\todo\setup-windows-tasks.ps1 -PythonExe "C:\Python312\python.exe" -DigestTime "08:30"
#>
param(
    [string]$PythonExe = "python",
    [string]$DigestTime = "09:00"
)

$ErrorActionPreference = "Stop"

# Use pythonw.exe (GUI subsystem, no console window) for scheduled task actions
# so the every-minute reminder check does not flash a console window.
$RunExe = $PythonExe
$ResolvedPython = $null
$cmdInfo = Get-Command $PythonExe -ErrorAction SilentlyContinue
if ($cmdInfo) { $ResolvedPython = $cmdInfo.Source }
elseif (Test-Path $PythonExe) { $ResolvedPython = (Resolve-Path $PythonExe).Path }
if ($ResolvedPython -and $ResolvedPython -match 'python\.exe$') {
    $Candidate = Join-Path (Split-Path $ResolvedPython -Parent) "pythonw.exe"
    if (Test-Path $Candidate) { $RunExe = $Candidate }
}

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$RemindScript = Join-Path $RepoRoot ".github\todo\remind.py"
$ToolsDir = Join-Path $RepoRoot "tools"
$NotifyCfg = Join-Path $ToolsDir "todo_notify.json"

if (-not (Test-Path $ToolsDir)) {
    New-Item -ItemType Directory -Path $ToolsDir | Out-Null
}

# Create starter notify config in gitignored tools/ if not already present
if (-not (Test-Path $NotifyCfg)) {
    $SampleCfg = @'
{
  "_comment": "配置微信主动推送方式（此文件在 gitignored 的 tools/ 内，不会推送到公开仓库）。支持 mode: command / http / stdout",
  "mode": "stdout",

  "_example_command": {
    "mode": "command",
    "command": ["python", "tools/send_wechat.py"],
    "stdin": true,
    "timeout": 30
  },

  "_example_http": {
    "mode": "http",
    "url": "http://127.0.0.1:8080/send_wechat",
    "body_field": "message",
    "headers": {
      "Authorization": "Bearer YOUR_TOKEN"
    },
    "extra_body": {}
  }
}
'@
    [System.IO.File]::WriteAllText($NotifyCfg, $SampleCfg, [System.Text.UTF8Encoding]::new($false))
    Write-Host "[已生成模板] $NotifyCfg — 请按虚拟机上 send_wechat 的调用方式修改 mode 与参数" -ForegroundColor Yellow
} else {
    Write-Host "[保留已有配置] $NotifyCfg" -ForegroundColor Green
}

$Settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -MultipleInstances IgnoreNew `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 2)

# Task 1: Every 1 minute check for due reminders
$CheckAction = New-ScheduledTaskAction `
    -Execute $RunExe `
    -Argument "`"$RemindScript`" --check" `
    -WorkingDirectory $RepoRoot

# Windows Server 2022 rejects RepetitionDuration=TimeSpan.MaxValue
# (XML duration P99999999DT23H59M59S out of range). Omitting
# RepetitionDuration makes the repetition run indefinitely.
$CheckTrigger = New-ScheduledTaskTrigger `
    -Once `
    -At (Get-Date).AddMinutes(1) `
    -RepetitionInterval (New-TimeSpan -Minutes 1)

Register-ScheduledTask `
    -TaskName "OpenHub-Todo-Remind" `
    -Description "Every minute check tools/todos.json and push due reminders via ClawBot send_wechat" `
    -Action $CheckAction `
    -Trigger $CheckTrigger `
    -Settings $Settings `
    -Force | Out-Null

Write-Host "[已注册] 计划任务 OpenHub-Todo-Remind（每 1 分钟巡检一次）" -ForegroundColor Cyan

# Task 2: Daily morning digest
$DigestAction = New-ScheduledTaskAction `
    -Execute $RunExe `
    -Argument "`"$RemindScript`" --digest" `
    -WorkingDirectory $RepoRoot

$DigestTrigger = New-ScheduledTaskTrigger -Daily -At $DigestTime

Register-ScheduledTask `
    -TaskName "OpenHub-Todo-Digest" `
    -Description "Daily morning digest of overdue and today todos via ClawBot send_wechat" `
    -Action $DigestAction `
    -Trigger $DigestTrigger `
    -Settings $Settings `
    -Force | Out-Null

Write-Host "[已注册] 计划任务 OpenHub-Todo-Digest（每天 $DigestTime 汇总）" -ForegroundColor Cyan
Write-Host ""
Write-Host "下一步：编辑 tools\todo_notify.json 对接 send_wechat，然后运行测试：" -ForegroundColor Green
Write-Host "  $PythonExe `"$RemindScript`" --test"
