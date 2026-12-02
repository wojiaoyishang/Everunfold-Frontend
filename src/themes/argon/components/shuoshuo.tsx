import { contentGlossaryOptions } from "@/core/glossary/activation";
import { siteShortcodes } from "@/core/shortcodes/configuration";
import { builderEntries } from "@/core/builder/document";
import { UiText } from "@/core/i18n/provider";
import type { FeedEntry } from "@/core/content/presentation";
import type { PublicSnapshot } from "@/core/content/types";
import { contentMetadata } from "@/core/content/client-data";
import { renderContentForReader } from "@/core/rendering/render-content-server";
import {
  ServerThemeComponent,
  ServerThemeTemplate,
} from "@/core/extensions/server-components";
import { PagePresentation } from "./route-state";
import { CommentSection } from "./comments/comment-section";
import type { BuilderRenderContext } from "../builder/content";
import type { GlossaryRuntimeOptions } from "@/core/glossary/runtime";

export async function ShuoshuoCard({
  theme,
  entry,
  detail = false,
  glossary,
  builderContext,
}: {
  theme: string;
  entry: FeedEntry;
  detail?: boolean;
  glossary?: GlossaryRuntimeOptions;
  builderContext?: BuilderRenderContext;
}) {
  const rendered = await renderContentForReader(entry.content);
  return (
    <ServerThemeComponent
      theme={theme}
      name="public.shuoshuo.card"
      entry={{
        ...entry,
        content: contentMetadata(entry.content),
      }}
      detail={detail}
      rendered={rendered}
      glossary={glossary}
      builderContext={builderContext}
    />
  );
}

export function ShuoshuoDetail({
  theme,
  entry,
  snapshot,
}: {
  theme: string;
  entry: FeedEntry;
  snapshot: PublicSnapshot;
}) {
  const content = entry.content;
  const inlineComments =
    content.edit_mode === "components" &&
    content.component_document &&
    builderEntries(content.component_document.nodes).some(
      (node) => node.type === "core.comments",
    );
  const comments = (
    <CommentSection
      key={content.id}
      contentId={entry.example ? undefined : content.id}
      open={content.comments_open}
      comments={snapshot.comments[content.id] ?? []}
      path={content.path}
    />
  );
  return (
    <>
      <PagePresentation site={snapshot.site} id={entry.content.id} />
      <ServerThemeTemplate
        theme={theme}
        name="shuoshuo"
        context={{
          site: snapshot.site,
          content: entry.content,
          path: entry.content.path,
        }}
      >
        {entry.example && (
          <p className="preview-notice">
            <UiText text="说说效果预览 · 以下内容为虚构样例，正式内容将在后续导入。" />
          </p>
        )}
        <ShuoshuoCard
          theme={theme}
          entry={entry}
          detail
          builderContext={{
            shortcodes: siteShortcodes(
              snapshot.site.settings,
              snapshot.site.locale,
            ),
            comments: inlineComments ? comments : undefined,
          }}
          glossary={contentGlossaryOptions(snapshot.site, content)}
        />
        {!inlineComments && comments}
      </ServerThemeTemplate>
    </>
  );
}
