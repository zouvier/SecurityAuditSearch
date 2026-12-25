"""One change log for the reviewed catalog and the last complete source snapshots."""
import re
from copy import deepcopy
from datetime import datetime, timezone
from .catalog import digest, locators, plain, require, validate
from .sources import ARTICLES, SHA, SOURCES, Backoff, Incomplete, report_url


def utc_now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def new_state():
    return {"schema": 1, "sources": {}, "records": {}, "events": [], "pending": []}


def path_key(path):
    # Unselected filenames (including unrelated papers) need not be republished.
    return digest(path)[:32]


def timestamp(value):
    return datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ")


def receipt(link):
    return digest({k: link[k] for k in ("source", "path", "revision", "blob", "verified")})


def evidence(row):
    return {receipt(link): link["blob"] for link in row["links"] + row.get("editions", [])}


def check_state(state, records, aligned=True):
    require(state.keys() == new_state().keys(), "Unknown snapshot fields")
    require(state["schema"] == 1 and set(state["sources"]) <= SOURCES.keys(), "Unknown snapshot format")
    for sid, snap in state["sources"].items():
        require({"attempt", "inventory"} <= snap.keys() <= {"attempt", "inventory", "success", "revision", "error"},
                "Unexpected observation fields")
        if "error" in snap:
            plain(snap["error"])
        attempt = timestamp(snap["attempt"])
        if snap.get("success"):
            require(timestamp(snap["success"]) <= attempt and SHA.fullmatch(snap["revision"]),
                    f"Bad snapshot for {sid}")
            require(snap["inventory"] and all(re.fullmatch("[a-f0-9]{32}", k) and SHA.fullmatch(v)
                    for k, v in snap["inventory"].items()), "Bad inventory")
        else:
            require(snap.get("error") and not snap["inventory"], "Missing success without failure")
    ids = set()
    for row in records:
        rid = row["id"]
        ids.add(rid)
        old = state["records"].get(rid)
        if old:
            require(set(old) == {"protocol", "firm", "added", "modified", "digest", "evidence"}
                    and re.fullmatch("[a-f0-9]{64}", old["digest"])
                    and timestamp(old["added"]) <= timestamp(old["modified"]), "Bad record history")
            require(old["protocol"] == row["protocol"] and old["firm"] == row["firm"],
                    "Stable ID reused for a different protocol or firm")
        if aligned:
            require(old and old["digest"] == digest(row) and old["evidence"] == evidence(row),
                    f"Run refresh to reconcile {rid}")
    require(state["records"].keys() <= ids, "Do not delete tracked IDs when upstream links disappear")
    if aligned:
        require(state["sources"].keys() == SOURCES.keys(), "Refresh all sources before building")
    require(isinstance(state["pending"], list) and isinstance(state["events"], list), "Expected lists")
    candidates = set()
    for item in state["pending"]:
        require(set(item) == {"source", "path", "blob", "seen", "revision"}
                and SOURCES[item["source"]].allows(item["path"]) and SHA.fullmatch(item["blob"])
                and SHA.fullmatch(item["revision"]), "Bad candidate")
        timestamp(item["seen"])
        pair = item["source"], item["path"]
        require(pair not in candidates and state["sources"][pair[0]]["inventory"].get(path_key(pair[1]))
                == item["blob"], "Outdated or duplicate candidate")
        candidates.add(pair)
    for item in state["events"]:
        timestamp(item["at"])
        kind = item["kind"]
        fields = {"at", "kind"}
        if kind in ("added", "updated"):
            fields.update(("record", "before", "after"))
            for key in ("before", "after"):
                require((key == "before" and kind == "added" and item[key] is None)
                        or re.fullmatch("[a-f0-9]{64}", item[key]), "Bad record digest")
        elif kind in ("removed", "restored", "changed"):
            fields.update(("record", "source", "before", "after", "path", "revision"))
            report_url(item["source"], item["revision"], item["path"])
            for key in ("before", "after"):
                require(item[key] is None or SHA.fullmatch(item[key]), "Bad link history")
        elif kind in ("failure", "recovered"):
            fields.add("source")
            if kind == "failure":
                fields.add("reason")
                plain(item["reason"])
        else:
            raise ValueError("Bad event type")
        require(set(item) == fields, "Unexpected event fields")
        require("source" not in item or item["source"] in SOURCES, "Bad source in history")
        require("record" not in item or item["record"] in ids, "Orphan event")
    return state


def refresh(records, previous, keys, read, clock=utc_now):
    validate(records)
    check_state(previous, records, aligned=False)
    state = deepcopy(previous)
    events = state["events"]
    pending = {(p["source"], p["path"]): p for p in state["pending"]}
    is_seed = not previous["records"]
    stopped = False
    for key in dict.fromkeys(keys):
        require(key in SOURCES, "Unknown source")
        old = state["sources"].get(key, {"inventory": {}})
        before = old["inventory"]
        tracked = locators(records, key)
        try:
            if stopped:
                raise Backoff("Skipped during backoff")
            revision, files = read(key)
            if len(files) * 2 < len(before):
                raise Incomplete("Inventory shrank by more than half")
            after = {path_key(path): identity for path, identity in files.items()}
            require(len(after) == len(files), "Path ID conflict")
        except Incomplete as exc:
            stopped = stopped or isinstance(exc, Backoff)
            now = clock()
            if str(exc) != old.get("error"):
                events.append({"at": now, "kind": "failure", "source": key, "reason": str(exc)})
            state["sources"][key] = {**old, "attempt": now, "error": str(exc)}
            continue

        now = clock()
        if old.get("error"):
            events.append({"at": now, "kind": "recovered", "source": key})
        state["sources"][key] = {"attempt": now, "success": now, "revision": revision,
                                 "inventory": dict(sorted(after.items()))}
        for path, (rid, link) in tracked.items():
            prior = before.get(path_key(path))
            current = files.get(path)
            if before and rid in previous["records"] and prior != current:
                kind = "removed" if not current else ("restored" if not prior else "changed")
                events.append({"at": now, "kind": kind, "source": key, "record": rid,
                               "path": path, "before": prior, "after": current, "revision": revision})
        for source, path in list(pending):
            if source == key and (path not in files or path in tracked):
                del pending[(source, path)]
        # Discovery starts after the baseline. Never promote from filenames alone.
        if before:
            for path, blob in files.items():
                if path not in tracked and before.get(path_key(path)) != blob:
                    pending[(key, path)] = {"source": key, "path": path, "blob": blob,
                                           "seen": now, "revision": revision}

    state["pending"] = [pending[k] for k in sorted(pending)]
    for row in records:
        rid = row["id"]
        old = state["records"].get(rid)
        fingerprint = digest(row)
        if old and old["digest"] == fingerprint:
            continue
        proofs = evidence(row)
        prior_evidence = old["evidence"] if old else {}
        require(set(prior_evidence.values()) <= set(proofs.values()),
                f"Preserve superseded PDFs in editions for {rid}")
        for link in row["links"] + row.get("editions", []):
            if receipt(link) in prior_evidence:
                continue
            snap = state["sources"].get(link["source"], {})
            require(not snap.get("error") and snap.get("revision") == link["revision"]
                    and snap.get("inventory", {}).get(path_key(link["path"])) == link["blob"],
                    f"New or edited evidence not confirmed by last complete tree: {rid}")
        now = clock()
        state["records"][rid] = {"digest": fingerprint, "evidence": proofs, "protocol": row["protocol"], "firm": row["firm"],
                                 "added": old["added"] if old else now, "modified": now}
        if not is_seed:
            events.append({"at": now, "kind": "updated" if old else "added", "record": rid,
                           "before": old["digest"] if old else None, "after": fingerprint})
    return check_state(state, records)


def project(records, state):
    """Construct the public view. Keep inventory and unreviewed candidate URLs offline."""
    validate(records)
    check_state(state, records)
    sources = []
    for key, src in SOURCES.items():
        snap = state["sources"][key]
        sources.append({"id": key, "name": src.name, "repo": src.repo, "kind": src.kind,
                        "url": src.index, "attempt": snap["attempt"], "success": snap.get("success"),
                        "revision": snap.get("revision"), "error": snap.get("error"),
                        "pending": sum(p["source"] == key for p in state["pending"])})

    tracked = {key: locators(records, key) for key in SOURCES}

    def expose(link):
        snap = state["sources"][link["source"]]
        observed = snap["inventory"].get(path_key(link["path"]))
        status = "current" if link["blob"] == observed else "changed" if observed else "removed"
        if not snap.get("success"):
            status = "unknown"
        if "date" in link and tracked[link["source"]][link["path"]][1]["blob"] != link["blob"]:
            status = "archived"
        return {**link, "url": report_url(link["source"], link["revision"], link["path"]),
                "status": status, "observed": observed, "checked": snap.get("success"),
                "stale": bool(snap.get("error"))}

    output = []
    for raw in records:
        row = deepcopy(raw)
        row["links"] = [expose(link) for link in raw["links"]]
        row["editions"] = [expose(link) for link in raw.get("editions", [])]
        if "article" in row:
            row["article"] = ARTICLES[row["article"]]
        meta = state["records"][row["id"]]
        row["confidence"] = {
            "artifact": "Matching copies" if len(row["links"]) > 1 else "Verified PDF",
            "date": {"repository": "Repository label only", "index": "Index label only",
                     "completion": "Documented completion", "publication": "Documented publication",
                     "report": "Dated report"}[row["dateKind"]],
        }
        row["added"] = meta["added"]
        row["modified"] = meta["modified"]
        output.append(row)
    return {"schema": 1, "sources": sources, "reports": output, "events": list(reversed(state["events"]))}
