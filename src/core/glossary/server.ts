import "server-only";
import { cache } from "react";
import { readPageConfiguration } from "@/core/config/server";
import { projectGlossaryTermResources } from "@/core/content/public-resources";
import {
  readGlossaryDetail,
  type GlossaryContract,
} from "@/core/contracts/glossary";
import { RequestError } from "@/core/http/request";
import { readPublicResourceResolver } from "@/server/assets/current";

type GlossaryDetail = GlossaryContract["public_detail"]["data"];

export type GlossaryRead =
  | { status: "ready"; term: GlossaryDetail }
  | { status: "missing" | "unavailable" | "plugin-sync" };

export const readPublicGlossaryTerm = cache(
  async (slug: string, language: string): Promise<GlossaryRead> => {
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
);
