"""Outbound policy and complete Git tree reads. No visitor-controlled requests."""
from dataclasses import dataclass
import hashlib
import http.client
import json
import re
import time
from urllib.parse import quote

MAX_BYTES = 4 * 1024 * 1024
MAX_PDF = 11_000_000
AGENT = "SecurityAuditSearch/2.0 (+https://github.com/zouvier/SecurityAuditSearch)"
MAX_ENTRIES = 15000
MAX_REQUESTS = 15
GAP = 1.5
SHA = re.compile(r"[0-9a-f]{40}")
UNSAFE = re.compile(r"[\x00-\x1f\x7f-\x9f\\?#%:<>\u200b-\u200f\u202a-\u202e\u2066-\u2069]")
EXCLUDE = re.compile(r"draft|white.?paper|deployment verification|letter.?of.?attestation|post.?mortem|bounty|technical.paper|slides|presentation", re.I)


@dataclass(frozen=True)
class Source:
    name: str
    repo: str
    branch: str = "main"
    folder: str = "audits/"
    kind: str = "Protocol"

    @property
    def index(self):
        suffix = "/tree/" + self.branch + "/" + self.folder.rstrip("/") if self.folder else ""
        return "https://github.com/" + self.repo + suffix

    def allows(self, path):
        return (isinstance(path, str) and len(path) <= 350 and path.startswith(self.folder)
                and path.lower().endswith(".pdf") and not UNSAFE.search(path)
                and not EXCLUDE.search(path)
                and all(part.strip() == part and part not in ("", ".", "..")
                        for part in path.split("/")))


SOURCES = {
    "tob": Source("Trail of Bits", "trailofbits/publications", "master", "reviews/", "Auditor"),
    "zellic": Source("Zellic", "Zellic/publications", "master", "", "Auditor"),
    "mix": Source("MixBytes", "mixbytes/audits_public", "master", "", "Auditor"),
    "lido": Source("Lido", "lidofinance/audits", "main", ""),
    "uniswap": Source("Uniswap v4 Core", "Uniswap/v4-core", "main", "docs/security/audits/"),
    "periphery": Source("Uniswap v4 Periphery", "Uniswap/v4-periphery"),
    "v3": Source("Uniswap v3 Core", "Uniswap/v3-core"),
    "aave": Source("Aave v3", "aave-dao/aave-v3-origin"),
    "v4": Source("Aave v4", "aave/aave-v4"),
    "morpho": Source("Morpho Blue", "morpho-org/morpho-blue"),
    "vaults": Source("Morpho Vaults v2", "morpho-org/vault-v2"),
}

# Secondary reading only. These URLs are never fetched by the refresher.
ARTICLES = {
    "uni-core": "https://www.openzeppelin.com/news/uniswap-v4-core-audit",
    "uni-router": "https://www.openzeppelin.com/news/uniswap-v4-periphery-and-universal-router-audit",
}


def report_url(source, revision, path):
    if source not in SOURCES or not SOURCES[source].allows(path) or not isinstance(revision, str) or not SHA.fullmatch(revision):
        raise ValueError("Unapproved report location")
    return f"https://github.com/{SOURCES[source].repo}/blob/{revision}/{quote(path, safe='/')}"


class Incomplete(Exception):
    """Safe, fixed messages only. A failed read is never treated as an empty tree."""


class Backoff(Incomplete):
    pass


def parse_tree(key, data):
    if not isinstance(data, dict) or data.get("truncated") is not False:
        raise Incomplete("Incomplete tree")
    tree = data.get("tree")
    revision = data.get("sha")
    if (not isinstance(tree, list) or not 0 < len(tree) <= MAX_ENTRIES
            or not isinstance(revision, str) or not SHA.fullmatch(revision)):
        raise Incomplete("Invalid tree")
    files = {}
    seen = set()
    for entry in tree:
        if not isinstance(entry, dict):
            raise Incomplete("Malformed entry")
        path = entry.get("path")
        digest = entry.get("sha")
        if (not isinstance(path, str) or not path or path in seen
                or entry.get("type") not in ("tree", "blob", "commit")
                or not isinstance(digest, str) or not SHA.fullmatch(digest)):
            raise Incomplete("Malformed or duplicate entry")
        seen.add(path)
        if not SOURCES[key].allows(path):
            continue
        if (entry["type"] != "blob" or entry.get("mode") not in ("100644", "100755")
                or not isinstance(entry.get("size"), int) or entry["size"] < 100):
            raise Incomplete("Unexpected report entry")
        files[path] = digest
    if not files:
        raise Incomplete("No matching files")
    return revision, files


def bounded_read(response, started, limit):
    body = bytearray()
    while len(body) <= limit:
        if time.monotonic() - started > 25:
            raise Incomplete("Read timed out")
        chunk = response.read1(min(65536, limit + 1 - len(body)))
        if not chunk:
            break
        body.extend(chunk)
    if len(body) > limit:
        raise Incomplete("Response too large")
    if response.length not in (0, None):
        raise Incomplete("Incomplete body")
    return body


def check_response(response):
    if response.status in (403, 429) or response.getheader("Retry-After"):
        raise Backoff("Access or rate limit")
    if response.status != 200:
        raise Incomplete(f"HTTP {response.status}")


def verify_pdf(source, revision, path, expected):
    """Verify a single reviewed file in memory. Never parse or save the PDF."""
    url = report_url(source, revision, path)
    if not SHA.fullmatch(expected):
        raise ValueError("Invalid expected blob")
    conn = http.client.HTTPSConnection("raw.githubusercontent.com", timeout=12)
    started = time.monotonic()
    try:
        location = f"/{SOURCES[source].repo}/{revision}/{quote(path, safe='/')}"
        conn.request("GET", location, headers={"User-Agent": AGENT, "Accept-Encoding": "identity"})
        response = conn.getresponse()
        check_response(response)
        if response.headers.get_content_type() not in ("application/pdf", "application/octet-stream"):
            raise Incomplete("Unexpected content type")
        content = bounded_read(response, started, MAX_PDF)
        if len(content) < 100 or not content.startswith(b"%PDF-"):
            raise Incomplete("Expected a PDF")
        # This is Git's file identifier, used only to compare contents with the repository.
        blob = hashlib.sha1(f"blob {len(content)}\0".encode() + content).hexdigest()
        if blob != expected:
            raise Incomplete("PDF differs from the complete tree")
        return {"url": url, "blob": blob, "bytes": len(content)}
    except (OSError, http.client.HTTPException) as exc:
        raise Incomplete("Network error") from exc
    finally:
        conn.close()


class Reader:
    """One fixed HTTPS GET per source. http.client follows no redirects or proxy env."""

    def __init__(self):
        self.requests = 0
        self.next_request = 0
        self.limited = False

    def __call__(self, key):
        source = SOURCES[key]
        if self.limited or self.requests >= MAX_REQUESTS:
            raise Backoff("Request budget reached")
        delay = self.next_request - time.monotonic()
        if delay > 0:
            time.sleep(delay)
        self.requests += 1
        path = f"/repos/{source.repo}/git/trees/{source.branch}?recursive=1"
        conn = http.client.HTTPSConnection("api.github.com", timeout=12)
        started = time.monotonic()
        try:
            conn.request("GET", path, headers={
                "User-Agent": AGENT,
                "Accept": "application/vnd.github+json", "Accept-Encoding": "identity",
            })
            response = conn.getresponse()
            if response.getheader("X-RateLimit-Remaining") == "0":
                self.limited = True
            check_response(response)
            if response.headers.get_content_type() != "application/json":
                raise Incomplete("Unexpected content type")
            body = bounded_read(response, started, MAX_BYTES)
            return parse_tree(key, json.loads(body))
        except (OSError, ValueError, RecursionError, http.client.HTTPException) as exc:
            raise Incomplete("Network or decode error") from exc
        finally:
            self.next_request = time.monotonic() + GAP
            conn.close()
