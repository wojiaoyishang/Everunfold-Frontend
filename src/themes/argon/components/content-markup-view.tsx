"use client";

import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  type HTMLAttributes,
  type RefObject,
} from "react";

import { mountShortcodeScripts } from "@/core/shortcodes/scripts";
import { glossaryPopupAttribute } from "@/core/shortcodes/glossary";
import type { RenderShortcodes } from "@/core/shortcodes/configuration";
import type { ContentFeatures } from "@/core/rendering/features/model";
import { ThemeCodeFont } from "@/core/fonts/provider";
import { useMarkupEnhancements } from "../hooks/use-markup-enhancements";
import { useCodeTools } from "../hooks/use-code-tools";
import { ContentResources } from "./content-resources";
import {
  codeFontFace,
  codePreferenceStyle,
  useCodePreferences,
} from "./code-preferences";

const ShortcodeRegions = lazy(() =>
  import("./shortcode-regions").then((module) => ({
    default: module.ShortcodeRegions,
  })),
);
const GlossaryShortcodePopups = lazy(
  () => import("./glossary-shortcode-popups"),
);

type ContentMarkupViewProps = Omit<
  HTMLAttributes<HTMLDivElement>,
  "children" | "dangerouslySetInnerHTML"
> & {
  html: string;
  features: ContentFeatures;
  containerRef?: RefObject<HTMLDivElement | null>;
  codeTools?: boolean;
  preview?: boolean;
  shortcodes?: RenderShortcodes;
};

/** Shared safe body rendering and on-demand code/formula enhancement. */
export function ContentMarkupView({
  html,
  features,
  containerRef,
  codeTools = true,
  preview = false,
  shortcodes,
  className = "",
  style,
  ...attributes
}: ContentMarkupViewProps) {
  const localRoot = useRef<HTMLDivElement>(null);
  const root = containerRef ?? localRoot;
  const preferences = useCodePreferences();
  const tools = useCodeTools(root, html, preferences);
  const font = features.code ? codeFontFace(preferences) : "";

  useEffect(() => {
    const container = root.current;
    if (container && !preview) return mountShortcodeScripts(container);
  }, [html, preview, root]);

  useMarkupEnhancements(root, html, features);

  return (
    <>
      <ContentResources features={features} />
      {features.code && !font && <ThemeCodeFont />}
      {font && (
        <style data-code-font dangerouslySetInnerHTML={{ __html: font }} />
      )}
      <div
        {...attributes}
        ref={root}
        className={className}
        data-content-features
        data-code-light={preferences.light_scheme ?? "paper"}
        data-code-dark={preferences.dark_scheme ?? "slate"}
        data-code-numbers={preferences.line_numbers !== false}
        data-code-wrap-default={preferences.wrap ?? false}
        style={{
          ...(features.code ? codePreferenceStyle(preferences) : {}),
          ...style,
        }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {!preview && html.includes("data-shortcode-region=") && (
        <Suspense fallback={null}>
          <ShortcodeRegions root={root} html={html} />
        </Suspense>
      )}
      {html.includes(glossaryPopupAttribute + "=") && (
        <Suspense fallback={null}>
          <GlossaryShortcodePopups
            root={root}
            revision={html}
            shortcodes={shortcodes}
          />
        </Suspense>
      )}
      {codeTools ? tools : null}
    </>
  );
}
