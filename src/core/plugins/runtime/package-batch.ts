import type { PublicPluginPackage } from "./types";

export async function stagePackageBatch<T extends { build: string }>(
  packages: readonly PublicPluginPackage[],
  current: ReadonlyMap<string, T>,
  next: Map<string, T>,
  load: (plugin: PublicPluginPackage) => Promise<T>,
  signal: AbortSignal,
  onFailure: (id: string, previous: T | undefined) => void,
  sharedBuilds?: Readonly<Record<string, string>>,
) {
  for (const plugin of packages) {
    signal.throwIfAborted();
    const previous = current.get(plugin.id);
    if (previous?.build === plugin.build) {
      next.set(plugin.id, previous);
      continue;
    }
    try {
      next.set(plugin.id, await load(plugin));
    } catch (error) {
      if (signal.aborted) throw error;
      const fallback = sharedBuilds?.[plugin.id] ? undefined : previous;
      if (fallback) next.set(plugin.id, fallback);
      onFailure(plugin.id, fallback);
    }
  }
  signal.throwIfAborted();
  return packages.every(({ id, build }) => next.get(id)?.build === build);
}

export function packageRegistryKey(
  revision: string,
  loaded: ReadonlyMap<string, { build: string }>,
  complete: boolean,
) {
  // A retry can recover a package without changing the catalog revision.
  return complete
    ? revision
    : JSON.stringify([
        revision,
        [...loaded].map(([id, item]) => [id, item.build]),
      ]);
}
