import type { CustomPageDefinition } from "@/core/pages/registration";
import type { FontDefinition } from "@/core/fonts/types";
import type { BuilderComponentDefinition } from "@/core/builder/types";

export interface PluginPackage {
  surface?: "admin";
  author?: string;
  homepage?: string;
  license?: string;
  preview?: string;
  readme?: string;
  version?: string;
  protocol: "plugin-package-3";
  sdk: 2;
  directory: string;
  id: string;
  title: string;
  description: string;
  build: string;
  development: boolean;
  entries: {
    node: string;
    server?: string;
    shared: string;
    browser?: string;
    css?: string;
  };
  assets: Record<string, { sha256: string; bytes: number }>;
}

/** Browser catalog contributions come from the successfully activated Node declaration. */
export type PublicPluginPackage = Omit<PluginPackage, "entries"> & {
  entries: Omit<PluginPackage["entries"], "node" | "server">;
  components: readonly string[];
  pages: readonly CustomPageDefinition[];
  fonts?: readonly FontDefinition[];
  builderComponents?: readonly BuilderComponentDefinition[];
};
export interface RuntimeCatalog {
  assetOrigins?: import("../asset-urls").PluginAssetOrigins;
  options?: Readonly<
    Record<string, Readonly<Record<string, string | boolean>>>
  >;
  protocol: "plugin-catalog-2";
  revision: string;
  theme: string;
  disabled: readonly string[];
  sharedDisabled?: readonly string[];
  sharedBuilds?: Readonly<Record<string, string>>;
  plugins: readonly PublicPluginPackage[];
  errors: readonly { directory: string; message: string }[];
  development: boolean;
}
