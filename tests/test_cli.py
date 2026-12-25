"""Exercise the release commands against a disposable checkout with no outbound traffic."""
from contextlib import redirect_stdout
import io
import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch

from registry import __main__ as cli
from registry.sources import Incomplete


class Commands(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.data = self.root / "data"
        self.history = self.data / "history.json"
        shutil.copytree(cli.DATA, self.data)
        shutil.copytree(cli.ROOT / "web", self.root / "web")
        override = patch.multiple(cli, ROOT=self.root, HISTORY=self.history, DATA=self.data)
        override.start()
        self.addCleanup(override.stop)
        # Force the selected source past its cooldown deterministically.
        original = cli.load(self.history)
        source = original["sources"]["mix"]
        source["attempt"] = source["success"] = "2020-01-01T00:00:00Z"
        cli.atomic_save(self.history, original)
        self.original = original

    def command(self, *args):
        out = io.StringIO()
        with patch.object(sys, "argv", ["registry", *args]), redirect_stdout(out):
            code = cli.main()
        return code, out.getvalue()

    @patch("registry.__main__.Reader")
    def test_failure_is_saved_once_then_reused_and_visible_in_build(self, reader):
        reader.return_value.side_effect = Incomplete("Incomplete tree")
        self.assertEqual(self.command("refresh", "--source", "mix", "--dry-run")[0], 2)
        self.assertEqual(cli.load(self.history), self.original)
        self.assertEqual(self.command("refresh", "--source", "mix")[0], 2)
        after = cli.load(self.history)
        self.assertEqual(after["sources"]["mix"]["inventory"], self.original["sources"]["mix"]["inventory"])
        self.assertEqual(after["events"][-1]["kind"], "failure")
        self.assertEqual(self.command("refresh", "--source", "mix")[0], 2)
        self.assertEqual(cli.load(self.history), after)
        self.assertEqual(reader.return_value.call_count, 2)
        self.assertEqual(self.command("build")[0], 0)
        view = cli.load(self.root / "dist" / "registry.json")
        self.assertEqual(len(view["reports"]), len(self.original["records"]))
        self.assertTrue(all(l["stale"] for r in view["reports"] for l in r["links"] if l["source"] == "mix"))
        self.assertEqual(view["events"][0]["kind"], "failure")
        with self.assertRaisesRegex(ValueError, "stale"):
            self.command("verify", "--source", "mix", "--path", "anything.pdf")

    def test_deterministic_build_excludes_candidate_inventory_and_local_files(self):
        (self.root / "web" / ".env").write_text("PRIVATE_FIXTURE")
        self.assertEqual(self.command("build")[0], 0)
        dist = self.root / "dist"
        before = {p.relative_to(dist): p.read_bytes() for p in dist.rglob("*") if p.is_file()}
        self.assertNotIn(Path(".env"), before)
        self.assertFalse(any(p.suffix.lower() == ".pdf" for p in before))
        self.assertFalse(any(b"PRIVATE_FIXTURE" in v for v in before.values()))
        self.assertNotIn(b'"inventory"', before[Path("registry.json")])
        self.assertEqual(self.command("build")[0], 0)
        self.assertEqual(before, {p.relative_to(dist): p.read_bytes() for p in dist.rglob("*") if p.is_file()})
        self.assertIsInstance(json.loads(self.command("queue")[1]), list)

    def test_unexpected_file_or_symlink_does_not_replace_previous_output(self):
        web = self.root / "web"
        self.command("build")
        original = (self.root / "dist" / "registry.json").read_bytes()
        unexpected = web / "notes.md"
        unexpected.write_text("private note")
        with self.assertRaisesRegex(ValueError, "Unexpected file"):
            self.command("build")
        unexpected.unlink()
        try:
            (web / "extra.js").symlink_to(self.history)
        except OSError:
            self.skipTest("Symlinks unavailable")
        with self.assertRaisesRegex(ValueError, "symlink"):
            self.command("build")
        self.assertEqual(original, (self.root / "dist" / "registry.json").read_bytes())
        self.assertFalse((self.root / ".registry.lock").exists())

    @patch("registry.__main__.Reader")
    def test_bad_decisions_cannot_overwrite_history(self, reader):
        reader.return_value.side_effect = Incomplete("Network error")
        cli.atomic_save(self.data / "holds.json", [{"unexpected": "field"}])
        with self.assertRaisesRegex(ValueError, "hold fields"):
            self.command("refresh", "--source", "mix")
        self.assertEqual(self.original, cli.load(self.history))
