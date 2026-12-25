"""Validate the human-curated engagement manifest. Reject ambiguity at build time."""
import hashlib
import json
import re
from datetime import date, datetime, timezone

from .sources import ARTICLES, SHA, report_url

DATE_KINDS = {"report", "index", "repository", "completion", "publication"}
ID = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
REF = re.compile(r"[0-9a-f]{7,40}")
REQUIRED = {"id", "protocol", "firm", "title", "scope", "date", "dateKind", "networks",
            "refs", "links", "evidence", "kind"}
OPTIONAL = {"version", "published", "start", "end", "article", "note", "editions", "indexLine"}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(obj):
    return hashlib.sha256(json.dumps(obj, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def valid_date(value, month=True):
    require(isinstance(value, str) and re.fullmatch(r"\d{4}-\d\d(?:-\d\d)?", value), "Expected ISO date")
    if len(value) == 7:
        require(month, "Day required")
        value += "-01"
    day = date.fromisoformat(value)
    require(date(2009, 1, 1) <= day <= datetime.now(timezone.utc).date(), "Date out of range")
    return day


def plain(value, limit=100):
    require(isinstance(value, str) and 0 < len(value) <= limit and value.strip() == value
            and not re.search(r"[\x00-\x1f\x7f-\x9f<>\u202a-\u202e\u2066-\u2069]", value),
            "Invalid or unsafe text")


def validate(records):
    require(isinstance(records, list) and 0 < len(records) <= 5000, "Empty or oversized registry")
    ids, blobs, paths, identities = set(), set(), {}, set()
    targets = set()
    for row in records:
        require(isinstance(row, dict) and REQUIRED <= row.keys() <= REQUIRED | OPTIONAL,
                "Missing or unknown report field")
        name = row["id"]
        plain(name, 120)
        require(ID.fullmatch(name) and name not in ids, f"Invalid or duplicate ID {name}")
        ids.add(name)
        for k in ("firm", "protocol", "title", "version"):
            if k in row:
                plain(row[k])
        identity = (row["protocol"].casefold(), row["firm"].casefold(), row["title"].casefold(),
                    row["date"], row.get("version"))
        require(identity not in identities, f"Review potential duplicate {name}")
        identities.add(identity)
        for k in ("note", "evidence"):
            if k in row:
                plain(row[k], 420)
        require(row["kind"] in ("Audit", "Diff review", "Re-audit", "Summary"), f"Invalid kind {name}")
        require(row["dateKind"] in DATE_KINDS, f"Invalid date basis {name}")
        valid_date(row["date"])
        if "published" in row:
            valid_date(row["published"])
        if "start" in row or "end" in row:
            require(valid_date(row.get("start"), False) <= valid_date(row.get("end"), False),
                    f"Reversed period {name}")
        if "article" in row:
            require(row["article"] in ARTICLES and "published" in row, f"Unknown article {name}")
        for k in ("scope", "networks"):
            items = row[k]
            require(isinstance(items, list) and len(items) <= 30 and (k != "scope" or items),
                    f"Invalid {k} in {name}")
            for item in items:
                plain(item)
            require(len(set(items)) == len(items), f"Duplicate {k} in {name}")
        require(isinstance(row["refs"], list) and len(row["refs"]) <= 50, "Invalid references")
        if "indexLine" in row:
            require(type(row["indexLine"]) is int and 0 < row["indexLine"] <= 100000, "Bad index line")
        for item in row["refs"]:
            require(isinstance(item, dict) and {"label", "sha"} <= item.keys()
                    and REF.fullmatch(item["sha"]), f"Bad code ref {name}")
            plain(item["label"])
            citation = item.keys() - {"label", "sha"}
            if citation == {"page"}:
                require(type(item["page"]) is int and 0 < item["page"] <= 10000, "Bad PDF page")
            elif citation == {"line"}:
                require("indexLine" in row and type(item["line"]) is int and 0 < item["line"] <= 100000,
                        "Bad code index line")
            else:
                require(citation == {"publication"} and item["publication"] is True and "article" in row,
                        f"Code reference needs a citation for {name}")
        links = row["links"]
        editions = row.get("editions", [])
        require(isinstance(links, list) and 0 < len(links) <= 15 and isinstance(editions, list), "Bad links")
        if "indexLine" in row:
            require(links[0]["source"] in ("lido", "mix"), "Index line requires a reviewed README")
        for pos, link in enumerate(links + editions):
            old = pos >= len(links)
            fields = {"source", "path", "blob", "revision", "verified"}
            require(set(link) == (fields | {"date"} if old else fields), "Invalid evidence fields")
            if old:
                require(valid_date(link["date"]) <= valid_date(row["date"]), "Later edition in history")
            valid_date(link["verified"], False)
            report_url(link["source"], link["revision"], link["path"])
            key = link["source"], link["path"]
            # An earlier edition can have the same path on a different Git revision.
            target = key + (link["revision"],)
            require(target not in targets and (key not in paths or old and paths[key] == name),
                    f"Duplicate path {name}")
            paths[key] = name
            targets.add(target)
            require(SHA.fullmatch(link["blob"]) and link["blob"] not in blobs, f"Duplicate PDF {name}")
            if pos and not old:
                require(link["blob"] == links[0]["blob"], f"Nonidentical aliases on {name}")
        # Aliases are the same reviewed bytes. An earlier edition has its own hash.
        hashes = [links[0]["blob"]] + [v["blob"] for v in editions]
        require(len(set(hashes)) == len(hashes), f"Repeated edition {name}")
        blobs.update(hashes)
    return records


def locators(records, source):
    return {link["path"]: (row["id"], link) for row in records
            for link in reversed(row["links"] + row.get("editions", [])) if link["source"] == source}
