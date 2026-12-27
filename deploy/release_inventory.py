"""Inventory for paired Docker frontend and staged plugin releases. No Docker socket access."""

import argparse
import hashlib
import json
import os
import re
import shutil
import stat
import sys
import tempfile
from pathlib import Path

from config_context import Context

RELEASE = re.compile(r"release-[0-9]{8}T[0-9]{6}-[0-9]{1,5}")
MIB = 1024**2


def disk_space(path: Path, *, building=True) -> None:
    minimum = os.environ.get("EVERUNFOLD_MIN_FREE_MIB", "2048")
    if not re.fullmatch(r"[1-9][0-9]{0,8}", minimum):
        raise ValueError("EVERUNFOLD_MIN_FREE_MIB 必须是正整数。")
    usage = shutil.disk_usage(path)
    print(f"[versions] {path} 可用 {usage.free / MIB:,.1f} MiB，构建前至少需要 {minimum} MiB。")
    if building and usage.free < int(minimum) * MIB:
        raise ValueError("空间不足，已停止构建。请先检查磁盘和发布版本。")
    if usage.free < max(usage.total * 0.15, int(minimum) * 2 * MIB):
        print("[versions] 可用空间偏低，请检查发布版本和缓存占用。")


def _read(path):
    if path.resolve() != path or not path.is_file() or path.stat().st_size > 128 * 1024:
        raise ValueError("没有可信的发布记录")
    data = json.loads(path.read_text())
    if not isinstance(data, dict):
        raise TypeError("发布记录格式无效")
    return data


def _write(path, data):
    if path.parent.resolve() != path.parent:
        raise ValueError("版本记录目录异常")
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as tmp:
        json.dump(data, tmp)
        tmp.flush()
        os.fsync(tmp.fileno())
    os.replace(tmp.name, path)


def _mounts():
    lines = Path("/proc/self/mountinfo").read_text().splitlines()
    if not lines or any(len(line.split()) < 5 for line in lines):
        raise ValueError("无法核对文件系统挂载")
    return {
        Path(re.sub(r"\\([0-7]{3})", lambda m: chr(int(m[1], 8)), line.split()[4]))
        for line in lines
    }


# Only the files produced by the image optimizer and the plugin package loader
# are mutable in a release. Unknown names, symlinks and manual files stay sealed.
_IMAGE_CACHE = re.compile(
    r"[A-Za-z0-9_-]{43}/[0-9]+\.[0-9]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.(?:webp|avif|png|jpe?g|gif)"
)
_PACKAGE_CACHE = re.compile(
    r"[a-z0-9_-]+/(?:browser|shared|styles|server)\.[0-9a-f]{64}\.(?:mjs|cjs|css)"
)


def _inventory(roots):
    """Track both roots, including inode replacements. Never traverse file symlinks."""
    signature = hashlib.sha256()
    size = 0
    mounts = _mounts()

    host = roots[0]
    parents = {host / ".next", host / "var/cache"}
    caches = {
        host / ".next/cache/images": _IMAGE_CACHE,
        host / "var/cache/plugin-packages": _PACKAGE_CACHE,
    }

    def visit(path, cache=None):
        nonlocal size
        info = path.lstat()
        if path.name == ".git" or not (
            stat.S_ISDIR(info.st_mode) or stat.S_ISREG(info.st_mode) or stat.S_ISLNK(info.st_mode)
        ):
            raise ValueError("含 Git 工作树或特殊文件")
        directory = stat.S_ISDIR(info.st_mode)
        if directory and path in caches:
            cache = path
        mutable = directory and (path == host / ".next/cache" or cache is not None)
        if cache is not None and stat.S_ISREG(info.st_mode) and info.st_nlink == 1:
            mutable = caches[cache].fullmatch(str(path.relative_to(cache))) is not None
        if not mutable:
            signature.update(os.fsencode(path) + b"\0")
            # A first cache write can add a child to an existing directory.
            identity = f"{info.st_dev}:{info.st_ino}:{info.st_mode}:{info.st_uid}:{info.st_gid}"
            if not directory or path not in parents:
                identity += f":{info.st_size}:{info.st_ctime_ns}"
            signature.update((identity + "\n").encode())
        if directory:
            for child in sorted(path.iterdir()):
                visit(child, cache)
        elif info.st_nlink == 1:
            size += info.st_blocks * 512

    for path in roots:
        if (
            path.resolve() != path
            or not path.is_dir()
            or any(m.is_relative_to(path) for m in mounts)
        ):
            raise ValueError("版本目录缺失、存在符号链接或独立挂载")
        visit(path)
    return size, signature.hexdigest()


def _remove(roots, signature):
    if not shutil.rmtree.avoids_symlink_attacks:
        raise ValueError("当前平台不支持安全清理")
    identities = [path.lstat() for path in roots]
    if _inventory(roots)[1] != signature:
        raise ValueError("检查后版本已变化，停止清理")
    for path, identity in zip(roots, identities, strict=True):
        fd = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            current = os.stat(path.name, dir_fd=fd, follow_symlinks=False)
            if not stat.S_ISDIR(current.st_mode) or not os.path.samestat(identity, current):
                raise ValueError("检查后版本已变化，停止清理")
            shutil.rmtree(path.name, dir_fd=fd)
        finally:
            os.close(fd)


class Releases:
    def __init__(self, ctx):
        self.ctx = ctx
        self.output = (ctx.docker / ctx.compose.get("FRONTEND_OUTPUT_DIR", "output")).resolve()
        self.artifact = (
            ctx.docker / ctx.compose.get("FRONTEND_ARTIFACT_DIR", "output/pre-1")
        ).resolve()
        key = hashlib.sha256(os.fsencode(ctx.root_path)).hexdigest()
        self.records = ctx.docker.parent / "var" / "frontend-releases" / key

    def paths(self, name):
        if not RELEASE.fullmatch(name):
            raise ValueError("非部署助手创建的版本")
        host, stage = self.output / name, self.ctx.data / "plugin-builds" / name
        if host.is_relative_to(stage) or stage.is_relative_to(host):
            raise ValueError("宿主产物与插件暂存目录重叠")
        return host, stage

    def record(self, name):
        roots = self.paths(name)
        _, signature = _inventory(roots)
        path = self.records / f"{name}.json"
        if path.exists() or path.is_symlink():
            raise ValueError("重复的构建版本")
        _write(path, {"signature": signature, "instance": str(self.ctx.root_path)})

    def recent(self, ready=False):
        path = self.records / "ready.json"
        names = _read(path)["releases"] if path.exists() or path.is_symlink() else []
        if not isinstance(names, list) or not all(
            isinstance(n, str) and RELEASE.fullmatch(n) for n in names
        ):
            raise ValueError("就绪版本记录异常")
        if ready and self.artifact.parent == self.output and RELEASE.fullmatch(self.artifact.name):
            names = list(dict.fromkeys([self.artifact.name, *names]))[:999]
            _write(path, {"releases": names})
        return names

    def containers(self, lines):
        protected = {
            self.ctx.root_path,
            self.ctx.data,
            self.records,
            self.ctx.docker.parent,
            self.artifact,
            (self.ctx.docker / self.ctx.compose.get("FRONTEND_SOURCE_DIR", "..")).resolve(),
            self.ctx.env_path,
        }
        ancestors = set()
        for line in lines:
            data = json.loads(line)
            if not isinstance(data, dict) or not isinstance(data.get("mounts"), list):
                raise ValueError("未能确认容器挂载")
            own = data.get("owner") == str(self.ctx.docker.parent)
            for mount in data["mounts"]:
                if not isinstance(mount, dict):
                    raise TypeError("无效的容器挂载")
                source = mount.get("Source")
                if not source and mount.get("Type") == "tmpfs":
                    continue
                if not isinstance(source, str) or not Path(source).is_absolute():
                    raise ValueError("未能确认容器挂载来源")
                path = Path(source).resolve()
                protected.add(path)
                if not (
                    own
                    and (
                        (mount.get("Destination") == "/data" and path == self.ctx.data)
                        or (
                            mount.get("Destination") == "/config"
                            and path == self.ctx.root_path.parent
                        )
                    )
                ):
                    ancestors.add(path)
        # Include aliases used by older manual deployments.
        for link in self.output.iterdir():
            if link.is_symlink():
                protected.add(link.resolve())
        return protected, ancestors

    def scan(self, mounts, keep=3, apply=False):
        protected, ancestors = self.containers(mounts)
        names = sorted(
            (p.name for p in self.output.iterdir() if RELEASE.fullmatch(p.name)), reverse=True
        )
        recent = set(names[:keep]) | set(self.recent()[: max(keep, 2)])
        total = 0
        for name in names:
            roots = self.paths(name)
            receipt = self.records / f"{name}.json"
            reasons = []
            if name in recent:
                reasons.append("近期构建或已就绪")
            if any(p.is_relative_to(root) for p in protected for root in roots) or any(
                root.is_relative_to(p) for p in ancestors for root in roots
            ):
                reasons.append("当前配置、链接或容器挂载")
            try:
                data = _read(receipt)
                size, signature = _inventory(roots)
                if data != {"signature": signature, "instance": str(self.ctx.root_path)}:
                    reasons.append("文件或归属已变化")
            except (OSError, TypeError, ValueError, RuntimeError) as error:
                print(f"保留 {name}  {error}")
                continue
            if reasons:
                action = "保留（" + "、".join(reasons) + "）"
            else:
                if apply:
                    _remove(roots, signature)
                    receipt.unlink()
                total += size
                action = "已清理" if apply else "可清理"
            print(f"{name}  {size / MIB:,.1f} MiB  {action}")
        print(
            f"共 {len(names)} 个发布目录，{'已处理' if apply else '预计可释放'} {total / MIB:,.1f} MiB。"
        )


def main():
    parser = argparse.ArgumentParser(allow_abbrev=False)
    parser.add_argument("action", choices=("space", "versions", "cleanup", "ready"))
    parser.add_argument("previous", type=Path, nargs="?")
    parser.add_argument("--keep", type=int, default=3)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    if args.previous and args.action != "ready":
        parser.error("只能在确认就绪时指定前一版本。")
    if not 1 <= args.keep <= 999 or (args.apply and args.action != "cleanup"):
        parser.error("仅 cleanup 支持 --apply，--keep 必须为 1 到 999。")
    ctx = Context(Path(__file__).resolve().parents[1] / "docker", "frontend")
    if not ctx.document:
        raise ValueError("请先保存当前节点的 config.yaml。")
    releases = Releases(ctx)
    if args.action == "ready":
        if args.previous:
            releases.artifact = args.previous
        releases.recent(ready=True)
        return
    disk_space(releases.output, building=args.action == "space")
    if args.action != "space":
        releases.scan(sys.stdin, args.keep, args.apply)


if __name__ == "__main__":
    try:
        main()
    except (OSError, TypeError, ValueError, RuntimeError, KeyError) as error:
        raise SystemExit(f"版本检查未完成，已停止操作。{error}") from None
