import type { RelatedTerm, RelatedArticle } from "@/core/contracts/glossary";
import type { useT } from "@/core/i18n/provider";

export function articleLabel(
  article: RelatedArticle,
  t: ReturnType<typeof useT>,
) {
  if (article.reasons.includes("manual")) return t("手动关联");
  if (article.reasons.includes("link")) return t("正文引用");
  if (article.reasons.includes("mention")) return t("提及本词条");
  return t("共同标签：{tags}", {
    tags: article.shared_tags.slice(0, 2).join("、"),
  });
}

export function relationLabel(term: RelatedTerm, t: ReturnType<typeof useT>) {
  const reasons = term.reasons ?? [];
  const parts: string[] = [];
  if (term.source === "manual") parts.push(t("手动关联"));
  const incoming = reasons.includes("incoming");
  if (reasons.includes("outgoing")) {
    parts.push(incoming ? t("相互提及") : t("正文提及"));
  } else if (incoming) parts.push(t("提及本词条"));
  const tags = term.shared_tags ?? [];
  if (tags.length) {
    parts.push(
      t("共同标签：{tags}", {
        tags:
          tags.slice(0, 2).join("、") +
          (tags.length > 2 ? ` +${tags.length - 2}` : ""),
      }),
    );
  }
  return parts.join(" · ") || t("正文提及");
}
