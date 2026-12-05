import {
  assetUrl,
  frontendAssetForDisplay,
  parsePluginAsset,
  type PluginAssetOrigins,
} from "../asset-urls";
import type { PluginPackage, PublicPluginPackage } from "./types";
import type { FontDefinition } from "@/core/fonts/types";

const metadataFields = new Set([
  "protocol",
  "sdk",
  "directory",
  "id",
  "surface",
  "title",
  "description",
  "version",
  "author",
  "homepage",
  "license",
  "preview",
  "readme",
  "development",
  "entries",
  "assets",
  "build",
]);

export const validAssetName = (name: string) =>
  /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}$/.test(name) && !name.includes("..");
export function parsePluginPackage(
  value: unknown,
  directory: string,
): PluginPackage {
  const item = value as PluginPackage;
  if (
    !item ||
    item.protocol !== "plugin-package-3" ||
    item.sdk !== 2 ||
    (item.surface !== undefined && item.surface !== "admin") ||
    item.directory !== directory ||
    !/^[a-z][a-z0-9-]*$/.test(directory) ||
    !/^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/.test(item.id) ||
    !/^[0-9a-f]{64}$/.test(item.build) ||
    !item.title ||
    typeof item.description !== "string" ||
    Object.keys(item).some((field) => !metadataFields.has(field)) ||
    !item.assets ||
    !item.entries
  )
    throw new Error("Invalid or incompatible plugin package");
  if (
    item.preview &&
    (item.preview.startsWith("asset:") ||
      item.preview.startsWith("/__plugins/assets/") ||
      (item.preview.startsWith("@") &&
        !parsePluginAsset(item.preview, { id: item.id, side: "frontend" })))
  )
    throw new Error("Invalid plugin preview reference");
  if (
    !/^shared\.[a-f0-9]{64}\.cjs$/.test(item.entries.node) ||
    (item.entries.server !== undefined &&
      !/^server\.[a-f0-9]{64}\.cjs$/.test(item.entries.server))
  )
    throw new Error("Invalid Node plugin entry");
  for (const entry of [
    item.entries.shared,
    item.entries.browser,
    item.entries.css,
  ].filter((name): name is string => Boolean(name))) {
    if (!validAssetName(entry) || !Object.hasOwn(item.assets, entry))
      throw new Error("Missing public plugin entry");
  }
  for (const [name, asset] of Object.entries(item.assets)) {
    if (
      !validAssetName(name) ||
      !/\.(?:mjs|css|png|webp|svg|woff2?|ttf|otf|jpg|jpeg|gif|webm|mp4)$/.test(
        name,
      ) ||
      !/^[0-9a-f]{64}$/.test(asset.sha256) ||
      !Number.isSafeInteger(asset.bytes) ||
      asset.bytes < 0 ||
      asset.bytes > 16 * 1024 * 1024
    )
      throw new Error("Invalid public plugin resource");
  }
  if (
    !item.entries.shared.endsWith(".mjs") ||
    (item.entries.browser && !item.entries.browser.endsWith(".mjs")) ||
    (item.entries.css && !item.entries.css.endsWith(".css"))
  )
    throw new Error("Plugin entry type mismatch");
  return item;
}

export function resolvePackageFonts(
  manifest: Pick<PublicPluginPackage, "id" | "fonts">,
  origins?: PluginAssetOrigins,
): FontDefinition[] {
  const owner = { id: manifest.id, side: "frontend" } as const;
  return (manifest.fonts ?? []).map((font) => ({
    ...font,
    faces: (font.faces ?? []).flatMap((face) => {
      if (!face.src.startsWith("@")) return [face];
      const src = assetUrl(face.src, owner, origins, frontendAssetForDisplay);
      return src ? [{ ...face, src }] : [];
    }),
  }));
}

export function validatePackageSet(manifests: readonly PluginPackage[]) {
  const ids = new Set<string>();
  for (const { id } of manifests) {
    if (ids.has(id)) throw new Error("Duplicate plugin identity: " + id);
    ids.add(id);
  }
}
