"use client";
import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useState,
  type RefObject,
} from "react";
import type { ContentFeatures } from "@/core/rendering/features/model";
import type { GlossaryRuntimeOptions } from "@/core/glossary/runtime";
import { useMarkupEnhancements } from "../hooks/use-markup-enhancements";
import { useCodeTools } from "../hooks/use-code-tools";
import {
  codeFontFace,
  codePreferenceStyle,
  useCodePreferences,
} from "./code-preferences";
import { ThemeCodeFont } from "@/core/fonts/provider";

const GlossaryTooltips = lazy(() => import("./glossary-tooltips"));
const GlossaryFootnotes = lazy(() => import("./glossary-footnotes"));
const GlossaryShortcodePopups = lazy(
  () => import("./glossary-shortcode-popups"),
);

export function ContentMarkupEnhancer({
  targetId,
  features,
  contentId,
  revision,
  glossary,
  codeTools = true,
  hasGlossaryShortcodes = false,
}: {
  targetId: string;
  features: ContentFeatures;
  contentId?: string;
  revision?: string;
  glossary?: GlossaryRuntimeOptions;
  codeTools?: boolean;
  hasGlossaryShortcodes?: boolean;
}) {
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  const root = useMemo<RefObject<HTMLDivElement | null>>(
    () => ({ current: target }),
    [target],
  );
  const preferences = useCodePreferences();
  const tools = useCodeTools(root, revision ?? "", preferences);
  const font = features.code ? codeFontFace(preferences) : "";
  const [loadGlossary, setLoadGlossary] = useState(false);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const node = document.getElementById(targetId);
      setTarget(node instanceof HTMLDivElement ? node : null);
    });
    return () => cancelAnimationFrame(frame);
  }, [targetId]);

  useEffect(() => {
    const node = document.getElementById(targetId);
    if (!node) return;
    node.dataset.contentFeatures = "";
    node.dataset.codeLight = preferences.light_scheme ?? "paper";
    node.dataset.codeDark = preferences.dark_scheme ?? "slate";
    node.dataset.codeNumbers = String(preferences.line_numbers !== false);
    node.dataset.codeWrapDefault = String(preferences.wrap ?? false);
    for (const [name, value] of Object.entries(
      codePreferenceStyle(preferences),
    ))
      if (typeof value === "string" || typeof value === "number")
        node.style.setProperty(name, String(value));
  }, [preferences, targetId, target]);

  useMarkupEnhancements(root, revision, features);

  useEffect(() => {
    if (
      !target ||
      !glossary?.auto_match ||
      (!glossary.show_tooltips && !glossary.show_footnotes) ||
      !contentId ||
      !revision
    )
      return;
    let frame = 0;
    let timer: number | null = null;
    const start = () => setLoadGlossary(true);
    const idleWindow = window as Window & {
      requestIdleCallback?: Window["requestIdleCallback"];
      cancelIdleCallback?: Window["cancelIdleCallback"];
    };
    if (typeof idleWindow.requestIdleCallback === "function") {
      frame = idleWindow.requestIdleCallback(start, { timeout: 1200 });
      return () => idleWindow.cancelIdleCallback?.(frame);
    }
    timer = window.setTimeout(start, 350);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [
    contentId,
    glossary?.auto_match,
    glossary?.show_footnotes,
    glossary?.show_tooltips,
    revision,
    target,
  ]);

  useEffect(() => {
    const node = document.getElementById(targetId);
    if (node) node.dataset.glossaryLoaded = String(loadGlossary);
  }, [loadGlossary, targetId]);

  return (
    <>
      {features.code && !font && <ThemeCodeFont />}
      {font && (
        <style data-code-font dangerouslySetInnerHTML={{ __html: font }} />
      )}
      {codeTools ? tools : null}
      {target && hasGlossaryShortcodes && (
        <Suspense fallback={null}>
          <GlossaryShortcodePopups root={root} revision={revision} />
        </Suspense>
      )}
      {loadGlossary && glossary && contentId && revision && (
        <Suspense fallback={null}>
          {glossary.show_tooltips && (
            <GlossaryTooltips
              root={root}
              contentId={contentId}
              revision={revision}
              options={glossary}
            />
          )}
          {glossary.show_footnotes && (
            <GlossaryFootnotes contentId={contentId} revision={revision} />
          )}
        </Suspense>
      )}
    </>
  );
}
