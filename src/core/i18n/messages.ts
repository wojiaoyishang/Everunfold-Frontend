import catalog from "./en.json";
import type { Locale } from "./locale";

export type MessageScope = "public" | "admin" | "backend";
export type CustomTranslations = Partial<
  Record<MessageScope, Record<string, Record<string, string>>>
>;

const placeholder = /(?<!\{)\{([^{}]+)\}(?!\})/g;

function interpolate(
  template: string,
  values?: Record<string, string | number>,
) {
  if (!values) return template;
  return template.replace(placeholder, (match, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : match,
  );
}

/** Resolve code-owned Chinese source strings with the language of the chosen translation. */
export function resolveMessage(
  source: string,
  locale: Locale,
  values?: Record<string, string | number>,
  custom?: CustomTranslations,
  scope: MessageScope = "public",
  customLocale: Locale = locale,
): { text: string; locale: Locale } {
  const customValue = custom?.[scope]?.[customLocale]?.[source];
  if (typeof customValue === "string" && customValue.trim()) {
    return { text: interpolate(customValue, values), locale: customLocale };
  }
  if (locale !== "zh-CN") {
    const english: Record<string, string> = catalog;
    if (Object.hasOwn(english, source))
      return { text: interpolate(english[source], values), locale: "en" };

    const numbered = /^(标题|区块|版本)\s*(\d+)$/.exec(source);
    if (numbered) {
      const label = english[numbered[1]];
      return {
        text: `${label ?? numbered[1]} ${numbered[2]}`,
        locale: label === undefined ? "zh-CN" : "en",
      };
    }
  }
  return { text: interpolate(source, values), locale: "zh-CN" };
}

/** Program strings only; article text and user-defined names never become keys. */
export function translate(...args: Parameters<typeof resolveMessage>): string {
  return resolveMessage(...args).text;
}
