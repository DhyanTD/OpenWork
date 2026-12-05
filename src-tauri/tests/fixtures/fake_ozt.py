#!/usr/bin/python3
"""Local test fixture. Never contacts a network or the user's OZT data."""
import json
import os
import pathlib
import sys
import time

root = pathlib.Path(os.environ["OZT_DATA_DIR"])
root.mkdir(parents=True, exist_ok=True)
assert sys.argv[1:3] == ["--json", "--no-input"]
args = sys.argv[3:]
mode_file = pathlib.Path(__file__).with_name("fake-mode")
mode = mode_file.read_text() if mode_file.exists() else "success"
queue_file = root / "queue.json"
queue = json.loads(queue_file.read_text()) if queue_file.exists() else []
if args == ["--version"]:
    print("0.1.0")
elif args == ["time", "add", "--help"]:
    print("Usage: ozt time add --duration --general --date --billing --notes")
elif args and args[0] == "init":
    config = {"portalId": args[args.index("--portal") + 1], "projectId": args[args.index("--project") + 1]}
    (root / "config.json").write_text(json.dumps(config))
    print(json.dumps(config))
elif args == ["config", "get"]:
    print((root / "config.json").read_text())
elif args == ["auth", "status"]:
    if mode == "slow":
        pathlib.Path(__file__).with_name("slow-started").write_text("ready")
        time.sleep(1.5)
    print(json.dumps({"authenticated": mode != "signed-out"}))
elif args == ["task", "list"]:
    if mode in {"signed-out", "task-read-failure"}:
        print('{"error":"private fixture detail"}')
        sys.exit(1)
    tasks = [
        {
            "id": str(123456789012345678900 + index),
            "name": f"Warehouse task {index + 1}",
            "key": f"OPS-T{index + 1}",
            "status": {"name": "Open"},
            "project": {"id": "9", "name": "Warehouse operations"},
            "due_date": "2027-01-08",
            "description": "private fixture detail",
        }
        for index in range(120)
    ]
    if mode == "malformed-task-list":
        tasks[-1]["id"] = 123456789012345678999
    if mode == "wrong-project":
        tasks[-1]["project"]["id"] = "11"
    print(json.dumps(tasks if mode != "wrapped-task-list" else {"tasks": tasks}))
elif args == ["auth", "login"]:
    print('{"verificationUrl":"https://accounts.zoho.com/device","userCode":"TEST"}', flush=True)
    print('{"authenticated":true}', flush=True)
elif args == ["time", "list"]:
    print(json.dumps(queue))
elif args[:2] == ["time", "add"]:
    notes = next(a[len("--notes="):] for a in args if a.startswith("--notes="))
    record = {"id": str(len(queue) + 1), "state": "pending", "notes": notes}
    queue.append(record)
    queue_file.write_text(json.dumps(queue))
    print(json.dumps(record))
elif args == ["time", "sync"]:
    count_file = root / "sync-count.txt"
    count_file.write_text(str((int(count_file.read_text()) if count_file.exists() else 0) + 1))
    if mode != "uncertain":
        for record in queue:
            record.update(state="submitted", zohoId="remote-" + record["id"])
    queue_file.write_text(json.dumps(queue))
    print(json.dumps(queue))
else:
    print('{"error":"Unsupported fake command"}')
    sys.exit(1)
