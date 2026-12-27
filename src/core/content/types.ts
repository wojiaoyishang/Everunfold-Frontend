import type { PublicSnapshot as StoredSnapshot } from "@/core/contracts/public";

import type { CachePolicy, PublicSettings } from "@/core/contracts/settings";
export type Site = StoredSnapshot["site"] & {
  locale?: string;
  contentLocales?: Record<string, string>;
  registeredPagePaths?: string[];
  unavailablePluginPagePaths?: string[];
  contentTranslations?: Record<
    string,
    NonNullable<StoredSnapshot["contents"][number]["translations"]>
  >;
  navigationResources?: Record<string, string>;
  settings?: PublicSettings;
  settingsRevision?: number;
  cachePolicy?: CachePolicy;
};
export type PublicSnapshot = Omit<StoredSnapshot, "site" | "contents"> & {
  site: Site;
  contents: Content[];
};
export type Content = StoredSnapshot["contents"][number] & {
  coverKey?: string;
};
/** Presentation metadata safe to cross a server/client boundary without source blocks. */
export type ContentMetadata = Omit<Content, "content">;
export type ReadableContent = Omit<Content, "kind">;
export type ReadableContentMetadata = Omit<ReadableContent, "content">;
export type Taxonomy = PublicSnapshot["taxonomies"][number];
export type PublicComment = PublicSnapshot["comments"][string][number];
