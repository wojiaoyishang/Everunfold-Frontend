import assert from "node:assert/strict";
import test from "node:test";
import {
  createResourceResolver,
  type ResolveResource,
} from "@/core/assets/urls";
import { contentSeo } from "@/core/content/metadata";
import { publicFeed } from "@/core/content/presentation";
import {
  projectGlossaryTermResources,
  projectPublicResources,
} from "@/core/content/public-resources";
import { renderGlossaryContent } from "@/core/glossary/content";
import { renderContent } from "@/core/rendering/content";
import { themeProfile } from "@/core/settings/theme-options";
import { resolveCdnResource } from "../src/plugins/cdn/resources";
import { content, snapshot } from "./fixtures";

const imageId = "d96e65e5-718e-5b41-aa17-4d083a0dc793";
const fontId = "d56afa3b-51d9-4c84-9360-c4d97f37b55f";
const image = `/media/2026/11/${imageId}/original.png`;
const variant = `/media/2026/11/${imageId}/original.webp`;
const font = `/media/2026/11/${fontId}/original.woff2`;
const external = `https://external.example.test${image}`;
const themeBackground = "/themes/argon/background/campfire.webp";
const markdown = {
  id: "body",
  type: "markdown" as const,
  content: `![Selected image](site://media/${imageId})\n\n![External image](${external})`,
};
const cdnUrl = (url: string) =>
  url.replace(/^\/media\//, "https://media.example.test/uploads/");

function recordingResolver() {
  const calls: Parameters<ResolveResource>[] = [];
  const rewrite = createResourceResolver(
    {
      cdn: {
        media_base_url: "/media",
        media: {
          images: "https://media.example.test/uploads",
          fonts: "https://fonts.example.test/library",
        },
        images: "https://static.example.test/frontend",
        theme: "https://theme.example.test/themes",
      },
    },
    [resolveCdnResource],
  );
  const resolve: ResolveResource = (url, hint) => {
    calls.push([url, hint]);
    return rewrite(url, hint);
  };
  return { calls, resolve };
}

test("one read-side projection supplies home, article, author, and SEO media without changing the published replica", () => {
  const data = snapshot();
  data.site.avatar_url = image;
  data.site.hero_url = themeBackground;
  data.site.settings = {
    site: {
      name: data.site.name,
      description: data.site.description,
      author: data.site.author,
      avatar_media_id: `media:${imageId}`,
      avatar_url: image,
      icon_media_id: `media:${imageId}`,
      icon_url: image,
    },
    theme: { author_avatar_url: external },
    extensions: { theme: "argon" },
    theme_options: {
      argon: {
        author_avatar_media_id: `media:${imageId}`,
        author_avatar_url: image,
        background_url: themeBackground,
        feed: {
          excerpt_font: { font_media_id: `media:${fontId}`, font_url: font },
        },
      },
    },
    icon_urls: { [`media:${imageId}`]: image },
  };
  const article = content({
    cover_url: image,
    share_image_url: variant,
    content: [markdown],
    media_urls: {
      [imageId]: { original: image, webp: variant },
      [fontId]: {
        original: font,
        font: {
          family: "Fixture",
          format: "woff2",
          style: "normal",
          weight_min: 400,
          weight_max: 400,
        },
      },
    },
  });
  data.contents = [
    article,
    content({
      id: "locked",
      path: "/locked.html",
      cover_url: image,
      access: "password",
      content: [],
      excerpt: "",
      word_count: 0,
    }),
    content({ id: "external", path: "/external.html", cover_url: external }),
  ];
  Object.freeze(data.contents);
  Object.freeze(data.site.settings.theme_options!.argon);
  const { calls, resolve } = recordingResolver();
  const projected = projectPublicResources(data, resolve);
  const feed = publicFeed(projected);
  assert.equal(feed[0].content.cover_url, cdnUrl(image));
  assert.equal(feed[1].content.cover_url, cdnUrl(image));
  assert.equal(feed[2].content.cover_url, external);
  assert.equal(
    contentSeo(feed[0].content, projected.site, "https://site.example.test")
      .image,
    cdnUrl(variant),
  );
  assert.equal(projected.site.avatar_url, cdnUrl(image));
  assert.equal(projected.site.settings?.site.avatar_url, cdnUrl(image));
  assert.equal(
    themeProfile(projected.site.settings)?.author_avatar_url,
    cdnUrl(image),
  );
  assert.equal(projected.site.settings?.site.icon_url, cdnUrl(image));
  assert.equal(
    projected.site.settings?.icon_urls?.[`media:${imageId}`],
    cdnUrl(image),
  );
  assert.equal(projected.site.settings?.theme.author_avatar_url, external);
  assert.equal(projected.site.hero_url, themeBackground);
  assert.equal(
    themeProfile(projected.site.settings)?.feed.excerpt_font?.font_url,
    `https://fonts.example.test/library${font.slice("/media".length)}`,
  );
  assert.equal(
    data.site.settings.theme_options?.argon.feed?.excerpt_font?.font_url,
    font,
  );

  assert.equal(
    themeProfile(projected.site.settings)?.background_url,
    themeBackground,
  );
  const rendered = renderContent(projected.contents[0]).html;
  assert.ok(rendered.includes(`src="${cdnUrl(variant)}"`));
  assert.ok(rendered.includes(`src="${external}"`));
  assert.equal(
    projected.contents[0].media_urls[fontId].original,
    `https://fonts.example.test/library${font.slice("/media".length)}`,
  );
  assert.ok(
    calls.some(
      ([url, hint]) =>
        url === image &&
        hint?.kind === "media" &&
        hint.group === "images" &&
        hint.mediaId === imageId,
    ),
  );
  assert.ok(
    calls.some(
      ([url, hint]) =>
        url === font &&
        hint?.kind === "media" &&
        hint.group === "fonts" &&
        hint.mediaId === fontId,
    ),
  );
  assert.deepEqual(projected.contents[1].media_urls, {});
  assert.equal(projected.contents[0].content, article.content);
  assert.equal(data.contents[0].cover_url, image);
  assert.equal(
    data.site.settings.theme_options?.argon.author_avatar_url,
    image,
  );
  assert.ok(Object.isFrozen(projected.contents));
});

test("reader page and live glossary projections preserve authored data and unrelated options", () => {
  const data = snapshot();
  data.pages = [
    {
      id: "book",
      path: "/book",
      title: "Book",
      source: "registered",
      implementation_id: "core.book",
      revision: 1,
      options: { cover_url: image, website: external },
      share_image_url: image,
      media_urls: { [imageId]: { original: image } },
    },
  ];
  const { resolve } = recordingResolver();
  const projected = projectPublicResources(data, resolve);
  assert.equal(projected.contents, data.contents);
  assert.equal(projected.pages?.[0].options?.cover_url, cdnUrl(image));
  assert.equal(projected.pages?.[0].options?.website, external);
  assert.equal(projected.pages?.[0].share_image_url, cdnUrl(image));
  assert.equal(
    projected.pages?.[0].media_urls?.[imageId].original,
    cdnUrl(image),
  );
  assert.equal(data.pages[0].options?.cover_url, image);
  const term = {
    id: "term",
    language: "zh-CN",
    slug: "term",
    title: "Term",
    summary: "Overview",
    aliases: [],
    path: "/glossary/term",
    body: [markdown],
    feature_image: { original: image, webp: variant },
    share_image_url: image,
    media_urls: { [imageId]: { original: image, webp: variant } },
  };
  const glossary = projectGlossaryTermResources(term, resolve);
  assert.equal(glossary.feature_image?.original, cdnUrl(image));
  assert.equal(glossary.share_image_url, cdnUrl(image));
  assert.equal(glossary.body, term.body);
  assert.ok(
    renderGlossaryContent(glossary).html.includes(`src="${cdnUrl(variant)}"`),
  );
});
