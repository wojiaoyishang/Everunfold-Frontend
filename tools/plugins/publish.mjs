/** Run in the deployed host's working directory, also via stdin in Docker. */
import {
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

async function publish(dataDirectory) {
  const data = await realpath(dataDirectory);
  const inbox = path.join(data, "plugin-inbox");
  const installed = path.join(data, "plugins");
  await mkdir(inbox, { recursive: true });
  await mkdir(installed, { recursive: true });
  if (
    (await realpath(inbox)) !== inbox ||
    (await realpath(installed)) !== installed
  )
    throw new Error("插件目录不能是符号链接。");
  const require = createRequire(path.resolve("package.json"));
  const {
    copyPluginPublicFiles,
  } = require("./src/server/plugins/public-files.ts");
  const { readInstalledPlugins } = require("./src/server/plugins/packages.ts");
  const {
    validatePackageSet,
  } = require("./src/core/plugins/runtime/manifest.ts");
  const work = await mkdtemp(path.join(data, ".plugin-publish-"));
  try {
    const cache = path.join(work, "verified");
    const pending = await readInstalledPlugins(inbox, cache);
    if (pending.errors.length)
      throw new Error(
        "待发布插件校验失败。\n" +
          pending.errors
            .map(({ directory, message }) => `${directory}：${message}`)
            .join("\n"),
      );
    if (!pending.packages.length)
      throw new Error(
        `待发布目录为空。请先编译插件，或将预编译包解压到 ${inbox}。`,
      );

    const current = await readInstalledPlugins(
      installed,
      path.join(work, "current"),
    );
    const replaced = new Set(
      pending.packages.map(({ manifest }) => manifest.directory),
    );
    validatePackageSet(
      [
        ...current.packages.filter(
          ({ manifest }) => !replaced.has(manifest.directory),
        ),
        ...pending.packages,
      ].map(({ manifest }) => manifest),
    );
    const builds = new Map(
      current.packages.map(({ manifest }) => [
        manifest.directory,
        manifest.build,
      ]),
    );
    const updates = [];
    for (const { manifest, files, serverEntry } of pending.packages) {
      const sameBuild = builds.get(manifest.directory) === manifest.build;
      const target = path.join(installed, manifest.directory);
      const existing = await lstat(target).catch((error) => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
      if (existing && !existing.isDirectory())
        throw new Error(`已安装插件的目录无效：${manifest.directory}`);
      const staging = path.join(work, "packages", manifest.directory);
      await mkdir(staging, { recursive: true });
      const publicFiles = await copyPluginPublicFiles(
        path.join(inbox, manifest.directory),
        staging,
      );
      if (sameBuild && existing) {
        if (
          !publicFiles &&
          !(await lstat(path.join(target, "assets")).catch((error) => {
            if (error.code === "ENOENT") return null;
            throw error;
          }))
        )
          continue;
        updates.push({ staging, target, existing, assets: [], sameBuild });
        continue;
      }
      const node = manifest.entries.node;
      await copyFile(
        path.join(cache, manifest.directory, node),
        path.join(staging, node),
      );
      for (const [name, bytes] of files)
        await writeFile(path.join(staging, name), bytes);
      if (serverEntry)
        await copyFile(
          serverEntry,
          path.join(staging, path.basename(serverEntry)),
        );
      await writeFile(
        path.join(staging, "manifest.json"),
        JSON.stringify(manifest, null, 2) + "\n",
      );
      updates.push({
        staging,
        target,
        existing,
        hasServerEntry: Boolean(serverEntry),
        assets: [
          node,
          ...(manifest.entries.server ? [manifest.entries.server] : []),
          ...files.keys(),
        ],
      });
    }
    // Keep previous hashed assets so already-open pages can finish using them.
    for (const { staging, target, existing, assets } of updates)
      if (existing)
        for (const asset of assets)
          await rename(path.join(staging, asset), path.join(target, asset));
    for (const { staging, target, existing, sameBuild } of updates) {
      if (!existing) {
        await rename(staging, target);
        continue;
      }
      const assets = path.join(target, "assets");
      const previous = path.join(staging, ".previous-assets");
      const hadAssets = await rename(assets, previous).then(
        () => true,
        (error) => {
          if (error.code === "ENOENT") return false;
          throw error;
        },
      );
      try {
        const next = path.join(staging, "assets");
        const nextAssets = await lstat(next).catch((error) => {
          if (error.code === "ENOENT") return null;
          throw error;
        });
        if (nextAssets) await rename(next, assets);
      } catch (error) {
        if (hadAssets) await rename(previous, assets);
        throw error;
      }
      if (!sameBuild)
        await rename(
          path.join(staging, "manifest.json"),
          path.join(target, "manifest.json"),
        );
    }
    console.log(
      updates.length
        ? `已热更新 ${updates.length} 个前端插件。浏览器将在下次插件检查时获取更新。`
        : "待发布的插件版本均已安装。",
    );
    if (updates.some(({ hasServerEntry }) => hasServerEntry))
      console.log("服务端插件路由在前端 Node 重启后加载。");
  } finally {
    await rm(work, { force: true, recursive: true });
  }
}

process.env.NODE_ENV = "production";
try {
  await publish(process.argv[2]);
} catch (error) {
  console.error(`前端插件发布失败：${error.message}`);
  process.exitCode = 1;
}
