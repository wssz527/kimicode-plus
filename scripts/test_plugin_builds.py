#!/usr/bin/env python3
"""Regression tests for the shared official-plugin build pipeline.

Run with: python3 scripts/test_plugin_builds.py
"""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
PLUGINS = ROOT / "plugins"
BUILD = PLUGINS / "build"


class PluginBuildTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        (ROOT / "work").mkdir(parents=True, exist_ok=True)
        cls.work = Path(tempfile.mkdtemp(prefix="ekd-plugin-build-", dir=ROOT / "work"))
        cls.tmp = cls.work / "tmp"
        cls.tmp.mkdir()
        cls.env = {**os.environ, "TMPDIR": str(cls.tmp)}
        cls.names = sorted(path.name[:-4] for path in PLUGINS.glob("*-src"))

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.work, ignore_errors=True)

    def run_node(self, script, *args, cwd=ROOT, env=None):
        return subprocess.run(
            ["node", str(script), *args],
            cwd=cwd,
            env=env or self.env,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=180,
        )

    def run_checked(self, script, *args, cwd=ROOT, env=None):
        result = self.run_node(script, *args, cwd=cwd, env=env)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        return result

    def test_every_compatibility_entry_checks(self):
        scripts = sorted(PLUGINS.glob("*-src/build/bundle.mjs"))
        packages = {path.parent.name for path in PLUGINS.glob("*/plugin.json") if path.parent.name != "example-hello"}
        self.assertEqual({script.parents[1].name[:-4] for script in scripts}, packages)
        for script in scripts:
            with self.subTest(script=script.relative_to(ROOT)):
                self.run_checked(script, "--check")

    def test_rebuilds_preserve_every_published_output(self):
        paths = []
        for name in self.names:
            manifest = json.loads((PLUGINS / name / "plugin.json").read_text(encoding="utf-8"))
            paths.extend(PLUGINS / name / output for output in set(manifest["entry"].values()))
        paths.extend([
            PLUGINS / "monitor" / "NOTICE",
            PLUGINS / "monitor" / "assets" / "rive" / "rive.js",
            PLUGINS / "monitor" / "assets" / "rive" / "rive.wasm",
            PLUGINS / "monitor" / "assets" / "rive" / "kimi_avatar_web-PnsTWI-X.riv",
        ])
        self.assertEqual(len(paths), len(set(paths)), "duplicate build outputs")
        before = {path: path.read_bytes() for path in paths}
        try:
            for name in self.names:
                with self.subTest(plugin=name):
                    self.run_checked(PLUGINS / f"{name}-src" / "build" / "bundle.mjs")
            for path, contents in before.items():
                self.assertEqual(path.read_bytes(), contents, str(path.relative_to(ROOT)))
        finally:
            for path, contents in before.items():
                path.write_bytes(contents)

    def test_declared_targets_cover_all_source_trees(self):
        result = subprocess.run(
            [
                "node",
                "--input-type=module",
                "-e",
                "import { plugins } from './plugins/build/config.mjs';"
                "console.log(JSON.stringify(Object.keys(plugins)));",
            ],
            cwd=ROOT,
            env=self.env,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=30,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(sorted(json.loads(result.stdout)), self.names)

    def test_declared_targets_match_manifests(self):
        read_config = (
            "import { plugins } from './plugins/build/config.mjs';"
            "console.log(JSON.stringify(Object.fromEntries(Object.entries(plugins)"
            ".filter(([, config]) => config.prepare !== 'monitor')"
            ".map(([name, config]) => [name, config.outputs.map(target => target.outfile)]))));"
        )
        result = subprocess.run(
            ["node", "--input-type=module", "-e", read_config],
            cwd=ROOT,
            env=self.env,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=30,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        expected = json.loads(result.stdout)
        self.assertEqual(set(expected), set(self.names) - {"monitor"})
        for name, outputs in expected.items():
            with self.subTest(plugin=name):
                manifest = json.loads((PLUGINS / name / "plugin.json").read_text(encoding="utf-8"))
                self.assertEqual(sorted(outputs), sorted(set(manifest["entry"].values())))
                for target in outputs:
                    self.assertTrue((PLUGINS / name / target).is_file(), f"{name}/{target}")

    def test_banners_charset_and_plugin_size_limits(self):
        result = subprocess.run(
            [
                "node",
                "--input-type=module",
                "-e",
                "import { readFileSync } from 'node:fs';"
                "import { plugins, commonBanner } from './plugins/build/config.mjs';"
                "for (const [name, config] of Object.entries(plugins)) {"
                "  if (config.prepare === 'monitor') continue;"
                "  for (const target of config.outputs) {"
                "    const bytes = readFileSync(`plugins/${name}/${target.outfile}`);"
                "    if (bytes.length > 8 * 1024 * 1024) throw new Error(`${name}/${target.outfile} exceeds 8 MiB`);"
                "    const text = bytes.toString('utf8');"
                "    if (text.includes('\\uFFFD')) throw new Error(`${name}/${target.outfile} is not valid UTF-8`);"
                "    const banner = target.banner ?? commonBanner(name);"
                "    if (!text.startsWith(banner)) throw new Error(`${name}/${target.outfile} banner mismatch`);"
                "  }"
                "}",
            ],
            cwd=ROOT,
            env=self.env,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=30,
        )
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_check_rejects_a_stale_output_without_rewriting_it(self):
        name = "accounts"
        script = PLUGINS / f"{name}-src" / "build" / "bundle.mjs"
        output = PLUGINS / name / "renderer.js"
        original = output.read_bytes()
        try:
            output.write_bytes(original + b"\n// stale\n")
            stale = output.read_bytes()
            result = self.run_node(script, "--check")
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("不一致", result.stderr)
            self.assertNotIn(" · verified", result.stdout)
            self.assertEqual(output.read_bytes(), stale)
        finally:
            output.write_bytes(original)

    def test_monitor_applies_all_patches_with_in_repo_tmpdir(self):
        # git apply 在仓库子目录里会按仓库相对路径静默跳过 cwd 前缀之外的补丁并
        # exit 0（"Skipped patch …"）。本套件 TMPDIR 位于仓库内，正是该缺陷的真实
        # checkout 触发面；这里再用一个层级更深的仓库内 TMPDIR 完整跑一次 monitor：
        # 构建器以 GIT_CEILING_DIRECTORIES 封顶目录发现、并对每个补丁做反向
        # --check 断言，补丁被跳过或未生效时先于 esbuild 报错；若漏网，产物字节
        # 与已发布产物不一致，--check 也会立即失败。
        hostile = self.work / "tmp-nested" / "ekdp-monitor"
        hostile.mkdir(parents=True, exist_ok=True)
        result = self.run_node(
            PLUGINS / "monitor-src" / "build" / "bundle.mjs",
            "--check",
            env={**self.env, "TMPDIR": str(hostile)},
        )
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_monitor_rejects_vendor_drift_before_esbuild(self):
        project = self.work / "monitor-drift"
        if project.exists():
            shutil.rmtree(project)
        shutil.copytree(PLUGINS / "monitor-src", project / "plugins" / "monitor-src")
        shutil.copytree(PLUGINS / "monitor", project / "plugins" / "monitor")
        shutil.copytree(BUILD, project / "plugins" / "build")
        vendor = project / "plugins" / "monitor-src" / "vendor" / "content.css"
        vendor.write_bytes(vendor.read_bytes() + b"\n/* drift */\n")
        result = self.run_node(
            project / "plugins" / "monitor-src" / "build" / "bundle.mjs",
            "--check",
            cwd=project,
            env={**self.env, "TMPDIR": str(project / "tmp")},
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("vendor.lock", result.stderr)


if __name__ == "__main__":
    unittest.main(verbosity=2)
