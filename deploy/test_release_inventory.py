"""Release ownership and cleanup on real temporary directories, no live Docker required."""

import json
import tempfile
import unittest
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
from unittest.mock import patch

from config_context import Context
from release_inventory import Releases


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name).resolve()
        docker = root / "docker"
        docker.mkdir()
        with patch.dict("os.environ", {"CONFIG_FILE": str(root / "config.yaml")}):
            self.releases = Releases(Context(docker, "frontend"))

    def build(self, number):
        name = f"release-20261225T1300{number:02d}-1"
        host, plugins = self.releases.paths(name)
        (host / "var/cache").mkdir(parents=True)
        (host / ".next").mkdir(parents=True)
        (host / ".next/BUILD_ID").write_text(name)
        (host / "bin").symlink_to(".next/BUILD_ID")
        plugins.mkdir(parents=True)
        (plugins / "manifest.json").write_text("test")
        self.releases.record(name)
        return host, plugins

    def test_paired_retention_and_manual_changes(self):
        releases = self.releases
        pairs = [self.build(i) for i in range(10)]
        for host, _ in pairs[1:4]:
            releases.artifact = host
            releases.recent(ready=True)
        releases.artifact = pairs[4][0]
        (pairs[5][1] / "manifest.json").write_text("manual change")
        (releases.records / f"{pairs[6][0].name}.json").unlink()
        mounts = [json.dumps({"mounts": [{"Source": str(pairs[7][0] / ".next")}]})]
        (releases.output / "fallback").symlink_to(pairs[8][0])
        with redirect_stdout(StringIO()):
            releases.scan(mounts, keep=1)
            self.assertTrue(all(root.exists() for pair in pairs for root in pair))
            releases.scan(mounts, keep=1, apply=True)
        for i, pair in enumerate(pairs):
            for root in pair:
                self.assertEqual(root.exists(), i >= 2)

    def test_runtime_caches_do_not_hide_unrelated_files(self):
        hosts = []
        for i in range(4):
            host, _ = self.build(i)
            hosts.append(host)
            image = host / ".next/cache/images" / ("x" * 43)
            image.mkdir(parents=True)
            (image / "14400.1798390289166.thumb.etag.webp").write_bytes(b"thumbnail")
            plugin = host / "var/cache/plugin-packages/gallery"
            plugin.mkdir(parents=True)
            (plugin / ("shared." + "a" * 64 + ".mjs")).write_text("export {}")
        (hosts[1] / ".next/cache/images/notes.txt").write_text("manual")
        (hosts[2] / "var/cache/plugin-packages/gallery/other").symlink_to("elsewhere")
        self.releases.artifact = hosts[3]
        with redirect_stdout(StringIO()):
            self.releases.scan([], keep=1, apply=True)
        self.assertFalse(hosts[0].exists())
        self.assertTrue(all(host.exists() for host in hosts[1:]))

    def test_links_mounts_and_unconfirmed_inventory_are_preserved(self):
        host, plugins = self.build(0)
        other, _ = self.build(1)
        self.build(2)
        other.rename(self.releases.output / "original")
        other.symlink_to(self.releases.output / "original")
        with self.assertRaises(ValueError):
            self.releases.scan(["null"], keep=1, apply=True)
        with redirect_stdout(StringIO()):
            self.releases.scan(
                [json.dumps({"mounts": [{"Source": str(self.releases.output)}]})],
                keep=1,
                apply=True,
            )
            self.assertTrue(host.exists())
        with (
            redirect_stdout(StringIO()),
            patch("release_inventory._mounts", return_value={host / "bin"}),
        ):
            self.releases.scan([], keep=1, apply=True)
        self.assertTrue(plugins.exists())
        self.assertTrue(host.exists())
        self.assertTrue(other.is_symlink())
        self.assertTrue((other / ".next/BUILD_ID").exists())
