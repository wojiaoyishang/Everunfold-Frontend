import { readPageSnapshot } from "@/core/i18n/server";
import { CodePage, codePageMetadata, type PageParameters } from "./code-page";

interface SearchProps {
  searchParams: Promise<PageParameters>;
}

export function codePageRoute(path: string) {
  return {
    async generateMetadata() {
      return codePageMetadata(await readPageSnapshot(), path);
    },
    async Page({ searchParams }: SearchProps) {
      const [snapshot, parameters] = await Promise.all([
        readPageSnapshot(),
        searchParams,
      ]);
      return (
        <CodePage snapshot={snapshot} path={path} parameters={parameters} />
      );
    },
  };
}

export function taxonomyPageRoute(kind: "category" | "tag") {
  return async function TaxonomyPage({
    params,
    searchParams,
  }: SearchProps & { params: Promise<{ slug: string }> }) {
    const [snapshot, { slug }, parameters] = await Promise.all([
      readPageSnapshot(),
      params,
      searchParams,
    ]);
    return (
      <CodePage
        snapshot={snapshot}
        path={`/${kind}/${slug}`}
        parameters={parameters}
      />
    );
  };
}
