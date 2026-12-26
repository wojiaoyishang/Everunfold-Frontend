import type { DraftFields } from "@/core/contracts/content-admin";

// Tab scope keeps two simultaneous /new editors independent, even for the same account.
export function readNewDraft(key: string) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (
      !saved ||
      typeof saved.title !== "string" ||
      typeof saved.excerpt !== "string" ||
      !Array.isArray(saved.body) ||
      saved.body.length > 128 ||
      !saved.body.every(
        (block: DraftFields["body"][number]) =>
          block &&
          typeof block.content === "string" &&
          typeof block.id === "string" &&
          (block.type === undefined ||
            block.type === "markdown" ||
            block.type === "html"),
      ) ||
      !saved.settings ||
      typeof saved.settings !== "object"
    )
      return null;
    const fields: DraftFields = {
      title: saved.title,
      excerpt: saved.excerpt,
      body: saved.body,
      settings: saved.settings,
      access_password: null,
    };
    return {
      fields,
      language: typeof saved.language === "string" ? saved.language : "",
    };
  } catch {
    return null;
  }
}

export function saveNewDraft(
  key: string,
  fields: DraftFields | null,
  language = "",
) {
  try {
    if (fields)
      sessionStorage.setItem(
        key,
        JSON.stringify({
          language,
          title: fields.title ?? "",
          excerpt: fields.excerpt ?? "",
          body: fields.body,
          settings: fields.settings ?? {},
        }),
      );
    else sessionStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
