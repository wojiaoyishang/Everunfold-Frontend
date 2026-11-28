import "server-only";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { projectRoot } from "@/core/config/server";
import type { PublicPluginPackage } from "@/core/plugins/runtime/types";

const root = () => path.join(projectRoot(), "var/cache/build/workspace-ui");
export async function workspacePackages(): Promise<PublicPluginPackage[]> {
  const dirs = await readdir(root(), { withFileTypes: true }).catch(() => []);
  const packages = await Promise.all(
    dirs
      .filter((d) => d.isDirectory())
      .map(async (d) => {
        try {
          const p: PublicPluginPackage = JSON.parse(
            await readFile(path.join(root(), d.name, "catalog.json"), "utf8"),
          );
          return p.surface === "admin" &&
            p.directory === d.name &&
            p.protocol === "plugin-package-2"
            ? p
            : null;
        } catch {
          return null;
        }
      }),
  );
  return packages.filter((p) => p !== null);
}
export async function workspaceAsset(directory: string, filename: string) {
  if (
    !/^[a-z][a-z0-9-]*$/.test(directory) ||
    !/^[a-z]+\.[0-9a-f]{64}\.(?:mjs|css|png|webp|svg|woff2?|ttf|otf|jpg|jpeg|gif|webm|mp4)$/.test(
      filename,
    )
  )
    return null;
  const bytes = await readFile(path.join(root(), directory, filename)).catch(
    () => null,
  );
  return bytes &&
    filename.split(".")[1] === createHash("sha256").update(bytes).digest("hex")
    ? bytes
    : null;
}
