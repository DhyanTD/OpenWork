#!/usr/bin/python3
"""Local test fixture. Never contacts a network or the user's OZT data."""
import json
import os
import pathlib
import sys
import time

root = pathlib.Path(os.environ["OZT_DATA_DIR"])
root.mkdir(parents=True, exist_ok=True)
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
    print('{"authenticated":true}')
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
