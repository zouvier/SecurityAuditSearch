"""Human decisions are bound to an exact path and file ID, never to future versions."""
from collections import Counter

from .catalog import plain, require, valid_date
from .sources import SHA, report_url
from .tracker import path_key

REASONS = {
    "conflict": "Conflicting document metadata",
    "draft": "Draft marking or unclear final status",
    "date": "Report date unconfirmed",
    "edition": "Relationship to another review unclear",
    "automated": "Automated assessment only",
    "other": "Outside the selected audit scope",
    "duplicate": "Possible duplicate awaiting confirmation",
}


def review(records, state, decisions):
    require(isinstance(decisions, list), "Expected an array of review decisions")
    known = {l["blob"]: row["id"] for row in records for l in row["links"] + row.get("editions", [])}
    seen, active, counts = set(), set(), Counter()
    for item in decisions:
        require(set(item) == {"source", "path", "blob", "revision", "verified", "reason", "note"},
                "Unknown hold fields")
        key, path, blob = item["source"], item["path"], item["blob"]
        report_url(key, item["revision"], path)
        valid_date(item["verified"], False)
        plain(item["note"], 360)
        require(SHA.fullmatch(blob) and item["reason"] in REASONS, "Invalid hold")
        identity = (key, path, blob)
        require(identity not in seen, "Duplicate hold")
        seen.add(identity)
        # A later change to the same filename needs a fresh decision.
        if state["sources"][key]["inventory"].get(path_key(path)) == blob:
            require(blob not in known, "Resolve a hold before promoting the report or its aliases")
            active.add(identity)
            counts[item["reason"]] += 1
    queue = []
    for item in state["pending"]:
        source, path, blob = item["source"], item["path"], item["blob"]
        if (source, path, blob) in active:
            continue
        candidate = {**item, "reason": "unreviewed", "revision": state["sources"][source]["revision"]}
        if blob in known:
            candidate["matches"] = known[blob]
        queue.append(candidate)
    summary = [{"label": REASONS[k], "count": v} for k, v in sorted(counts.items())]
    return queue, summary


def reviewed_view(view, queue, summary):
    """Only totals cross the build boundary. Unreviewed locators stay out of the Site."""
    counts = Counter(p["source"] for p in queue)
    for source in view["sources"]:
        source["pending"] = counts[source["id"]]
    view["held"] = summary
    return view
