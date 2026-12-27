import { Suspense } from "react";
import { siteShortcodes } from "@/core/shortcodes/configuration";
import { notFound } from "next/navigation";
import { readPageConfiguration } from "@/core/config/server";
import type { PublicSnapshot } from "@/core/content/types";
import {
  readPublicGlossaryTerm,
  readTermArticles,
} from "@/core/glossary/server";
import { glossaryTermPath } from "@/core/glossary/routes";
import { normalizeCatalog } from "@/core/i18n/catalog";
import { renderGlossaryContent } from "@/core/glossary/content";
import { resolveSeo, seoSite } from "@/core/seo/metadata";
import { canonicalPath, seoRouteFor, seoRoutes } from "@/core/seo/routes";
import { feedAlternates } from "@/core/seo/discovery";
import { StructuredData } from "@/core/seo/structured-data";
import { GlossaryDetailPage } from "@/themes/argon/glossary/detail";
import { ArticleRail } from "@/themes/argon/components/related-articles";

async function readTerm(snapshot: PublicSnapshot, slug: string) {
  const catalog = normalizeCatalog(
    snapshot.site.settings?.site.language_catalog,
  );
  const locale = snapshot.site.locale ?? catalog.default_code;
  const result = await readPublicGlossaryTerm(slug, locale);
  if (result.status === "missing") notFound();
  if (result.status !== "ready") throw new Error("Glossary detail unavailable");
  const term = result.term;
  const path = glossaryTermPath(term, catalog);
  const language = term.language === "*" ? catalog.default_code : term.language;
  const routes = seoRoutes(snapshot);
  const route = seoRouteFor(routes, term.id, language);
  const origin = readPageConfiguration().publicSiteUrl;
  const seo = resolveSeo(
    {
      ...term,
      kind: "glossary",
      language,
      path,
      canonical: route && canonicalPath(route, routes),
      indexable: locale === language && route?.eligible !== false,
      summary: term.summary,
      cover: term.feature_image?.original,
    },
    seoSite(snapshot.site),
    origin,
  );
  if (seo.metadata.alternates)
    seo.metadata.alternates.types = feedAlternates(snapshot.site, origin);
  return { term, seo, locale };
}

async function TermArticles({
  id,
  language,
  snapshot,
}: {
  id: string;
  language: string;
  snapshot: PublicSnapshot;
}) {
  const articles = await readTermArticles(id, language);
  if (!articles.length) return null;
  const covers = new Map(
    snapshot.contents
      .filter((entry) => entry.kind === "article")
      .map((entry) => [entry.id, entry.cover_url]),
  );
  const items = articles
    .filter((article) => /^\/(?![\/\\])/.test(article.path))
    .map(({ id, title, path }) => ({
      id,
      title,
      path,
      cover_url: covers.get(id) ?? null,
    }));
  return (
    <div className="article-followup">
      <ArticleRail items={items} title="相关文章" />
    </div>
  );
}

export async function glossaryTermMetadata(
  snapshot: PublicSnapshot,
  slug: string,
) {
  return (await readTerm(snapshot, slug)).seo.metadata;
}

export async function GlossaryTerm({
  snapshot,
  slug,
}: {
  snapshot: PublicSnapshot;
  slug: string;
}) {
  const { term, seo, locale } = await readTerm(snapshot, slug);
  const rendered = renderGlossaryContent(
    term,
    siteShortcodes(snapshot.site.settings, snapshot.site.locale),
  );
  return (
    <>
      <StructuredData data={seo.structured} />
      <GlossaryDetailPage
        id={term.id}
        title={term.title}
        summary={term.summary}
        aliases={term.aliases}
        tags={term.tags ?? []}
        featureImage={term.feature_image?.original}
        showImageViewer={term.show_image_viewer !== false}
        rendered={rendered}
        site={snapshot.site}
      />
      <Suspense key={term.id} fallback={null}>
        <TermArticles id={term.id} language={locale} snapshot={snapshot} />
      </Suspense>
    </>
  );
}
