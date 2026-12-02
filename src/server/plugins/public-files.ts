/** Mutable files shipped under assets/, outside the compiled entry digest table. */
import { copyFile, lstat, mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import {
  validPluginAssetPath,
  validPluginAssetSegment,
} from "../../core/plugins/asset-urls";

export async function pluginAssetFile(
  directory: string,
  parts: readonly string[],
) {
  if (!validPluginAssetPath(parts)) return null;
  let file = directory;
  if (!(await lstat(directory).catch(() => null))?.isDirectory()) return null;
  const segments = ["assets", ...parts];
  for (const [index, name] of segments.entries()) {
    file = path.join(file, name);
    const stat = await lstat(file).catch(() => null);
    if (!stat || stat.isSymbolicLink()) return null;
    if (index === segments.length - 1)
      return stat.isFile() ? { file, stat } : null;
    if (!stat.isDirectory()) return null;
  }
  return null;
}

export async function copyPluginPublicFiles(source: string, target: string) {
  const root = path.join(source, "assets");
  const info = await lstat(root).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (!info) return false;
  if (!info.isDirectory())
    throw new Error("Plugin assets must be a regular directory");
  async function copy(directory: string, parts: readonly string[]) {
    await mkdir(path.join(target, "assets", ...parts), { recursive: true });
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const next = [...parts, entry.name];
      if (!validPluginAssetSegment(entry.name) || !validPluginAssetPath(next))
        throw new Error("Invalid public plugin asset path: " + next.join("/"));
      const from = path.join(directory, entry.name);
      if (entry.isDirectory()) await copy(from, next);
      else if (entry.isFile())
        await copyFile(from, path.join(target, "assets", ...next));
      else
        throw new Error(
          "Plugin assets must be regular files: " + next.join("/"),
        );
    }
  }
  await copy(root, []);
  return true;
}
