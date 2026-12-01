/** Seed public settings and content in the disposable production build. */
import { realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { argonAssets } from "../../src/themes/argon/assets";
import { FileContentStore } from "../../src/server/content/store";
import { FileSettingsStore } from "../../src/server/settings/store";
import { content, snapshot } from "../../tests/fixtures";

const root = await realpath(process.argv[2]);
const relative = path.relative(await realpath(tmpdir()), root);
if (
  relative.startsWith("..") ||
  path.isAbsolute(relative) ||
  !path.basename(root).startsWith("everunfold-build-")
)
  throw new Error("Expected an isolated verification workspace");

const epoch = "00000000-0000-4000-8000-000000000001";
const coverId = "00000000-0000-4000-8000-000000000041";
const avatarId = "00000000-0000-4000-8000-000000000042";
const coverPath = "/media-cdn-fixture.html";
const externalPath = "/external-cdn-fixture.html";
const mediaBase = "/media";
const mediaPrefix = "https://media.example.test/uploads";
const themePrefix = "https://theme.example.test/themes";
const image = (id: string) => `/2026/11/${id}/original.webp`;
const cover = `${mediaBase}${image(coverId)}`;
const avatar = `${mediaBase}${image(avatarId)}`;
const external = `https://outside.example.test${cover}`;
const poster = argonAssets.backgroundImage;
const cdnPoster = `${themePrefix}${poster.slice("/themes".length)}`;
const nodes = await Promise.all(
  [true, false].map(async (enabled) => {
    const node = enabled ? "cdn-enabled" : "cdn-disabled";
    const directory = `var/${node}`;
    const binding = { node_id: node, source_epoch: epoch, revision: 1 };
    const value = snapshot();
    value.source_epoch = epoch;
    value.contents = [
      content({
        id: "cover",
        path: coverPath,
        title: "Library cover fixture",
        cover_url: cover,
        media_urls: { [coverId]: { original: cover } },
        pinned: true,
      }),
      content({
        id: "external",
        path: externalPath,
        title: "External cover fixture",
        cover_url: external,
      }),
    ];
    await new FileContentStore(
      path.join(root, directory, "content"),
      node,
      epoch,
    ).apply({
      ...binding,
      protocol: "content-1",
      resource: "public-content",
      value,
    });
    const store = new FileSettingsStore(
      path.join(root, directory, "settings"),
      node,
      epoch,
    );
    await store.apply({
      ...binding,
      protocol: "settings-1",
      resource: "public-settings",
      value: {
        site: {
          name: value.site.name,
          description: value.site.description,
          author: value.site.author,
        },
        theme: {
          author_avatar_media_id: `media:${avatarId}`,
          author_avatar_url: avatar,
          background_play: false,
        },
        extensions: { enabled_plugins: ["core.cdn"] },
        cdn: {
          media_base_url: mediaBase,
          media: { images: mediaPrefix },
          images: "https://static.example.test/static",
          theme: themePrefix,
        },
      },
    });
    await store.apply({
      ...binding,
      protocol: "settings-1",
      resource: "cache-policy",
      value: {
        plugins: { enabled: enabled ? ["core.cdn"] : [], services: [] },
      },
    });
    return { node, directory, enabled };
  }),
);
console.log(
  JSON.stringify({
    epoch,
    nodes,
    coverPath,
    externalPath,
    external,
    origin: { cover, avatar, poster },
    cdn: {
      cover: `${mediaPrefix}${image(coverId)}`,
      avatar: `${mediaPrefix}${image(avatarId)}`,
      poster: cdnPoster,
    },
  }),
);
