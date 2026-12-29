import { inspectPublication } from "../content-management/publication-events";
import { RequestError } from "@/core/http/request";
import { randomUUID } from "@/core/browser/crypto";
import {
  createGlossaryTerm,
  updateGlossaryTerm,
  createGlossaryHook,
  type GlossaryContract,
} from "@/core/contracts/glossary";

export type GlossaryTerm = NonNullable<GlossaryContract["detail"]["data"]>;
export type TermFields = GlossaryContract["create"]["fields"];
export type PendingGlossaryHook = {
  hookId: string;
  operationId: string;
  failure?: "invalid" | "unconfirmed";
  fields: GlossaryContract["hook_create"]["fields"];
};

export const blankFields = (): TermFields => ({
  language: "*",
  slug: "",
  title: "",
  summary: "",
  feature_media_id: null,
  show_image_viewer: true,
  body: [
    {
      id: randomUUID(),
      type: "markdown",
      content: "",
    },
  ],
  aliases: [],
  tags: [],
  relations: [],
  article_relations: [],
  auto_match_title: true,
  match_rules: [],
  status: "draft",
});

export function slugify(value: string) {
  return value
    .normalize("NFKC")
    .trim()
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}

export function detailFields(value: GlossaryTerm): TermFields {
  return {
    language: value.language,
    slug: value.slug,
    title: value.title,
    summary: value.summary,
    feature_media_id: value.feature_media_id ?? null,
    allow_indexing: value.allow_indexing,
    seo_title: value.seo_title,
    seo_description: value.seo_description,
    seo_canonical_path: value.seo_canonical_path,
    seo_share_title: value.seo_share_title,
    seo_share_description: value.seo_share_description,
    seo_image_alt: value.seo_image_alt,
    seo_max_snippet: value.seo_max_snippet,
    seo_image_preview: value.seo_image_preview,
    seo_structured_data: value.seo_structured_data,
    share_image_media_id: value.share_image_media_id,
    show_image_viewer: value.show_image_viewer !== false,
    body: value.body.map((block) => ({ ...block })),
    aliases: value.aliases,
    tags: value.tags ?? [],
    relations: value.relations ?? [],
    article_relations: value.article_relations ?? [],
    auto_match_title: value.auto_match_title,
    match_rules: value.match_rules,
    status: value.status,
  };
}

/** Keep the same target and operation identity when retrying an unconfirmed write. */
export async function saveTermFields(
  baseUrl: string,
  csrfToken: string,
  term: { id: string; revision: number | null },
  fields: TermFields,
  operationId: string,
) {
  const payload = { fields, operation_id: operationId };
  const result =
    term.revision === null
      ? await createGlossaryTerm(
          baseUrl,
          { ...payload, term_id: term.id },
          csrfToken,
        )
      : await updateGlossaryTerm(
          baseUrl,
          term.id,
          { ...payload, expected_revision: term.revision },
          csrfToken,
        );
  if (result.data.workflow_id) {
    inspectPublication(
      { id: term.id, kind: "glossary", workflow_id: result.data.workflow_id },
      fields.title,
    );
  }
  return result.data;
}

/** Earlier hooks may already be committed. Only the unconfirmed suffix needs replay. */
export async function confirmPendingHooks(
  baseUrl: string,
  csrfToken: string,
  termId: string,
  hooks: PendingGlossaryHook[],
): Promise<PendingGlossaryHook[]> {
  for (const [index, hook] of hooks.entries()) {
    try {
      await createGlossaryHook(
        baseUrl,
        {
          operation_id: hook.operationId,
          hook_id: hook.hookId,
          term_id: termId,
          fields: hook.fields,
        },
        csrfToken,
      );
    } catch (cause) {
      const failure =
        cause instanceof RequestError && cause.status === 422
          ? "invalid"
          : "unconfirmed";
      return [{ ...hook, failure }, ...hooks.slice(index + 1)];
    }
  }
  return [];
}
