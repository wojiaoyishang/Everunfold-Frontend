import type { ContentMetadata } from "@/core/content/types";
import type { CodePreferences } from "@/core/contracts/settings";
import type { GlossaryRuntimeOptions } from "@/core/glossary/runtime";
import type { ContentFeatures } from "@/core/rendering/features/model";
import type { BuilderRenderContext } from "../builder/content";
import { BuilderContent } from "./optional-content";
import { ArticleMedia } from "./article-media";
import { StaticContentMarkup } from "./content-markup-static";

type BodyContent = Pick<
  ContentMetadata,
  | "id"
  | "updated_at"
  | "edit_mode"
  | "component_document"
  | "show_image_viewer"
  | "media_urls"
>;

export function ReadingBody({
  content,
  rendered,
  interactive,
  glossary,
  code,
  builderContext,
  className = "article-content",
}: {
  content: BodyContent;
  rendered: { html: string; features: ContentFeatures };
  interactive: boolean;
  glossary?: GlossaryRuntimeOptions;
  code?: CodePreferences;
  builderContext?: BuilderRenderContext;
  className?: string;
}) {
  const activeGlossary = interactive ? glossary : undefined;
  const bodyClass = `${className} reading-body-font`;
  return (
    <ArticleMedia enabled={content.show_image_viewer !== false}>
      {content.edit_mode === "components" && content.component_document ? (
        <div className={bodyClass}>
          <BuilderContent
            document={content.component_document}
            preview={!interactive}
            context={{
              ...builderContext,
              contentId: interactive ? content.id : undefined,
              contentRevision: interactive ? content.updated_at : undefined,
              media: content.media_urls,
              glossary: activeGlossary,
            }}
          />
        </div>
      ) : (
        <StaticContentMarkup
          className={bodyClass}
          {...rendered}
          contentId={content.id}
          contentRevision={content.updated_at}
          glossary={activeGlossary}
          code={code}
        />
      )}
    </ArticleMedia>
  );
}
