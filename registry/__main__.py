"""Manual, serial, no-token registry maintenance."""
import argparse
from contextlib import contextmanager
from datetime import datetime, timezone, timedelta
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile

from .catalog import validate
from .review import review, reviewed_view
from .sources import Incomplete, Reader, SOURCES, verify_pdf
from .tracker import check_state, new_state, path_key, project, refresh, timestamp, utc_now

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
HISTORY = DATA / "history.json"


def load(path):
    def unique(items):
        if len(dict(items)) != len(items):
            raise ValueError("Duplicate JSON key")
        return dict(items)
    return json.loads(path.read_text(encoding="utf8"), object_pairs_hook=unique)


def atomic_save(path, payload):
    tmp = tempfile.NamedTemporaryFile(mode="w", encoding="utf8", dir=path.parent, delete=False)
    try:
        with tmp:
            json.dump(payload, tmp, indent=2, ensure_ascii=False)
            tmp.write("\n")
            tmp.flush()
            os.fsync(tmp.fileno())
        os.replace(tmp.name, path)
    finally:
        Path(tmp.name).unlink(missing_ok=True)


@contextmanager
def maintenance_lock():
    lock = ROOT / ".registry.lock"
    try:
        fd = os.open(lock, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    except FileExistsError:
        raise ValueError("Another registry command has the maintenance lock") from None
    try:
        with os.fdopen(fd, "w") as stream:
            stream.write(str(os.getpid()))
        yield
    finally:
        lock.unlink()


def build(view):
    # The staging directory is wholly generated. No .git, intake notes, or preferences.
    destination = ROOT / "dist"
    if destination.is_symlink():
        raise ValueError("Refusing a symlinked output")
    web = ROOT / "web"
    if web.is_symlink() or any(item.is_symlink() for item in web.rglob("*")):
        raise ValueError("Refusing symlink in static assets")
    with tempfile.TemporaryDirectory(dir=ROOT) as stage:
        folder = Path(stage) / "dist"
        folder.mkdir()
        for item in web.rglob("*"):
            relative = item.relative_to(web)
            if not item.is_file() or any(p.startswith(".") for p in relative.parts):
                continue
            allowed = (relative.as_posix() == "index.html"
                       or relative.parent == Path(".") and item.suffix in (".css", ".js")
                       or relative.parts[0] == "assets" and item.suffix in (".svg", ".woff2")
                       or relative.parent.as_posix() == "assets/licenses" and item.suffix == ".txt")
            if not allowed:
                raise ValueError(f"Unexpected file in web directory: {relative}")
            (folder / relative).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(item, folder / relative)
        if not (folder / "index.html").is_file():
            raise ValueError("Missing entry point")
        (folder / "registry.json").write_text(json.dumps(view, ensure_ascii=False, separators=(",", ":")),
                                               encoding="utf8")
        previous = Path(stage) / "previous"
        if destination.exists():
            destination.rename(previous)
        try:
            folder.rename(destination)
        except OSError:
            if previous.exists():
                previous.rename(destination)
            raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("refresh", "check", "build", "queue", "verify"))
    parser.add_argument("--path", help="Verify a single PDF from the latest complete inventory")
    parser.add_argument("--source", action="append", choices=list(SOURCES), help="Refresh a subset")
    parser.add_argument("--dry-run", action="store_true", help="Check without saving")
    args = parser.parse_args()
    if args.action == "verify":
        if args.dry_run or len(args.source or []) != 1 or not args.path:
            parser.error("Use verify --source NAME --path REPOSITORY_PATH")
    elif args.path is not None or args.action != "refresh" and (args.dry_run or args.source):
        parser.error("Options apply only to refresh or verify")
    if args.action in ("refresh", "verify", "build"):
        with maintenance_lock():
            return run(args)
    return run(args)


def run(args):
    rows = validate(load(DATA / "reports.json"))
    if args.action == "refresh" and not HISTORY.exists():
        if args.source:
            raise ValueError("Initialize with all sources")
        state = new_state()
    else:
        state = load(HISTORY)
    if args.action == "verify":
        check_state(state, rows, aligned=False)
        source = args.source[0]
        snap = state["sources"][source]
        blob = snap["inventory"].get(path_key(args.path))
        if snap.get("error") or not blob:
            raise ValueError("Path absent or source stale. Refresh before verification")
        result = verify_pdf(source, snap["revision"], args.path, blob)
        print(json.dumps({**result, "source": source, "path": args.path,
                          "revision": snap["revision"], "verified": utc_now()[:10]}, indent=2))
        return 0
    failed = False
    if args.action == "refresh":
        now = datetime.now(timezone.utc).replace(tzinfo=None)
        keys = []
        for key in dict.fromkeys(args.source or SOURCES):
            prior = state["sources"].get(key)
            if prior:
                wait = timedelta(hours=1) if prior.get("error") else timedelta(minutes=10)
                if now - timestamp(prior["attempt"]) < wait:
                    print(f"{key} · using recent observation during cooldown")
                    continue
            keys.append(key)
        state = refresh(rows, state, keys, Reader())
    # Validate the public projection and review ledger before saving any observations.
    queue, summary = review(rows, state, load(DATA / "holds.json"))
    view = reviewed_view(project(rows, state), queue, summary)
    if args.action == "refresh":
        if not args.dry_run:
            atomic_save(HISTORY, state)
        for key, src in state["sources"].items():
            print(f"{key} · {src.get('error') or src['success']} · {len(src['inventory'])} eligible paths")
            failed |= bool(src.get("error"))
        print("Dry run only" if args.dry_run else "Saved observations")
    if args.action == "build":
        build(view)
    if args.action == "queue":
        candidates = list(queue)
        for row in view["reports"]:
            for link in row["links"] + row["editions"]:
                if link["status"] == "changed":
                    snap = state["sources"][link["source"]]
                    candidates.append({"reason": "replacement", "record": row["id"],
                                       "source": link["source"], "path": link["path"],
                                       "revision": snap["revision"], "blob": link["observed"]})
        print(json.dumps(candidates, indent=2, ensure_ascii=False))
        return 0
    anomalies = 0
    for row in view["reports"]:
        for link in row["links"] + row["editions"]:
            if link["status"] not in ("current", "archived"):
                print(f"{row['id']} · {link['source']} · {link['status']} · {link['observed']}")
                anomalies += 1
    print(f"{len(rows)} reports · {len(set(r['protocol'] for r in rows))} protocols · "
          f"{len(set(r['firm'] for r in rows))} firms · {len(SOURCES)} sources · "
          f"{len(queue)} candidates · {sum(h['count'] for h in summary)} held · {anomalies} link changes")
    if failed:
        return 2
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (KeyError, OSError, ValueError, TypeError, Incomplete) as err:
        sys.exit(f"Registry error: {err}")
