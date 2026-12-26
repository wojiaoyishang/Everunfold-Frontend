import { ArticleAgeNotice } from "./article-age-notice";
import type { BuilderRenderContext } from "../builder/content";
import type { ContentMetadata } from "@/core/content/types";
import type { ContentFeatures } from "@/core/rendering/features/model";
import {
  ArticleAfterword,
  articleDisplay as resolveDisplay,
  readingMinutes,
} from "./article-reading";
import { ReadingBody } from "./reading-body";
import { ReaderArticle } from "./reader/immersive";
import {
  ServerThemeComponent,
  ServerThemeSlot,
} from "@/core/extensions/server-components";
import { ArticleActions } from "./article-actions";
import { ArticleTags } from "./article-tags";
import { authoredStyle } from "./authored-style";
import type { GlossaryRuntimeOptions } from "@/core/glossary/runtime";
import type {
  ArticleDisplayPreferences,
  CodePreferences,
} from "@/core/contracts/settings";

type ArticleCardProps = {
  theme: string;
  content: ContentMetadata;
  rendered: { html: string; features: ContentFeatures };
  interactive?: boolean;
  glossary?: GlossaryRuntimeOptions;
  articleDisplay?: ArticleDisplayPreferences;
  code?: CodePreferences;
  builderContext?: BuilderRenderContext;
};

/** The reading surface is shared by publication and authorized draft previews. */
export function ArticleCard({
  theme,
  content,
  rendered,
  interactive = true,
  glossary,
  articleDisplay,
  code,
  builderContext,
}: ArticleCardProps) {
  const display = resolveDisplay(content, articleDisplay);
  const authored = authoredStyle(`article-${content.id}`, content.extra_css);
  return (
    <article
      className="surface article-card"
      lang={content.language}
      data-article-layout={content.article_layout}
      {...authored.scope}
    >
      {authored.style}
      <ServerThemeSlot
        theme={theme}
        name="article.header.before"
        context={{ content, preview: !interactive }}
      />
      <ServerThemeComponent
        theme={theme}
        name="public.article.header"
        content={content}
        interactive={interactive}
        liveMetrics={interactive}
        display={display}
        minutes={readingMinutes(rendered.html, display)}
      />
      <ServerThemeSlot
        theme={theme}
        name="article.header.after"
        context={{ content, preview: !interactive }}
      />
      <ServerThemeSlot
        theme={theme}
        name="article.body.before"
        context={{ content, preview: !interactive }}
      />
      <ServerThemeComponent
        theme={theme}
        name="public.article.body"
        content={content}
        rendered={rendered}
        interactive={interactive}
        glossary={glossary}
        articleDisplay={display}
        code={code}
        builderContext={builderContext}
      />
      <ServerThemeSlot
        theme={theme}
        name="article.body.after"
        context={{ content, preview: !interactive }}
      />
    </article>
  );
}

export function ArticleBody({
  content,
  rendered,
  interactive = true,
  glossary,
  articleDisplay,
  code,
  builderContext,
}: ArticleCardProps) {
  return (
    <div className="article-body">
      <ArticleAgeNotice content={content} display={articleDisplay} />
      <ReaderArticle
        key={content.id}
        enabled={
          interactive &&
          content.kind === "article" &&
          content.edit_mode !== "components" &&
          articleDisplay?.show_reader !== false
        }
        id={content.id}
        title={content.title}
        revision={content.updated_at}
      >
        <ReadingBody
          content={content}
          rendered={rendered}
          interactive={interactive}
          glossary={glossary}
          builderContext={builderContext}
          code={code}
        />
      </ReaderArticle>
      <ArticleAfterword content={content} display={articleDisplay} />
      <ArticleTags tags={content.tags} />
      {interactive && articleDisplay?.show_share !== false && (
        <ArticleActions
          path={content.path}
          title={content.title}
          commentsOpen={
            articleDisplay?.show_comments !== false &&
            (content.comments_open ?? true)
          }
        />
      )}
    </div>
  );
}
