/** Node-only package reader, also used by the independent deployment watcher. */
import { createHash, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import {
  readFile,
  readdir,
  mkdir,
  rename,
  writeFile,
  lstat,
  realpath,
} from "node:fs/promises";
import path from "node:path";
import {
  parsePluginPackage,
  validatePackageSet,
} from "@/core/plugins/runtime/manifest";
import { createPluginRegistry } from "@/core/plugins/create-registry";
import type { FrontendPlugin } from "@/core/plugins/types";
import type {
  PluginPackage,
  PublicPluginPackage,
} from "@/core/plugins/runtime/types";

const nativeRequire = createRequire(import.meta.url);
const nativeModuleCache = Reflect.get(
  nativeRequire,
  "cache",
) as NodeJS.Dict<NodeModule>;
export const sha256 = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex");
interface InstalledPlugin {
  manifest: PluginPackage;
  source: string;
  asset: (name: string) => Promise<Uint8Array | undefined>;
  verify: () => Promise<AcceptedPlugin>;
}
export interface AcceptedPlugin {
  manifest: PluginPackage;
  nodeEntry: string;
  serverEntry?: string;
  files: ReadonlyMap<string, Uint8Array>;
}
interface ActivePlugin extends AcceptedPlugin {
  plugin: FrontendPlugin;
  registry: ReturnType<typeof createPluginRegistry>;
}
interface ReaderState {
  accepted: Map<string, InstalledPlugin>;
  signatures: Map<string, string>;
}
const roots = new Map<string, ReaderState>();
// An invalid replacement must not evict a previously activated, verified release.
const lastActive = new Map<string, ActivePlugin>();

async function immutableFile(file: string, data: Uint8Array) {
  const existing = await readFile(file).catch(() => null);
  if (existing?.equals(data)) return;
  await mkdir(path.dirname(file), { recursive: true });
  const staging = `${file}.${randomUUID()}.tmp`;
  await writeFile(staging, data);
  await rename(staging, file);
}
async function localBytes(
  directory: string,
  name: string,
  maximum = 16 * 1024 * 1024,
) {
  const file = path.join(directory, name);
  const info = await lstat(file);
  if (!info.isFile() || info.size > maximum || (await realpath(file)) !== file)
    throw new Error("Invalid plugin file");
  return readFile(file);
}
export function publicPackage(
  manifest: PluginPackage,
  registry?: ActivePlugin["registry"],
): PublicPluginPackage {
  const { shared, browser, css } = manifest.entries;
  return {
    ...manifest,
    entries: { shared, browser, css },
    components: registry?.componentNames ?? [],
    pages:
      registry?.pages.map(({ pluginId, ...page }) => {
        void pluginId;
        return page;
      }) ?? [],
    fonts: registry?.fonts ?? [],
    builderComponents: registry?.builderComponents ?? [],
  };
}
export function pluginAssetCache(
  cacheDirectory: string,
  manifest: PluginPackage,
  name: string,
) {
  const root =
    manifest.surface === "admin"
      ? path.join(cacheDirectory, ".admin-assets")
      : cacheDirectory;
  return path.resolve(root, manifest.directory, name);
}
function installedPackage(
  source: string,
  cacheDirectory: string,
  manifest: PluginPackage,
): InstalledPlugin {
  async function asset(name: string) {
    const expected = Object.hasOwn(manifest.assets, name)
      ? manifest.assets[name]
      : undefined;
    if (!expected) return;
    const bytes = await localBytes(source, name);
    if (bytes.length !== expected.bytes || sha256(bytes) !== expected.sha256)
      throw new Error("Plugin asset digest mismatch");
    await immutableFile(
      pluginAssetCache(cacheDirectory, manifest, name),
      bytes,
    );
    return bytes;
  }
  async function entry(name: string) {
    const bytes = await localBytes(source, name);
    if (!name.includes(`.${sha256(bytes)}.`))
      throw new Error("Plugin Node digest mismatch");
    const target = path.resolve(cacheDirectory, manifest.directory, name);
    await immutableFile(target, bytes);
    return target;
  }
  async function verify(): Promise<AcceptedPlugin> {
    const files = new Map<string, Uint8Array>();
    for (const name of Object.keys(manifest.assets))
      files.set(name, (await asset(name))!);
    return {
      manifest,
      files,
      nodeEntry: await entry(manifest.entries.node),
      serverEntry: manifest.entries.server
        ? await entry(manifest.entries.server)
        : undefined,
    };
  }
  let checked: Promise<AcceptedPlugin> | undefined;
  return {
    source,
    manifest,
    asset,
    verify() {
      return (checked ??= verify().catch((error) => {
        checked = undefined;
        throw error;
      }));
    },
  };
}

async function scanInstalledPlugins(directory: string, cacheDirectory: string) {
  directory = path.resolve(directory);
  let state = roots.get(directory);
  if (!state) {
    state = { accepted: new Map(), signatures: new Map() };
    roots.set(directory, state);
  }
  const errors: { directory: string; message: string }[] = [];
  const entries = await readdir(directory, { withFileTypes: true }).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return [];
      throw error;
    },
  );
  const present = new Set<string>();
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith(".")) continue;
    present.add(entry.name);
    if (!entry.isDirectory() || !/^[a-z][a-z0-9-]*$/.test(entry.name)) {
      errors.push({ directory: entry.name, message: "插件目录无效" });
      continue;
    }
    const source = path.join(directory, entry.name);
    try {
      const raw = await localBytes(source, "manifest.json", 512 * 1024);
      const signature = sha256(raw);
      if (
        state.signatures.get(entry.name) === signature &&
        state.accepted.has(entry.name)
      )
        continue;
      const manifest = parsePluginPackage(
        JSON.parse(raw.toString()),
        entry.name,
      );
      if (process.env.NODE_ENV === "production" && manifest.development)
        throw new Error(
          "Development packages cannot be installed in production",
        );
      const { build, ...unsigned } = manifest;
      if (sha256(JSON.stringify(unsigned)) !== build)
        throw new Error("Plugin manifest digest mismatch");
      validatePackageSet(
        [...state.accepted.values()]
          .filter((other) => other.manifest.directory !== manifest.directory)
          .map((other) => other.manifest)
          .concat(manifest),
      );
      const candidate = installedPackage(source, cacheDirectory, manifest);
      state.accepted.set(entry.name, candidate);
      state.signatures.set(entry.name, signature);
    } catch (error) {
      void error;
      errors.push({
        directory: entry.name,
        message: state.accepted.has(entry.name)
          ? "更新未完成或校验失败，继续使用上次可用构建"
          : "插件包尚未就绪或不兼容",
      });
    }
  }
  for (const name of state.accepted.keys())
    if (!present.has(name)) {
      lastActive.delete(state.accepted.get(name)!.source);
      state.accepted.delete(name);
      state.signatures.delete(name);
    }
  return { packages: [...state.accepted.values()], errors };
}

const reading = new Map<
  string,
  Promise<Awaited<ReturnType<typeof scanInstalledPlugins>>>
>();
/** Coalesce overlapping scans so an earlier request cannot publish over a newer accepted set. */
export function readPluginManifests(directory: string, cacheDirectory: string) {
  const key = path.resolve(directory);
  const previous = reading.get(key);
  if (previous) return previous;
  const pending = scanInstalledPlugins(key, cacheDirectory).finally(() => {
    reading.delete(key);
  });
  reading.set(key, pending);
  return pending;
}

/** Explicit offline verification before publishing a complete set of packages. */
export async function readInstalledPlugins(
  directory: string,
  cacheDirectory: string,
) {
  const installed = await readPluginManifests(directory, cacheDirectory);
  const packages: AcceptedPlugin[] = [];
  const errors = [...installed.errors];
  for (const candidate of installed.packages) {
    try {
      packages.push(await candidate.verify());
    } catch {
      errors.push({
        directory: candidate.manifest.directory,
        message: "插件包校验失败",
      });
    }
  }
  return { packages, errors };
}

function claimContributions(
  registry: ActivePlugin["registry"],
  claimed: Set<string>,
) {
  const keys = [
    ...registry.pages.map((page) => "page:" + page.registration.id),
    ...registry.componentNames.map((name) => "component:" + name),
    ...registry.fonts.map((font) => "font:" + font.id),
    ...registry.builderComponents.map((item) => "builder:" + item.type),
    ...registry.shortcodes.flatMap(({ definition }) => [
      "shortcode-id:" + definition.id,
      "shortcode-name:" + definition.name,
    ]),
  ];
  if (keys.some((key) => claimed.has(key))) return false;
  for (const key of keys) claimed.add(key);
  return true;
}

/** Catalog discovery, asset serving and inventory can inspect verified packages without executing them. */
export async function activateInstalledPlugins(
  installed: {
    packages: InstalledPlugin[];
    errors: { directory: string; message: string }[];
  },
  enabled: (manifest: PluginPackage) => boolean,
) {
  const active: ActivePlugin[] = [];
  const errors = [...installed.errors];
  const claimed = new Set<string>();
  for (const candidate of installed.packages) {
    const { manifest } = candidate;
    if (!enabled(manifest)) continue;
    const directory = candidate.source;
    const previous = lastActive.get(directory);
    try {
      const verified = await candidate.verify();
      const current = lastActive.get(directory);
      const loaded =
        current?.manifest.build === manifest.build
          ? current
          : activatePackage(verified);
      if (!claimContributions(loaded.registry, claimed))
        throw new Error("Conflicting active plugin contribution");
      active.push(loaded);
      lastActive.set(directory, loaded);
    } catch {
      const compatible =
        previous?.manifest.id === manifest.id &&
        previous.manifest.surface === manifest.surface &&
        claimContributions(previous.registry, claimed);
      if (compatible) active.push(previous);
      errors.push({
        directory: manifest.directory,
        message: compatible
          ? "插件声明无效，继续使用上次可用构建"
          : "插件声明无效",
      });
    }
  }
  return { packages: active, errors };
}
function activatePackage(candidate: AcceptedPlugin): ActivePlugin {
  const { manifest, nodeEntry: nodeFile } = candidate;
  delete nativeModuleCache[nodeFile];
  const plugin = (
    nativeRequire(/* turbopackIgnore: true */ nodeFile) as {
      default: FrontendPlugin;
    }
  ).default;
  delete nativeModuleCache[nodeFile];
  const registry = createPluginRegistry([plugin], []);
  if (plugin.id !== manifest.id || plugin.surface !== manifest.surface)
    throw new Error("Plugin declaration mismatch");
  return { ...candidate, plugin, registry };
}
