#!/usr/bin/env python3
"""Unit tests for scripts/sync_extbridge.py using only temporary directories."""

from contextlib import redirect_stderr
import io
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import sync_extbridge as sync


class SyncExtBridgeTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="extbridge-sync-test-")
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.kcp = self.root / "kcp"
        self.kwp = self.root / "kwp"
        self.kcp.mkdir()
        self.kwp.mkdir()

    def write(self, directory: Path, name: str, data: bytes) -> None:
        path = directory / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    def snapshot(self, directory: Path) -> dict[str, bytes]:
        return {
            path.relative_to(directory).as_posix(): path.read_bytes()
            for path in sorted(directory.rglob("*"))
            if path.is_file()
        }

    def assert_no_stage_leftovers(self) -> None:
        self.assertEqual(list(self.root.glob(".*.stage-*")), [])

    def test_check_and_sync_are_mutually_exclusive_without_writing(self):
        self.write(self.kcp, "bridge.go", b"new")
        self.write(self.kwp, "bridge.go", b"old")
        before = self.snapshot(self.kwp)
        stderr = io.StringIO()
        argv = [
            "sync_extbridge.py",
            "--check",
            "--sync",
            "--kcp-dir",
            str(self.kcp),
            "--kwp-dir",
            str(self.kwp),
        ]
        with mock.patch.object(sys, "argv", argv), redirect_stderr(stderr):
            with self.assertRaises(SystemExit) as raised:
                sync.main()
        self.assertEqual(raised.exception.code, 2)
        self.assertIn("not allowed with argument", stderr.getvalue())
        self.assertEqual(self.snapshot(self.kwp), before)

    def test_empty_or_missing_source_is_rejected_without_touching_target(self):
        self.write(self.kcp, "README.md", b"not Go")
        self.write(self.kwp, "bridge.go", b"keep")
        before = self.snapshot(self.kwp)
        with self.assertRaisesRegex(sync.SyncError, "no Go files found"):
            sync.sync_files(self.kcp, self.kwp)
        with self.assertRaisesRegex(sync.SyncError, "no Go files found"):
            sync.check_parity(self.kcp, self.kwp)
        self.assertEqual(self.snapshot(self.kwp), before)

        missing = self.root / "missing"
        with self.assertRaises(FileNotFoundError):
            sync.sync_files(missing, self.kwp)
        self.assertEqual(self.snapshot(self.kwp), before)

    def test_target_only_go_file_is_rejected_without_writing(self):
        self.write(self.kcp, "bridge.go", b"new")
        self.write(self.kwp, "bridge.go", b"old")
        self.write(self.kwp, "extra.go", b"target-only")
        before = self.snapshot(self.kwp)
        with self.assertRaisesRegex(sync.SyncError, "target-only.*extra.go"):
            sync.sync_files(self.kcp, self.kwp)
        self.assertEqual(self.snapshot(self.kwp), before)
        self.assert_no_stage_leftovers()

    def test_success_stages_on_target_filesystem_and_preserves_non_go_files(self):
        self.write(self.kcp, "bridge.go", b"new bridge")
        self.write(self.kcp, "profile.go", b"new profile")
        self.write(self.kcp, "README.md", b"source readme")
        self.write(self.kwp, "bridge.go", b"old bridge")
        self.write(self.kwp, "README.md", b"target readme")
        self.write(self.kwp, "keep.go.txt", b"not a Go source")
        self.write(self.kwp, "nested/keep.txt", b"nested data")

        stage_parents = []
        real_mkdtemp = sync.tempfile.mkdtemp

        def observe_mkdtemp(*args, **kwargs):
            stage_parents.append(Path(kwargs["dir"]))
            return real_mkdtemp(*args, **kwargs)

        with mock.patch.object(sync.tempfile, "mkdtemp", side_effect=observe_mkdtemp):
            self.assertEqual(sync.sync_files(self.kcp, self.kwp), 0)

        self.assertEqual(stage_parents, [self.kwp.parent])
        self.assertEqual(self.snapshot(self.kwp), {
            "README.md": b"target readme",
            "bridge.go": b"new bridge",
            "keep.go.txt": b"not a Go source",
            "nested/keep.txt": b"nested data",
            "profile.go": b"new profile",
        })
        self.assert_no_stage_leftovers()

    def test_source_disappearing_during_staging_leaves_target_unchanged(self):
        self.write(self.kcp, "bridge.go", b"new")
        self.write(self.kwp, "bridge.go", b"old")
        before = self.snapshot(self.kwp)
        real_copy2 = sync.shutil.copy2

        def remove_then_copy(source, target):
            Path(source).unlink()
            return real_copy2(source, target)

        with mock.patch.object(sync.shutil, "copy2", side_effect=remove_then_copy):
            with self.assertRaisesRegex(sync.SyncError, "disappeared while staging"):
                sync.sync_files(self.kcp, self.kwp)
        self.assertEqual(self.snapshot(self.kwp), before)
        self.assert_no_stage_leftovers()

    def test_staged_content_mismatch_aborts_before_commit(self):
        self.write(self.kcp, "bridge.go", b"new")
        self.write(self.kwp, "bridge.go", b"old")
        before = self.snapshot(self.kwp)
        real_copy2 = sync.shutil.copy2

        def corrupt_stage(source, target):
            real_copy2(source, target)
            with Path(target).open("ab") as handle:
                handle.write(b"corrupt")

        with mock.patch.object(sync.shutil, "copy2", side_effect=corrupt_stage):
            with self.assertRaisesRegex(sync.SyncError, "does not match source snapshot"):
                sync.sync_files(self.kcp, self.kwp)
        self.assertEqual(self.snapshot(self.kwp), before)
        self.assert_no_stage_leftovers()

    def test_commit_failure_restores_replaced_files_and_removes_new_files(self):
        for name in ("a.go", "b_new.go", "z.go"):
            self.write(self.kcp, name, b"new " + name.encode())
        self.write(self.kwp, "a.go", b"old a.go")
        self.write(self.kwp, "z.go", b"old z.go")
        self.write(self.kwp, "keep.txt", b"keep")
        before = self.snapshot(self.kwp)

        real_replace = sync.os.replace
        replace_calls = 0

        def fail_third_replace(source, target):
            nonlocal replace_calls
            replace_calls += 1
            if replace_calls == 3:
                raise OSError("injected commit failure")
            return real_replace(source, target)

        with mock.patch.object(sync.os, "replace", side_effect=fail_third_replace):
            with self.assertRaisesRegex(OSError, "injected commit failure"):
                sync.sync_files(self.kcp, self.kwp)
        self.assertGreaterEqual(replace_calls, 4)
        self.assertEqual(self.snapshot(self.kwp), before)
        self.assert_no_stage_leftovers()


if __name__ == "__main__":
    unittest.main()
