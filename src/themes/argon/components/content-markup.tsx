"use client";
import { lazy, Suspense, useRef } from "react";
import type { ContentFeatures } from "@/core/rendering/features/model";
import type { GlossaryRuntimeOptions } from "@/core/glossary/runtime";
import type { RenderShortcodes } from "@/core/shortcodes/configuration";
import { useDeferredGlossary } from "../hooks/use-deferred-glossary";
import { ContentMarkupView } from "./content-markup-view";

const GlossaryTooltips = lazy(() => import("./glossary-tooltips"));

export function ContentMarkup({
  html,
  features,
  className = "",
  contentId,
  contentRevision,
  glossary,
  shortcodes,
}: {
  html: string;
  features: ContentFeatures;
  className?: string;
  contentId?: string;
  contentRevision?: string;
  glossary?: GlossaryRuntimeOptions;
  shortcodes?: RenderShortcodes;
}) {
  const root = useRef<HTMLDivElement>(null);
  const loadGlossary = useDeferredGlossary(
    Boolean(glossary?.auto_match && glossary.show_tooltips),
    contentId,
    contentRevision,
  );
  return (
    <>
      <ContentMarkupView
        containerRef={root}
        html={html}
        features={features}
        className={className}
        shortcodes={shortcodes}
        data-glossary-enabled={Boolean(
          glossary?.auto_match && glossary.show_tooltips && contentId,
        )}
        data-glossary-loaded={loadGlossary}
      />
      {loadGlossary && glossary && contentId && contentRevision && (
        <Suspense fallback={null}>
          <GlossaryTooltips
            root={root}
            contentId={contentId}
            revision={contentRevision}
            options={glossary}
          />
        </Suspense>
      )}
    </>
  );
}
