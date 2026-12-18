#!/usr/bin/env python3
"""Verify or synchronize the shared internal/extbridge package between KimiCode+ and KimiWork +."""

from __future__ import annotations

import argparse
import hashlib
import os
import shutil
import sys
import tempfile
from pathlib import Path

KCP_EXTBRIDGE = Path(__file__).resolve().parents[1] / "internal" / "extbridge"
DEFAULT_KWP_EXTBRIDGE = Path(__file__).resolve().parents[3] / "KimiWorkPlus" / "kimiwork-plus" / "internal" / "extbridge"


class SyncError(RuntimeError):
    pass


def go_files(root: Path, *, allow_empty: bool = False) -> dict[str, bytes]:
    if not root.is_dir():
        raise FileNotFoundError(f"extbridge directory not found: {root}")
    files = {
        p.name: p.read_bytes()
        for p in sorted(root.iterdir())
        if p.is_file() and p.suffix == ".go"
    }
    if not files and not allow_empty:
        raise SyncError(f"no Go files found in extbridge directory: {root}")
    return files


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()[:12]


def check_parity(kcp_dir: Path, kwp_dir: Path) -> int:
    a = go_files(kcp_dir)
    b = go_files(kwp_dir)
    all_names = sorted(set(a) | set(b))
    diffs: list[str] = []
    for name in all_names:
        if name not in a:
            diffs.append(f"only in KimiWork+: {name}")
        elif name not in b:
            diffs.append(f"only in KimiCode+: {name}")
        elif a[name] != b[name]:
            diffs.append(f"differs: {name} (kcp={sha256(a[name])} kwp={sha256(b[name])})")
    if diffs:
        print("extbridge parity check FAILED:", file=sys.stderr)
        for line in diffs:
            print(f"  - {line}", file=sys.stderr)
        return 1
    print(f"extbridge parity check OK: {len(all_names)} Go files byte-for-byte identical")
    return 0


def sync_files(src: Path, dst: Path) -> int:
    expected = go_files(src)
    def snapshot():
        return go_files(dst, allow_empty=True) if dst.exists() else {}

    before = snapshot()
    extra = sorted(before.keys() - expected.keys())
    if extra:
        raise SyncError("refusing to delete target-only Go files: " + ", ".join(extra))
    changed = [name for name, data in expected.items() if before.get(name) != data]
    if not changed:
        return check_parity(src, dst)
    dst.parent.mkdir(parents=True, exist_ok=True)
    stage = Path(tempfile.mkdtemp(prefix=f".{dst.name}.stage-", dir=dst.parent))
    backup = stage / ".backup"
    installed = []
    cleanup = True
    try:
        backup.mkdir()
        for name in changed:
            target = dst / name
            if target.is_symlink() or (target.exists() and not target.is_file()):
                raise SyncError(f"refusing to replace non-regular target: {target}")
            try:
                shutil.copy2(src / name, stage / name)
            except FileNotFoundError as exc:
                raise SyncError(f"source file disappeared while staging: {src / name}") from exc
            if (stage / name).read_bytes() != expected[name]:
                raise SyncError(f"staged file does not match source snapshot: {src / name}")
            if name in before:
                shutil.copy2(target, backup / name)
        if go_files(src) != expected or snapshot() != before:
            raise SyncError("source or destination changed during staging")
        dst.mkdir(exist_ok=True)
        for name in changed:
            os.replace(stage / name, dst / name)
            installed.append(name)
        if check_parity(src, dst):
            raise SyncError("extbridge verification failed after copying")
        return 0
    except BaseException as exc:
        failures = []
        for name in reversed(installed):
            try:
                if name in before:
                    os.replace(backup / name, dst / name)
                else:
                    (dst / name).unlink()
            except OSError as error:
                failures.append(str(error))
        if failures:
            cleanup = False
            raise SyncError(f"restore failed, backups retained in {backup}: {failures}") from exc
        raise
    finally:
        if cleanup:
            shutil.rmtree(stage, ignore_errors=True)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true", help="Verify KimiCode+ and KimiWork + extbridge files match byte-for-byte")
    mode.add_argument("--sync", action="store_true", help="Copy Go files from --from source to the sibling repository")
    parser.add_argument("--from", dest="source", choices=["kcp", "kwp"], default="kcp", help="Source repository for --sync")
    parser.add_argument("--kcp-dir", type=Path, default=KCP_EXTBRIDGE)
    parser.add_argument("--kwp-dir", type=Path, default=DEFAULT_KWP_EXTBRIDGE)
    args = parser.parse_args()

    try:
        if args.sync:
            src, dst = (args.kcp_dir, args.kwp_dir) if args.source == "kcp" else (args.kwp_dir, args.kcp_dir)
            return sync_files(src, dst)
        return check_parity(args.kcp_dir, args.kwp_dir)
    except (OSError, SyncError) as exc:
        print(f"extbridge: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
