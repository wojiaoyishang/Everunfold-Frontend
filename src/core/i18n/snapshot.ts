import {
  localePath,
  isLocaleRoute,
  unprefixedPath,
  type Locale,
} from "./locale";
import type { MenuItem } from "@/core/contracts/settings";
import type { Content, PublicSnapshot } from "@/core/content/types";
import { normalizePath } from "@/core/content/urls";
import { normalizeCatalog } from "./catalog";
import { pageLanguages } from "@/core/pages/languages";
import { registeredPageLanguages } from "@/core/pages/registered-languages";

export function snapshotLocale(snapshot: PublicSnapshot): Locale {
  return (
    snapshot.site.locale ??
    normalizeCatalog(snapshot.site.settings?.site.language_catalog).default_code
  );
}

/** Pick one published member per group before pagination, preserving real paths. */
export function languageContents<
  T extends Pick<
    Content,
    "id" | "language" | "translation_group_id" | "translations"
  >,
>(contents: readonly T[], locale: Locale): T[] {
  const groups = new Map<string, T[]>();
  for (const item of contents) {
    const key = item.translation_group_id || item.id;
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }
  return [...groups.values()].map(
    (items) =>
      items.find((item) => item.language === locale) ??
      items.find((item) =>
        item.translations?.some(
          (member) => member.id === item.id && member.is_original,
        ),
      ) ??
      items[0],
  );
}
export function localizedSnapshot(
  snapshot: PublicSnapshot,
  locale: Locale,
  route?: string,
): PublicSnapshot {
  const pages = (snapshot.pages ?? []).filter(
    (page) => page.source === "custom" && page.language,
  );
  const resources: Record<string, string> = {};
  const catalog = normalizeCatalog(
    snapshot.site.settings?.site.language_catalog,
  );
  const occupied = new Set(
    [...snapshot.contents, ...(snapshot.pages ?? [])].map((item) =>
      normalizePath(item.path),
    ),
  );
  const registered = (snapshot.pages ?? []).flatMap((page) => {
    const variants = registeredPageLanguages(page, catalog, occupied);
    return variants.length
      ? [page.path, ...variants.map((item) => item.path)].map((path) => ({
          path,
          variants,
        }))
      : [];
  });
  // Do not serialize unrelated IDs, paths and singleton translations into each
  // client boundary. Explicit menus and the current route must survive filtering.
  const references = new Set<string>();
  const paths = new Set<string>(route ? [normalizePath(route)] : []);
  function collect(menu?: readonly MenuItem[] | null) {
    for (const item of menu ?? []) {
      if (item.reference)
        references.add(`${item.reference.kind}:${item.reference.id}`);
      if (item.href) paths.add(normalizePath(item.href.split(/[?#]/, 1)[0]));
      collect(item.children);
    }
  }
  const settings = snapshot.site.settings;
  collect(settings?.theme?.navigation ?? settings?.site.navigation);
  collect(settings?.theme?.sidebar_navigation?.menu);
  const contents =
    route === undefined
      ? snapshot.contents
      : snapshot.contents.filter((item) => {
          const path = normalizePath(item.path);
          return (
            paths.has(path) ||
            references.has(`${item.kind}:${item.id}`) ||
            (item.translations?.length ?? 0) > 1 ||
            item.language !== localePath(path, catalog) ||
            isLocaleRoute(unprefixedPath(path, catalog))
          );
        });
  for (const item of contents) {
    if (route !== undefined && !references.has(`${item.kind}:${item.id}`))
      continue;
    resources[`${item.kind}:${item.id}`] =
      item.translations?.find((member) => member.language === locale)?.path ??
      item.path;
  }
  for (const page of snapshot.pages ?? []) {
    resources[`page:${page.id}`] =
      [
        ...pageLanguages(snapshot, page),
        ...registeredPageLanguages(page, catalog, occupied),
      ].find((member) => member.language === locale)?.path ?? page.path;
  }
  return {
    ...snapshot,
    site: {
      ...snapshot.site,
      locale,
      navigationResources: resources,
      unavailablePluginPagePaths: [
        ...new Set(
          (snapshot.site.unavailablePluginPagePaths ?? []).flatMap((path) => [
            normalizePath(path),
            ...catalog.languages
              .filter((language) => language.enabled && language.prefix)
              .map((language) => normalizePath(language.prefix + path)),
          ]),
        ),
      ].filter((path) => !occupied.has(path)),
      registeredPagePaths: (snapshot.pages ?? [])
        .filter((page) => page.source === "registered")
        .flatMap((page) => [
          normalizePath(page.path),
          ...registeredPageLanguages(page, catalog, occupied).map((variant) =>
            normalizePath(variant.path),
          ),
        ]),
      contentLocales: Object.fromEntries(
        [...contents, ...pages]
          .map((item) => [normalizePath(item.path), item.language!])
          .concat(
            registered.map((item) => [
              normalizePath(item.path),
              item.variants.find((member) => member.path === item.path)
                ?.language ?? catalog.default_code,
            ]),
          ),
      ),
      contentTranslations: Object.fromEntries([
        ...contents.map((item) => [
          normalizePath(item.path),
          item.translations?.length
            ? item.translations
            : [
                {
                  id: item.id,
                  path: item.path,
                  language: item.language,
                  access: item.access ?? "public",
                  is_original: true,
                },
              ],
        ]),
        ...pages.map((page) => [
          normalizePath(page.path),
          pageLanguages(snapshot, page),
        ]),
        ...registered.map((item) => [normalizePath(item.path), item.variants]),
      ]),
    },
  };
}
