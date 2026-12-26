import type { LanguageCatalog } from "@/core/i18n/catalog";
import type { PublicSnapshot } from "@/core/content/types";
import { unprefixedPath } from "@/core/i18n/locale";
import type { AuthUser } from "@/core/contracts/auth";
import { can } from "@/core/accounts/permissions";

export function glossaryEditorId(value: string | null) {
  return value && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)
    ? value.toLowerCase()
    : null;
}

export function glossaryEditHref(id: string, user: AuthUser | null) {
  const target = glossaryEditorId(id);
  return target &&
    user &&
    can(user, "content:read", null) &&
    can(user, "content:write", null)
    ? `/admin/glossary?term=${target}`
    : null;
}

export function glossarySlug(path: string, catalog: LanguageCatalog) {
  const match = /^\/glossary\/([^/]+)\/?$/.exec(unprefixedPath(path, catalog));
  return match ? decodeGlossarySlug(match[1]) : undefined;
}

export function decodeGlossarySlug(segment: string): string | undefined {
  try {
    const slug = decodeURIComponent(segment);
    if (slug && !/[\s/?#%<>\\]/.test(slug) && slug !== "." && slug !== "..")
      return slug;
  } catch {
    return undefined;
  }
}

export function glossaryTermPath(
  term: { slug: string; language: string },
  catalog: LanguageCatalog,
) {
  const language = term.language === "*" ? catalog.default_code : term.language;
  const route = catalog.languages.find(
    (item) => item.code === language && item.enabled,
  );
  return route
    ? `${route.prefix}/glossary/${encodeURIComponent(term.slug)}`
    : undefined;
}

export function publishedGlossaryTerm(
  snapshot: PublicSnapshot,
  slug: string,
  language: string,
) {
  return snapshot.glossary?.find(
    (term) =>
      term.slug === slug &&
      (term.language === language || term.language === "*"),
  );
}
