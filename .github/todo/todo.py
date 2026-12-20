#!/usr/bin/env python3
"""
OpenHub Private Todo CLI (zero external dependencies, Python 3.8+).
Stores private todos in gitignored `tools/todos.json` using atomic writes.
Designed for WeChat ClawBot + Windows Server 2022 Task Scheduler.
"""

import argparse
import calendar
import json
import os
import re
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

# Ensure UTF-8 output on Windows PowerShell / CMD
if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

CN_TZ = timezone(timedelta(hours=8))
REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DATA_PATH = REPO_ROOT / "tools" / "todos.json"

VALID_STATUSES = ("todo", "pending", "done", "dropped")
VALID_REPEATS = ("daily", "weekdays", "weekly", "monthly")
VALID_PRIORITIES = ("high", "normal", "low")

STATUS_LABELS = {
    "todo": "待办",
    "pending": "待定",
    "done": "已完成",
    "dropped": "已取消",
}

REPEAT_LABELS = {
    "daily": "每天",
    "weekdays": "工作日",
    "weekly": "每周",
    "monthly": "每月",
}

PRIORITY_LABELS = {
    "high": "高",
    "normal": "中",
    "low": "低",
}


def now_cn() -> datetime:
    return datetime.now(CN_TZ)


def fmt_dt(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%d %H:%M")


def parse_dt(raw: str) -> datetime:
    """Parse 'YYYY-MM-DD HH:MM' or 'YYYY-MM-DD' (defaults to 09:00) in Asia/Shanghai."""
    s = (raw or "").strip()
    if not s:
        raise ValueError("时间不能为空")
    for fmt in ("%Y-%m-%d %H:%M", "%Y-%m-%d %H:%M:%S", "%Y/%m/%d %H:%M", "%Y-%m-%d"):
        try:
            dt = datetime.strptime(s, fmt)
            if fmt == "%Y-%m-%d":
                dt = dt.replace(hour=9, minute=0)
            return dt.replace(tzinfo=CN_TZ)
        except ValueError:
            continue
    raise ValueError(f"无法解析时间格式: {raw}（请使用 YYYY-MM-DD HH:MM）")


def advance_repeat(dt: datetime, repeat: str, after: datetime = None) -> datetime:
    """Compute the next occurrence strictly after `after` (or one step forward)."""
    ref = after or dt

    def step(cur: datetime) -> datetime:
        if repeat == "daily":
            return cur + timedelta(days=1)
        if repeat == "weekdays":
            nxt = cur + timedelta(days=1)
            while nxt.weekday() >= 5:  # Sat=5, Sun=6
                nxt += timedelta(days=1)
            return nxt
        if repeat == "weekly":
            return cur + timedelta(days=7)
        if repeat == "monthly":
            year = cur.year + (1 if cur.month == 12 else 0)
            month = 1 if cur.month == 12 else cur.month + 1
            last_day = calendar.monthrange(year, month)[1]
            day = min(cur.day, last_day)
            return cur.replace(year=year, month=month, day=day)
        raise ValueError(f"不支持的重复周期: {repeat}")

    nxt = step(dt)
    guard = 0
    while nxt <= ref and guard < 400:
        nxt = step(nxt)
        guard += 1
    return nxt


def load_store(data_path: Path) -> dict:
    if not data_path.is_file():
        return {"next_id": 1, "meta": {}, "items": []}
    raw = data_path.read_text(encoding="utf-8")
    if not raw.strip():
        return {"next_id": 1, "meta": {}, "items": []}
    data = json.loads(raw)
    data.setdefault("next_id", 1)
    data.setdefault("meta", {})
    data.setdefault("items", [])
    return data


def save_store(data_path: Path, data: dict) -> None:
    data_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = data_path.with_name(f"{data_path.name}.tmp.{os.getpid()}")
    payload = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    with open(tmp_path, "w", encoding="utf-8", newline="\n") as f:
        f.write(payload)
        f.flush()
        os.fsync(f.fileno())

    # Retry atomic replace briefly on Windows in case Task Scheduler is reading
    last_err = None
    for _ in range(6):
        try:
            os.replace(tmp_path, data_path)
            return
        except PermissionError as err:
            last_err = err
            time.sleep(0.06)
    try:
        tmp_path.unlink(missing_ok=True)
    except Exception:
        pass
    raise last_err


def find_item(data: dict, item_id: int) -> dict:
    for item in data["items"]:
        if item.get("id") == item_id:
            return item
    raise SystemExit(f"错误：未找到编号 #{item_id} 的待办。")


def format_item_line(item: dict, now: datetime = None) -> str:
    now = now or now_cn()
    tags = []
    if item.get("priority") == "high":
        tags.append("高优")
    remind_at = item.get("remind_at")
    if remind_at:
        try:
            rdt = parse_dt(remind_at)
            overdue = item.get("status") == "todo" and rdt < now
            prefix = "⚠️已超期 " if overdue else "⏰"
            tags.append(f"{prefix}{remind_at}")
        except ValueError:
            tags.append(f"⏰{remind_at}")
    if item.get("repeat"):
        tags.append(f"🔁{REPEAT_LABELS.get(item['repeat'], item['repeat'])}")
    meta = f"（{' · '.join(tags)}）" if tags else ""
    line = f"#{item['id']} {item['title']}{meta}"
    if item.get("note"):
        line += f"\n   备注：{item['note']}"
    if item.get("ref"):
        line += f"\n   关联：{item['ref']}"
    return line


def cmd_add(args, data_path: Path):
    data = load_store(data_path)
    now = now_cn()
    remind_str = None
    if args.remind:
        remind_str = fmt_dt(parse_dt(args.remind))

    repeat = args.repeat if args.repeat and args.repeat != "none" else None
    if repeat and not remind_str:
        # Default repeating task to next 09:00 if user didn't specify a clock time
        default_dt = now.replace(hour=9, minute=0, second=0, microsecond=0)
        if default_dt <= now:
            default_dt = advance_repeat(default_dt, repeat, after=now)
        remind_str = fmt_dt(default_dt)

    item_id = int(data.get("next_id", 1))
    item = {
        "id": item_id,
        "title": args.title.strip(),
        "status": args.status,
        "priority": args.priority,
        "remind_at": remind_str,
        "repeat": repeat,
        "reminded": False,
        "note": (args.note or "").strip(),
        "ref": (args.ref or "").strip(),
        "created_at": fmt_dt(now),
        "updated_at": fmt_dt(now),
        "done_at": None,
        "last_reminded_at": None,
    }
    data["items"].append(item)
    data["next_id"] = item_id + 1
    save_store(data_path, data)

    if args.json:
        print(json.dumps(item, ensure_ascii=False))
        return
    status_cn = STATUS_LABELS.get(item["status"], item["status"])
    print(f"已记录 [{status_cn}] {format_item_line(item, now)}")


def cmd_list(args, data_path: Path):
    data = load_store(data_path)
    now = now_cn()
    today_str = now.strftime("%Y-%m-%d")

    items = data["items"]
    if args.status == "active":
        items = [x for x in items if x.get("status") in ("todo", "pending")]
    elif args.status != "all":
        items = [x for x in items if x.get("status") == args.status]

    if args.today:
        filtered = []
        for x in items:
            if x.get("status") != "todo":
                continue
            r = x.get("remind_at") or ""
            if r and r[:10] <= today_str:
                filtered.append(x)
        items = filtered

    if args.json:
        print(json.dumps(items, ensure_ascii=False, indent=2))
        return

    if not items:
        label = "今日到期/超期待办" if args.today else (
            "待办或待定事项" if args.status == "active" else STATUS_LABELS.get(args.status, args.status)
        )
        print(f"当前没有{label}。")
        return

    def sort_key(x):
        prio_rank = {"high": 0, "normal": 1, "low": 2}.get(x.get("priority", "normal"), 1)
        r = x.get("remind_at") or "9999-99-99 99:99"
        return (r, prio_rank, x.get("id", 0))

    if args.status in ("active", "all"):
        groups = [("todo", "📌 待办"), ("pending", "🕒 待定")]
        if args.status == "all":
            groups.extend([("done", "✅ 已完成"), ("dropped", "🗑 已取消")])
        out = []
        for st, heading in groups:
            sub = sorted([x for x in items if x.get("status") == st], key=sort_key)
            if not sub:
                continue
            out.append(f"{heading}（{len(sub)}）")
            for x in sub:
                out.append(format_item_line(x, now))
            out.append("")
        print("\n".join(out).strip())
    else:
        sub = sorted(items, key=sort_key)
        heading = "📅 今日及超期待办" if args.today else STATUS_LABELS.get(args.status, args.status)
        lines = [f"{heading}（{len(sub)}）"] + [format_item_line(x, now) for x in sub]
        print("\n".join(lines))


def cmd_done(args, data_path: Path):
    data = load_store(data_path)
    now = now_cn()
    item = find_item(data, args.id)

    if item.get("repeat") and not args.stop:
        cur_dt = parse_dt(item["remind_at"]) if item.get("remind_at") else now
        nxt_dt = advance_repeat(cur_dt, item["repeat"], after=now)
        item["done_at"] = fmt_dt(now)
        item["updated_at"] = fmt_dt(now)
        item["remind_at"] = fmt_dt(nxt_dt)
        item["reminded"] = False
        item["status"] = "todo"
        save_store(data_path, data)
        if args.json:
            print(json.dumps(item, ensure_ascii=False))
            return
        print(f"✅ 已完成本次周期任务 #{item['id']}「{item['title']}」，下次提醒已顺延至 {item['remind_at']}。")
        return

    item["status"] = "done"
    item["done_at"] = fmt_dt(now)
    item["updated_at"] = fmt_dt(now)
    item["reminded"] = True
    save_store(data_path, data)
    if args.json:
        print(json.dumps(item, ensure_ascii=False))
        return
    print(f"✅ 已完成 #{item['id']}「{item['title']}」")


def cmd_status(args, data_path: Path):
    data = load_store(data_path)
    now = now_cn()
    item = find_item(data, args.id)
    item["status"] = args.new_status
    item["updated_at"] = fmt_dt(now)
    if args.new_status == "done":
        item["done_at"] = fmt_dt(now)
        item["reminded"] = True
    elif args.new_status == "todo":
        item["done_at"] = None
        if item.get("remind_at") and parse_dt(item["remind_at"]) > now:
            item["reminded"] = False
    save_store(data_path, data)
    if args.json:
        print(json.dumps(item, ensure_ascii=False))
        return
    print(f"已将 #{item['id']}「{item['title']}」状态更新为 [{STATUS_LABELS[args.new_status]}]")


def cmd_snooze(args, data_path: Path):
    data = load_store(data_path)
    now = now_cn()
    item = find_item(data, args.id)
    expr = args.until.strip()

    m = re.match(r"^\+?(\d+)\s*([mhdMHD])$", expr)
    if m:
        amount = int(m.group(1))
        unit = m.group(2).lower()
        delta = (
            timedelta(minutes=amount)
            if unit == "m"
            else (timedelta(hours=amount) if unit == "h" else timedelta(days=amount))
        )
        target_dt = now + delta
    else:
        target_dt = parse_dt(expr)

    item["remind_at"] = fmt_dt(target_dt)
    item["reminded"] = False
    item["status"] = "todo"
    item["updated_at"] = fmt_dt(now)
    save_store(data_path, data)
    if args.json:
        print(json.dumps(item, ensure_ascii=False))
        return
    print(f"⏰ 已将 #{item['id']}「{item['title']}」提醒调整为 {item['remind_at']}")


def cmd_update(args, data_path: Path):
    data = load_store(data_path)
    now = now_cn()
    item = find_item(data, args.id)

    if args.title is not None:
        item["title"] = args.title.strip()
    if args.priority is not None:
        item["priority"] = args.priority
    if args.note is not None:
        item["note"] = args.note.strip()
    if args.ref is not None:
        item["ref"] = args.ref.strip()
    if args.clear_remind:
        item["remind_at"] = None
        item["reminded"] = False
    elif args.remind is not None:
        item["remind_at"] = fmt_dt(parse_dt(args.remind))
        item["reminded"] = False
    if args.repeat is not None:
        item["repeat"] = None if args.repeat == "none" else args.repeat

    item["updated_at"] = fmt_dt(now)
    save_store(data_path, data)
    if args.json:
        print(json.dumps(item, ensure_ascii=False))
        return
    print(f"已更新 {format_item_line(item, now)}")


def cmd_weekly(args, data_path: Path):
    data = load_store(data_path)
    now = now_cn()
    cutoff = now - timedelta(days=args.days)

    done_recent = []
    overdue = []
    active_todo = []
    pending = []

    for item in data["items"]:
        st = item.get("status")
        if st == "done" and item.get("done_at"):
            try:
                if parse_dt(item["done_at"]) >= cutoff:
                    done_recent.append(item)
            except ValueError:
                pass
        elif st == "todo":
            active_todo.append(item)
            if item.get("remind_at"):
                try:
                    if parse_dt(item["remind_at"]) < now:
                        overdue.append(item)
                except ValueError:
                    pass
        elif st == "pending":
            pending.append(item)

    lines = [f"近 {args.days} 天待办复盘（已完成 {len(done_recent)} · 进行中 {len(active_todo)} · 超期 {len(overdue)} · 待定 {len(pending)}）"]
    if done_recent:
        lines.append("\n✅ 已完成：")
        for x in done_recent:
            lines.append(f"- #{x['id']} {x['title']}（{x.get('done_at', '')}）")
    if overdue:
        lines.append("\n⚠️ 超期未完成：")
        for x in overdue:
            lines.append(f"- {format_item_line(x, now)}")
    print("\n".join(lines))


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="OpenHub Private Todo CLI")
    parser.add_argument(
        "--data",
        default=str(DEFAULT_DATA_PATH),
        help="Path to private todos.json (default: tools/todos.json)",
    )
    parser.add_argument("--json", action="store_true", help="Output JSON")

    sub = parser.add_subparsers(dest="command", required=True)

    p_add = sub.add_parser("add", help="Add a new todo or pending item")
    p_add.add_argument("title", help="Todo title")
    p_add.add_argument("--status", choices=("todo", "pending"), default="todo")
    p_add.add_argument("--remind", default="", help="Reminder time: YYYY-MM-DD HH:MM")
    p_add.add_argument("--repeat", choices=("none",) + VALID_REPEATS, default="none")
    p_add.add_argument("--priority", choices=VALID_PRIORITIES, default="normal")
    p_add.add_argument("--note", default="")
    p_add.add_argument("--ref", default="", help="Related knowledge base path or URL")
    p_add.set_defaults(func=cmd_add)

    p_list = sub.add_parser("list", help="List todos")
    p_list.add_argument("--status", choices=("active", "all") + VALID_STATUSES, default="active")
    p_list.add_argument("--today", action="store_true", help="Only items due today or overdue")
    p_list.set_defaults(func=cmd_list)

    p_done = sub.add_parser("done", help="Mark todo as done (auto-advances repeating todos)")
    p_done.add_argument("id", type=int)
    p_done.add_argument("--stop", action="store_true", help="Permanently finish even if repeating")
    p_done.set_defaults(func=cmd_done)

    p_status = sub.add_parser("status", help="Change todo status")
    p_status.add_argument("id", type=int)
    p_status.add_argument("new_status", choices=VALID_STATUSES)
    p_status.set_defaults(func=cmd_status)

    p_snooze = sub.add_parser("snooze", help="Snooze or reschedule reminder (+30m, +2h, +1d, or YYYY-MM-DD HH:MM)")
    p_snooze.add_argument("id", type=int)
    p_snooze.add_argument("until")
    p_snooze.set_defaults(func=cmd_snooze)

    p_upd = sub.add_parser("update", help="Update fields on an existing todo")
    p_upd.add_argument("id", type=int)
    p_upd.add_argument("--title", default=None)
    p_upd.add_argument("--remind", default=None)
    p_upd.add_argument("--clear-remind", action="store_true")
    p_upd.add_argument("--repeat", choices=("none",) + VALID_REPEATS, default=None)
    p_upd.add_argument("--priority", choices=VALID_PRIORITIES, default=None)
    p_upd.add_argument("--note", default=None)
    p_upd.add_argument("--ref", default=None)
    p_upd.set_defaults(func=cmd_update)

    p_week = sub.add_parser("weekly", help="Summary for weekly report")
    p_week.add_argument("--days", type=int, default=7)
    p_week.set_defaults(func=cmd_weekly)

    return parser


def main():
    parser = build_parser()
    args = parser.parse_args()
    data_path = Path(args.data)
    if not data_path.is_absolute():
        data_path = REPO_ROOT / data_path
    args.func(args, data_path)


if __name__ == "__main__":
    main()
