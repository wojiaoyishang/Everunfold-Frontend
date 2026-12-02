import { createPluginRegistry } from "../create-registry";
import type { PluginAssetOrigins } from "../asset-urls";
import type { FrontendPlugin } from "../types";

export type PluginRegistry = ReturnType<typeof createPluginRegistry>;
interface RuntimeStore {
  key: string;
  assetOrigins: PluginAssetOrigins;
  all: PluginRegistry;
  active: PluginRegistry;
  disabled: ReadonlySet<string>;
}
const initial = (): RuntimeStore => ({
  key: "",
  assetOrigins: {},
  all: createPluginRegistry([]),
  active: createPluginRegistry([]),
  disabled: new Set(),
});
const root = globalThis as typeof globalThis & {
  __everunfoldPluginStore?: RuntimeStore;
};
export const runtimeStore = () => (root.__everunfoldPluginStore ??= initial());

export function installRuntimePlugins(
  plugins: readonly FrontendPlugin[],
  disabled: readonly string[],
  key: string,
  assetOrigins: PluginAssetOrigins = {},
) {
  const current = runtimeStore();
  if (current.key === key) return;
  const active = createPluginRegistry(
    plugins.filter((plugin) => !disabled.includes(plugin.id)),
  );
  root.__everunfoldPluginStore = {
    key,
    assetOrigins,
    all: active,
    active,
    disabled: new Set(disabled),
  };
}
