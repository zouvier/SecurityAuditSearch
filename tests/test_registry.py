"""Offline acceptance checks for the released snapshot, reader and state transitions."""
from copy import deepcopy
from email.message import Message
from hashlib import sha1
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch
from urllib.parse import urlsplit

from registry import __main__ as cli
from registry.catalog import digest, validate
from registry.review import review, reviewed_view
from registry.sources import (Backoff, Incomplete, MAX_BYTES, MAX_REQUESTS, Reader, SOURCES,
                              parse_tree, report_url, verify_pdf)
from registry.tracker import check_state, new_state, path_key, project, refresh

ROWS = cli.load(cli.DATA / "reports.json")
HISTORY = cli.load(cli.HISTORY)
NOW = "2026-12-25T23:00:00Z"
REVISION = "a" * 40
BLOB = "b" * 40
PDF = "public/Review (2).pdf"


def tree(**overrides):
    data = {"truncated": False, "sha": REVISION,
            "tree": [{"type": "blob", "mode": "100644", "path": PDF, "size": 400, "sha": BLOB}]}
    return {**data, **overrides}


class SnapshotTests(unittest.TestCase):
    def setUp(self):
        self.item = deepcopy(ROWS[0])

    def test_published_view_is_offline_and_has_pinned_public_citations(self):
        view = project(ROWS, HISTORY)
        self.assertNotIn("pending", view)
        self.assertNotIn("inventory", json.dumps(view["sources"]))
        self.assertEqual(len(ROWS), len(view["reports"]))
        self.assertEqual({src["id"] for src in view["sources"]}, set(SOURCES))
        for row in view["reports"]:
            self.assertTrue(row["confidence"]["artifact"])
            self.assertNotIn("findings", row)
            for link in row["links"] + row["editions"]:
                parsed = urlsplit(link["url"])
                self.assertEqual((parsed.scheme, parsed.netloc), ("https", "github.com"))
                self.assertIn("/blob/" + link["revision"] + "/", parsed.path)
                self.assertFalse(parsed.query or parsed.fragment)
                self.assertTrue(link["checked"])
        self.assertEqual(view, project(ROWS, HISTORY))

    def test_regression_aliases_and_shared_code(self):
        easy = next(r for r in ROWS if r["id"] == "lido-rmc-easy-track-mixbytes-2025-05-13")
        self.assertEqual({link["source"] for link in easy["links"]}, {"lido", "mix"})
        self.assertEqual(len({link["blob"] for link in easy["links"]}), 1)
        refs = [r for r in ROWS if r["protocol"] == "Lido" and
                any(ref["sha"].startswith("3e0f1ae") for ref in r["refs"])]
        self.assertTrue({"OpenZeppelin", "Certora"} <= {r["firm"] for r in refs})
        self.assertGreaterEqual(len({r["id"] for r in refs}), 2)

    def test_duplicate_file_under_new_path_is_not_an_engagement(self):
        item = deepcopy(self.item)
        item.update(id="other", title="Renamed elsewhere")
        item["links"][0]["path"] = PDF
        with self.assertRaisesRegex(ValueError, "Duplicate PDF"):
            validate([self.item, item])

    def test_different_bytes_cannot_be_aliases(self):
        self.item["links"].append(dict(self.item["links"][0], path=PDF, blob=BLOB))
        with self.assertRaisesRegex(ValueError, "Nonidentical"):
            validate([self.item])

    def test_rejects_unknown_fields_markup_unreviewed_types_and_invalid_dates(self):
        for values in [{"title": "<img>"}, {"date": "2023-02-29"}, {"kind": "Bounty"},
                       {"kind": "Postmortem"}, {"kind": "Announcement"}, {"id": "../bad"},
                       {"refs": [{"label": "Code", "sha": "abc"}]}, {"article": "https://bad.invalid"},
                       {"unreviewed": True}, {"firm": "text\u202e"}, {"scope": []},
                       {"start": "2024-01-20", "end": "2024-01-19"}, {"end": "2022-02-01", "start": None}]:
            with self.subTest(values=values), self.assertRaises(ValueError):
                validate([dict(self.item, **values)])

    def test_invalid_state_and_unreconciled_edits_block_release(self):
        for mutate in [
            lambda s: s.update({"other": True}),
            lambda s: s["events"].append({"at": NOW, "kind": "failure", "source": "mix",
                                         "reason": "Timeout", "url": "https://invalid.example"}),
            lambda s: s["pending"].append({"source": "lido", "path": "../escape.pdf"}),
            lambda s: s["records"][ROWS[0]["id"]].update(digest="0" * 64),
            lambda s: s["sources"]["mix"].update(success="2126-03-10T09:00:00Z"),
        ]:
            state = deepcopy(HISTORY)
            mutate(state)
            with self.assertRaises(ValueError):
                check_state(state, ROWS)
        with self.assertRaisesRegex(ValueError, "Do not delete"):
            check_state(HISTORY, ROWS[1:], aligned=False)

    def test_urls_encoded_and_contained(self):
        self.assertTrue(report_url("mix", REVISION, PDF).endswith("/public/Review%20%282%29.pdf"))
        for path in ["../escape.pdf", "dir/./file.pdf", "/absolute.pdf", "raw/%2e.pdf", "x\\.pdf",
                     "x.pdf#y.pdf", "bad?.pdf", "x.pdf\n", "one//two.pdf", "https://not.test/p.pdf",
                     "slides.pdf", "draft_report.pdf", "postmortem.pdf", "bounty.pdf", "x\u202e.pdf"]:
            with self.subTest(path=path), self.assertRaises(ValueError):
                report_url("mix", REVISION, path)
        for key, rev in [("invalid", REVISION), ("mix", "main"), ("aave", REVISION)]:
            with self.assertRaises(ValueError):
                report_url(key, rev, PDF)

    def test_lock_and_atomic_readback(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(cli, "ROOT", Path(tmp)):
            with cli.maintenance_lock():
                with self.assertRaisesRegex(ValueError, "lock"):
                    with cli.maintenance_lock():
                        self.fail("Lock allowed another writer")
            self.assertEqual([], list(Path(tmp).iterdir()))
            path = Path(tmp) / "file.json"
            cli.atomic_save(path, [self.item])
            self.assertEqual(cli.load(path), [self.item])
            path.write_text('{"x": 1, "x": 2}')
            with self.assertRaises(ValueError):
                cli.load(path)


class SourceTests(unittest.TestCase):
    def test_tree_limits(self):
        self.assertEqual(parse_tree("mix", tree()), (REVISION, {PDF: BLOB}))
        entry = tree()["tree"][0]
        for bad in [None, {}, tree(truncated=True), tree(sha="main"), tree(tree=[]),
                    tree(tree=[entry, entry]), tree(tree=[entry] * 15001), tree(tree=[None]),
                    tree(tree=[dict(entry, path="README.md")]), tree(tree=[dict(entry, mode="120000")]),
                    tree(tree=[dict(entry, size=50)]), tree(tree=[dict(entry, type="commit")])]:
            with self.assertRaises(Incomplete):
                parse_tree("mix", bad)

    def fake(self, content=None, status=200, content_type="application/json", headers=None):
        conn = Mock()
        response = conn.getresponse.return_value
        response.headers = Message()
        response.headers["Content-Type"] = content_type
        response.status = status
        response.getheader.side_effect = (headers or {}).get
        response.length = 0
        body = io.BytesIO(json.dumps(tree()).encode() if content is None else content)
        response.read1.side_effect = body.read
        return conn

    @patch("registry.sources.http.client.HTTPSConnection")
    def test_reader_has_one_destination_and_budget(self, https):
        https.return_value = conn = self.fake(headers={"X-RateLimit-Remaining": "0"})
        reader = Reader()
        self.assertEqual(reader("mix"), (REVISION, {PDF: BLOB}))
        https.assert_called_once_with("api.github.com", timeout=12)
        self.assertEqual(conn.request.call_args.args,
                         ("GET", "/repos/mixbytes/audits_public/git/trees/master?recursive=1"))
        self.assertNotIn("Authorization", conn.request.call_args.kwargs["headers"])
        conn.close.assert_called_once()
        with self.assertRaises(Backoff):
            reader("lido")
        reader = Reader()
        reader.requests = MAX_REQUESTS
        with self.assertRaises(Backoff):
            reader("tob")
        self.assertEqual(https.call_count, 1)

    @patch("registry.sources.http.client.HTTPSConnection")
    def test_reject_redirects_partial_oversize_invalid_body_and_throttling(self, https):
        for status in [301, 302, 401, 404, 500]:
            https.return_value = conn = self.fake(status=status)
            with self.assertRaisesRegex(Incomplete, f"HTTP {status}"):
                Reader()("lido")
            self.assertEqual(conn.request.call_count, 1)
        for conn in [self.fake(status=403), self.fake(status=429), self.fake(headers={"Retry-After": "9"})]:
            https.return_value = conn
            with self.assertRaises(Backoff):
                Reader()("mix")
        partial = self.fake()
        partial.getresponse.return_value.length = 12
        for conn in [self.fake(b"{}"), self.fake(b"not json"), self.fake(content_type="text/html"),
                     self.fake(b"x" * (MAX_BYTES + 1)), partial]:
            https.return_value = conn
            with self.assertRaises(Incomplete):
                Reader()("lido")

    @patch("registry.sources.http.client.HTTPSConnection")
    def test_single_pdf_read_verifies_contents_and_does_not_return_bytes(self, https):
        data = b"%PDF-1.4\n" + b" " * 120
        blob = sha1(f"blob {len(data)}\0".encode() + data).hexdigest()
        https.return_value = conn = self.fake(data, content_type="application/pdf")
        result = verify_pdf("mix", REVISION, PDF, blob)
        https.assert_called_once_with("raw.githubusercontent.com", timeout=12)
        self.assertEqual(result, {"url": report_url("mix", REVISION, PDF), "blob": blob, "bytes": len(data)})
        self.assertIn("/" + REVISION + "/", conn.request.call_args.args[1])
        for body in (data + b"!", b"<html>" * 20):
            https.return_value = self.fake(body, content_type="application/pdf")
            with self.assertRaises(Incomplete):
                verify_pdf("mix", REVISION, PDF, blob)
        with self.assertRaises(ValueError):
            verify_pdf("mix", REVISION, "../escape.pdf", blob)
        self.assertEqual(https.call_count, 3)


class ChangeTests(unittest.TestCase):
    def setUp(self):
        self.row = deepcopy(next(r for r in ROWS if len(r["links"]) == 1 and not r.get("editions")))
        self.link = self.row["links"][0]
        self.key = self.link["source"]
        self.path = self.link["path"]
        self.files = {self.path: self.link["blob"], "other.pdf": "c" * 40}
        self.revision = self.link["revision"]
        self.seed = refresh([self.row], new_state(), SOURCES, self.read, self.clock)
        self.before = deepcopy(self.seed)

    @staticmethod
    def clock():
        return NOW

    def read(self, key):
        if key == self.key:
            return self.revision, self.files.copy()
        return REVISION, {"other.pdf": BLOB}

    def apply(self, previous, rows=None, read=None, keys=None):
        return refresh(rows or [self.row], previous, keys or [self.key], read or self.read, self.clock)

    def test_identical_run_repeat_keys_and_no_baseline_spam(self):
        reader = Mock(side_effect=self.read)
        again = self.apply(self.seed, read=reader, keys=[self.key] * 2)
        self.assertEqual(reader.call_count, 1)
        self.assertEqual(self.seed, again)
        self.assertEqual(self.seed["events"], [])
        self.assertEqual(self.seed["pending"], [])

    def test_failed_source_retains_inventory_then_recovers(self):
        failure = Mock(side_effect=Incomplete("Incomplete tree"))
        stale = self.apply(self.seed, read=failure)
        failed = self.apply(stale, read=failure)
        self.assertEqual(failed, stale)
        self.assertEqual(self.seed, self.before)
        link = project([self.row], stale)["reports"][0]["links"][0]
        self.assertTrue(link["stale"])
        self.assertEqual(link["status"], "current")
        self.assertEqual(link["checked"], self.seed["sources"][self.key]["success"])
        restored = self.apply(stale)
        self.assertEqual([e["kind"] for e in restored["events"]], ["failure", "recovered"])

    def test_mass_shrink_never_marks_records_removed(self):
        self.files.update({"file%d.pdf" % n: BLOB for n in range(3)})
        larger = self.apply(self.seed)
        self.files = {"other.pdf": BLOB}
        guarded = self.apply(larger)
        self.assertEqual([e["kind"] for e in guarded["events"]], ["failure"])
        self.assertEqual(larger["sources"][self.key]["inventory"], guarded["sources"][self.key]["inventory"])

    def test_limit_skips_remaining_network_requests(self):
        reader = Mock(side_effect=Backoff("Rate limited"))
        result = self.apply(self.seed, read=reader, keys=list(SOURCES))
        self.assertEqual(reader.call_count, 1)
        self.assertTrue(all(s["error"] for s in result["sources"].values()))
        self.assertTrue(all(e["kind"] == "failure" for e in result["events"]))

    def test_removal_reappearance_and_changed_blob_are_not_deletion(self):
        del self.files[self.path]
        removed = self.apply(self.seed)
        old_url = project([self.row], self.seed)["reports"][0]["links"][0]["url"]
        pinned = project([self.row], removed)["reports"][0]["links"][0]
        self.assertEqual((pinned["status"], pinned["url"]), ("removed", old_url))
        self.files[self.path] = self.link["blob"]
        restored = self.apply(removed)
        self.files[self.path] = BLOB
        changed = self.apply(restored)
        self.assertEqual(self.apply(changed), changed)
        self.assertEqual([e["kind"] for e in changed["events"]], ["removed", "restored", "changed"])
        self.assertEqual(project([self.row], changed)["reports"][0]["links"][0]["status"], "changed")

    def test_same_path_replacement_requires_retaining_pinned_old_edition(self):
        self.files[self.path] = BLOB
        self.revision = REVISION
        replacement = deepcopy(self.row)
        replacement["links"][0].update(blob=BLOB, revision=REVISION)
        with self.assertRaisesRegex(ValueError, "Preserve"):
            self.apply(self.seed, [replacement])
        replacement["editions"] = [{**self.link, "date": self.row["date"]}]
        accepted = self.apply(self.seed, [replacement])
        rendered = project([replacement], accepted)["reports"][0]
        self.assertEqual(rendered["editions"][0]["status"], "archived")
        self.assertEqual(rendered["links"][0]["status"], "current")
        self.assertNotEqual(rendered["editions"][0]["url"], rendered["links"][0]["url"])
        self.assertEqual([e["kind"] for e in accepted["events"]], ["changed", "updated"])

    def test_discovery_queue_is_not_searchable_until_human_acceptance(self):
        self.files[PDF] = BLOB
        after = self.apply(self.seed)
        self.assertEqual(len(after["pending"]), 1)
        self.assertEqual(self.apply(after), after)
        self.assertNotIn(PDF, json.dumps(project([self.row], after)))
        candidate = deepcopy(self.row)
        candidate.update(id="another-audit", title="Another assessment")
        candidate["links"][0].update(path=PDF, blob=BLOB)
        added = self.apply(after, [self.row, candidate])
        self.assertFalse(added["pending"])
        self.assertEqual(added["events"][0]["kind"], "added")
        self.assertEqual(len(project([self.row, candidate], added)["reports"]), 2)
        del self.files[PDF]
        self.assertFalse(self.apply(after)["pending"])

    def test_hold_applies_only_to_reviewed_file_version(self):
        self.files[PDF] = BLOB
        found = self.apply(self.seed)
        decision = {"source": self.key, "path": PDF, "blob": BLOB, "revision": self.revision,
                    "verified": NOW[:10], "reason": "conflict", "note": "Conflicting dates"}
        queue, summary = review([self.row], found, [decision])
        self.assertEqual(queue, [])
        self.assertEqual(summary[0]["count"], 1)
        public = reviewed_view(project([self.row], found), queue, summary)
        self.assertNotIn(PDF, json.dumps(public))
        self.assertNotIn("Conflicting dates", json.dumps(public))
        self.assertFalse(any(s["pending"] for s in public["sources"]))
        self.files[PDF] = "9" * 40
        newer = self.apply(found)
        queue, summary = review([self.row], newer, [decision])
        self.assertEqual(summary, [])
        self.assertEqual(queue[0]["blob"], "9" * 40)
        with self.assertRaisesRegex(ValueError, "Duplicate hold"):
            review([self.row], newer, [decision, decision])
        with self.assertRaisesRegex(ValueError, "Invalid hold"):
            review([self.row], newer, [dict(decision, reason="unlisted tag")])

    def test_exact_copy_only_suggests_a_match(self):
        self.files[PDF] = self.link["blob"]
        found = self.apply(self.seed)
        queue, summary = review([self.row], found, [])
        self.assertEqual(queue[0]["matches"], self.row["id"])
        self.assertNotIn(PDF, json.dumps(reviewed_view(project([self.row], found), queue, summary)))

    def test_stable_record_identity_and_confirmed_edits(self):
        edited = dict(self.row, title="Corrected title")
        updated = self.apply(self.seed, [edited])
        self.assertEqual(updated["events"][-1]["before"], digest(self.row))
        self.assertEqual(updated["events"][-1]["after"], digest(edited))
        with self.assertRaisesRegex(ValueError, "Stable ID"):
            self.apply(self.seed, [dict(self.row, protocol="Another protocol")])
        with self.assertRaisesRegex(ValueError, "not confirmed"):
            self.apply(self.seed, [dict(self.row, links=[dict(self.link, revision=REVISION)])])
        self.assertIn(path_key(self.path), self.seed["sources"][self.key]["inventory"])


if __name__ == "__main__":
    unittest.main()
