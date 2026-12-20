#!/usr/bin/env python3
"""
OpenHub Todo Reminder & Daily Digest Dispatcher (zero external dependencies).
Designed for Windows Server 2022 Task Scheduler (or cron) calling ClawBot's send_wechat.

Private files (stay inside gitignored `tools/`):
  - tools/todos.json       : private todo store
  - tools/todo_notify.json : send_wechat adapter config (command / http / stdout)
  - tools/todo_remind.log  : local execution log
"""

import argparse
import json
import os
import subprocess
import sys
import urllib.error
import urllib.request
from datetime import timedelta
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from todo import (  # noqa: E402
    DEFAULT_DATA_PATH,
    REPEAT_LABELS,
    REPO_ROOT,
    advance_repeat,
    fmt_dt,
    load_store,
    now_cn,
    parse_dt,
    save_store,
)

if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

DEFAULT_CONFIG_PATH = REPO_ROOT / "tools" / "todo_notify.json"
DEFAULT_LOG_PATH = REPO_ROOT / "tools" / "todo_remind.log"
# Windows: prevent console windows when a scheduled task (pythonw.exe) spawns a helper process
CREATE_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0


def log_line(log_path: Path, message: str):
    try:
        log_path.parent.mkdir(parents=True, exist_ok=True)
        ts = now_cn().strftime("%Y-%m-%d %H:%M:%S")
        with open(log_path, "a", encoding="utf-8") as f:
            f.write(f"[{ts}] {message}\n")
    except Exception:
        pass


def load_notify_config(config_path: Path) -> dict:
    if not config_path.is_file():
        return {"mode": "stdout"}
    return json.loads(config_path.read_text(encoding="utf-8"))


def dispatch_message(cfg: dict, text: str, dry_run: bool = False) -> None:
    mode = (cfg.get("mode") or "stdout").strip().lower()
    if dry_run or mode == "stdout":
        tag = "[DRY-RUN]" if dry_run else "[STDOUT]"
        print(f"{tag}\n{text}\n{'-' * 40}")
        return

    if mode == "command":
        cmd_tpl = cfg.get("command")
        if not cmd_tpl:
            raise RuntimeError("todo_notify.json 中 mode=command 但未配置 command 字段")
        use_stdin = bool(cfg.get("stdin", False))
        timeout_s = int(cfg.get("timeout", 30))
        cwd = cfg.get("cwd") or str(REPO_ROOT)

        if isinstance(cmd_tpl, str):
            cmd = cmd_tpl.replace("{message}", text)
            res = subprocess.run(
                cmd,
                shell=True,
                input=text if use_stdin else None,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=timeout_s,
                cwd=cwd,
                creationflags=CREATE_NO_WINDOW,
            )
        else:
            cmd = [str(part).replace("{message}", text) for part in cmd_tpl]
            res = subprocess.run(
                cmd,
                shell=False,
                input=text if use_stdin else None,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=timeout_s,
                cwd=cwd,
                creationflags=CREATE_NO_WINDOW,
            )

        if res.returncode != 0:
            err_msg = (res.stderr or res.stdout or "").strip()
            raise RuntimeError(f"command 返回非零退出码 ({res.returncode}): {err_msg}")
        return

    if mode == "http":
        url = (cfg.get("url") or "").strip()
        if not url:
            raise RuntimeError("todo_notify.json 中 mode=http 但未配置 url 字段")
        body_field = cfg.get("body_field") or "message"
        payload = dict(cfg.get("extra_body") or {})
        payload[body_field] = text
        raw_bytes = json.dumps(payload, ensure_ascii=False).encode("utf-8")

        headers = {"Content-Type": "application/json; charset=utf-8"}
        for k, v in (cfg.get("headers") or {}).items():
            headers[str(k)] = str(v)

        req = urllib.request.Request(url, data=raw_bytes, headers=headers, method="POST")
        timeout_s = int(cfg.get("timeout", 20))
        try:
            with urllib.request.urlopen(req, timeout=timeout_s) as resp:
                if resp.status >= 400:
                    raise RuntimeError(f"HTTP {resp.status}: {resp.read().decode('utf-8', 'replace')}")
        except urllib.error.URLError as err:
            raise RuntimeError(f"HTTP 请求失败: {err}")
        return

    raise RuntimeError(f"不支持的推送模式: {mode}（仅支持 command / http / stdout）")


def run_check(data_path: Path, cfg: dict, log_path: Path, dry_run: bool = False):
    data = load_store(data_path)
    now = now_cn()
    due_items = []

    for item in data["items"]:
        if item.get("status") != "todo":
            continue
        if item.get("reminded"):
            continue
        r_str = item.get("remind_at")
        if not r_str:
            continue
        try:
            rdt = parse_dt(r_str)
        except ValueError:
            continue
        if rdt <= now:
            due_items.append((item, rdt))

    if not due_items:
        return 0

    sent_count = 0
    for item, rdt in due_items:
        late = (now - rdt) > timedelta(minutes=10)
        late_tag = "（延迟补发）" if late else ""
        lines = [f"⏰ 待办提醒 #{item['id']}{late_tag}"]
        lines.append(f"事项：{item['title']}")
        lines.append(f"设定时间：{item['remind_at']}")
        if item.get("repeat"):
            nxt_preview = fmt_dt(advance_repeat(rdt, item["repeat"], after=now))
            rep_cn = REPEAT_LABELS.get(item["repeat"], item["repeat"])
            lines.append(f"重复周期：{rep_cn}（下次提醒：{nxt_preview}）")
        if item.get("note"):
            lines.append(f"备注：{item['note']}")
        if item.get("ref"):
            lines.append(f"关联资料：{item['ref']}")
        lines.append(f"快捷操作：回复「完成 {item['id']}」或「推迟 {item['id']} 1小时」")

        msg = "\n".join(lines)
        try:
            dispatch_message(cfg, msg, dry_run=dry_run)
        except Exception as err:
            log_line(log_path, f"ERROR check #{item['id']}: {err}")
            print(f"[ERROR] 推送 #{item['id']} 失败：{err}", file=sys.stderr)
            continue

        sent_count += 1
        if not dry_run:
            item["last_reminded_at"] = fmt_dt(now)
            item["updated_at"] = fmt_dt(now)
            if item.get("repeat"):
                item["remind_at"] = fmt_dt(advance_repeat(rdt, item["repeat"], after=now))
                item["reminded"] = False
            else:
                item["reminded"] = True
            save_store(data_path, data)
            log_line(log_path, f"SENT reminder #{item['id']} ({item['title']})")

    return sent_count


def run_digest(data_path: Path, cfg: dict, log_path: Path, dry_run: bool = False, force: bool = False):
    data = load_store(data_path)
    now = now_cn()
    today_str = now.strftime("%Y-%m-%d")

    if not force and not dry_run and data.get("meta", {}).get("last_digest_date") == today_str:
        return 0

    overdue = []
    due_today = []
    total_todo = 0
    total_pending = 0

    for item in data["items"]:
        st = item.get("status")
        if st == "pending":
            total_pending += 1
            continue
        if st != "todo":
            continue
        total_todo += 1
        r_str = item.get("remind_at") or ""
        if not r_str:
            continue
        day_part = r_str[:10]
        if day_part < today_str:
            overdue.append(item)
        elif day_part == today_str:
            due_today.append(item)

    # Stay silent if nothing is overdue or scheduled for today (unless --force)
    if not force and not overdue and not due_today:
        return 0

    overdue.sort(key=lambda x: (x.get("remind_at") or "", x.get("id", 0)))
    due_today.sort(key=lambda x: (x.get("remind_at") or "", x.get("id", 0)))

    lines = [f"☀️ 今日待办早报（{today_str}）"]
    if overdue:
        lines.append(f"\n⚠️ 超期未完成（{len(overdue)}）")
        for x in overdue:
            lines.append(f"- #{x['id']} {x['title']}（原定 {x['remind_at']}）")
    if due_today:
        lines.append(f"\n📅 今日提醒（{len(due_today)}）")
        for x in due_today:
            time_part = (x.get("remind_at") or "")[11:16] or "全天"
            lines.append(f"- #{x['id']} [{time_part}] {x['title']}")
    if not overdue and not due_today:
        lines.append("\n今天没有到期提醒，可以专注推进其他事项。")

    lines.append(f"\n总览：进行中待办 {total_todo} 条 · 待定 {total_pending} 条")
    lines.append("回复「待办」查看完整清单，或回复「完成 编号」。")

    msg = "\n".join(lines)
    try:
        dispatch_message(cfg, msg, dry_run=dry_run)
    except Exception as err:
        log_line(log_path, f"ERROR digest: {err}")
        print(f"[ERROR] 推送每日早报失败：{err}", file=sys.stderr)
        return 0

    if not dry_run:
        data.setdefault("meta", {})["last_digest_date"] = today_str
        save_store(data_path, data)
        log_line(log_path, f"SENT digest ({len(overdue)} overdue, {len(due_today)} today)")
    return 1


def main():
    parser = argparse.ArgumentParser(description="OpenHub Todo Reminder & Digest Dispatcher")
    parser.add_argument("--data", default=str(DEFAULT_DATA_PATH))
    parser.add_argument("--config", default=str(DEFAULT_CONFIG_PATH))
    parser.add_argument("--log", default=str(DEFAULT_LOG_PATH))
    parser.add_argument("--check", action="store_true", help="Check and send due reminders")
    parser.add_argument("--digest", action="store_true", help="Send morning daily digest")
    parser.add_argument("--test", action="store_true", help="Send a test WeChat notification")
    parser.add_argument("--dry-run", action="store_true", help="Preview messages without sending or mutating store")
    parser.add_argument("--force", action="store_true", help="Force digest even if empty or already sent today")
    args = parser.parse_args()

    data_path = Path(args.data)
    if not data_path.is_absolute():
        data_path = REPO_ROOT / data_path
    config_path = Path(args.config)
    if not config_path.is_absolute():
        config_path = REPO_ROOT / config_path
    log_path = Path(args.log)
    if not log_path.is_absolute():
        log_path = REPO_ROOT / log_path

    cfg = load_notify_config(config_path)

    if args.test:
        msg = f"✅ OpenHub 待办提醒通道测试成功（{fmt_dt(now_cn())}）"
        dispatch_message(cfg, msg, dry_run=args.dry_run)
        if not args.dry_run:
            log_line(log_path, "SENT test notification")
        return

    if args.check:
        run_check(data_path, cfg, log_path, dry_run=args.dry_run)
    if args.digest:
        run_digest(data_path, cfg, log_path, dry_run=args.dry_run, force=args.force)

    if not (args.check or args.digest or args.test):
        parser.print_help()


if __name__ == "__main__":
    main()
