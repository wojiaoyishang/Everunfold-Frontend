import "server-only";
import { currentPublicRequest, publicReadOnce } from "@/server/public-request";
import { cache } from "react";
import { readPageConfiguration } from "@/core/config/server";
import { projectGlossaryTermResources } from "@/core/content/public-resources";
import {
  readGlossaryDetail,
  readRelatedGlossaryArticles,
  type GlossaryContract,
} from "@/core/contracts/glossary";
import { RequestError } from "@/core/http/request";
import { readPublicResourceResolver } from "@/server/assets/current";

type GlossaryDetail = GlossaryContract["public_detail"]["data"];

export async function readTermArticles(id: string, language: string) {
  const { backend } = readPageConfiguration();
  try {
    const { data } = await readRelatedGlossaryArticles(
      backend.baseUrl,
      id,
      language,
      {
        timeoutMs: backend.requestTimeoutSeconds * 1000,
      },
    );
    if (data.term_id === id) return data.articles;
  } catch {
    // An unavailable recommendation feed must not interrupt a published term.
  }
  const request = currentPublicRequest();
  if (request) request.skipCache = true;
  return [];
}

export type GlossaryRead =
  | { status: "ready"; term: GlossaryDetail }
  | { status: "missing" | "unavailable" | "plugin-sync" };

export const readPublicGlossaryTerm = cache(
  (slug: string, language: string): Promise<GlossaryRead> =>
    publicReadOnce<GlossaryRead>(
      JSON.stringify(["term", slug, language]),
      async () => {
        const config = readPageConfiguration();
        try {
          const response = await readGlossaryDetail(
            config.backend.baseUrl,
            slug,
            language,
            {
              timeoutMs: config.backend.requestTimeoutSeconds * 1000,
            },
          );
          const resolve = await readPublicResourceResolver();
          return {
            status: "ready",
            term: projectGlossaryTermResources(response.data, resolve),
          };
        } catch (error) {
          if (error instanceof RequestError) {
            if (error.status === 404) return { status: "missing" };
            if (error.status === 503 && error.code === 50389)
              return { status: "plugin-sync" };
          }
          return { status: "unavailable" };
        }
      },
    ),
);
