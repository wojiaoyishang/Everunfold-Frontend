import {
  assetUrl,
  parsePluginAsset,
  type PluginAssetOrigins,
} from "../asset-urls";
import type { PluginPackage } from "./types";
import { createFontRegistry } from "@/core/fonts/registry";
import type { FontDefinition } from "@/core/fonts/types";
import { defineBuilderComponent } from "@/core/builder/registry";

export const validAssetName = (name: string) =>
  /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}$/.test(name) && !name.includes("..");
export function parsePluginPackage(
  value: unknown,
  directory: string,
): PluginPackage {
  const item = value as PluginPackage;
  if (
    !item ||
    item.protocol !== "plugin-package-2" ||
    item.sdk !== 2 ||
    (item.surface !== undefined && item.surface !== "admin") ||
    item.directory !== directory ||
    !/^[a-z][a-z0-9-]*$/.test(directory) ||
    !/^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/.test(item.id) ||
    !/^[0-9a-f]{64}$/.test(item.build) ||
    !item.title ||
    typeof item.description !== "string" ||
    !Array.isArray(item.pages) ||
    !Array.isArray(item.shortcodes) ||
    !Array.isArray(item.components) ||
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
  const fonts = createFontRegistry(item.fonts ?? []).all;
  if (fonts.some((font) => !font.id.startsWith(item.id + ".")))
    throw new Error("Invalid plugin font namespace");
  for (const definition of item.builderComponents ?? []) {
    if (!defineBuilderComponent(definition).type.startsWith(item.id + "."))
      throw new Error("Invalid builder component namespace");
  }
  return item;
}

export function packageFontsMatch(
  declarations: readonly FontDefinition[],
  manifest: PluginPackage,
): boolean {
  return (
    JSON.stringify(declarations) ===
    JSON.stringify(createFontRegistry(manifest.fonts ?? []).all)
  );
}

export function resolvePackageFonts(
  manifest: Pick<PluginPackage, "id" | "fonts">,
  origins?: PluginAssetOrigins,
): FontDefinition[] {
  const owner = { id: manifest.id, side: "frontend" } as const;
  return (manifest.fonts ?? []).map((font) => ({
    ...font,
    faces: (font.faces ?? []).flatMap((face) => {
      if (!face.src.startsWith("@")) return [face];
      const src = assetUrl(face.src, owner, origins);
      return src ? [{ ...face, src }] : [];
    }),
  }));
}

/** These public identities must be unique across installed packages, even before activation. */
export function validatePackageSet(manifests: readonly PluginPackage[]) {
  const identities = new Set<string>();
  for (const manifest of manifests) {
    const keys = [
      "plugin:" + manifest.id,
      ...manifest.components.map((id) => "component:" + id),
      ...manifest.pages.map((p) => "page:" + p.registration.id),
      ...manifest.shortcodes.flatMap(({ definition }) => [
        "shortcode-id:" + definition.id,
        "shortcode-name:" + definition.name,
      ]),
      ...(manifest.fonts ?? []).map((font) => "font:" + font.id),
      ...(manifest.builderComponents ?? []).map(
        (item) => "builder:" + item.type,
      ),
    ];
    for (const key of keys) {
      if (identities.has(key))
        throw new Error("Duplicate plugin contribution: " + key);
      identities.add(key);
    }
  }
}
