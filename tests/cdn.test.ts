import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { stringify } from "yaml";
import { createResourceResolver } from "../src/core/assets/urls";
import { resolveCdnResource } from "../src/plugins/cdn/resources";
import { originAssetsRequested } from "../src/server/assets/request";
import { frontendCdn } from "../src/server/cdn";
import { frontendHandler } from "../src/server/http";
import { publishNodePolicy } from "../src/server/plugins/worker-state";
import { configuredSettingsRuntime } from "../src/server/settings/runtime";
import { FileSettingsStore } from "../src/server/settings/store";

test("the frontend routes only allowlisted static assets through the selected CDN", async () => {
  const root = await mkdtemp(join(tmpdir(), "everunfold-cdn-test-"));
  const publicFonts = join(root, "public/content-features/version");
  const chunks = join(root, ".next/static/chunks");
  const themeFiles = join(root, "public/themes/argon/background");
  await mkdir(publicFonts, { recursive: true });
  await mkdir(chunks, { recursive: true });
  await mkdir(themeFiles, { recursive: true });
  await writeFile(join(publicFonts, "font.woff2"), "fixture");
  await writeFile(join(chunks, "asset.js"), "fixture");
  await writeFile(join(chunks, "asset.css"), "fixture");
  await writeFile(join(themeFiles, "campfire.webp"), "fixture");
  await writeFile(join(themeFiles, "campfire.webm"), "fixture");
  const cdn = frontendCdn(root, async () =>
    createResourceResolver(
      {
        cdn: {
          javascript: "https://scripts.example.test",
          css: "https://styles.example.test/prefix",
          fonts: "https://fonts.example.test",
          images: "https://generic.example.test/uploads",
          theme: "https://themes.example.test/themes",
        },
      },
      [resolveCdnResource],
    ),
  );
  const server = createServer(
    frontendHandler(
      (request, response) => {
        if (originAssetsRequested()) response.setHeader("X-Origin-Assets", "1");
        response.end(request.url);
      },
      (_request, response) => response.writeHead(204).end(),
      undefined,
      cdn,
    ),
  ).listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const request = (path: string, options?: RequestInit) =>
    fetch(url + path, { ...options, redirect: "manual" });

  try {
    for (const [path, target] of [
      ["/_next/static/chunks/asset.js", "https://scripts.example.test"],
      ["/_next/static/chunks/asset.css", "https://styles.example.test/prefix"],
      ["/content-features/version/font.woff2", "https://fonts.example.test"],
    ] as const) {
      const redirect = await request(path, { method: "HEAD" });
      assert.equal(redirect.status, 307);
      assert.equal(redirect.headers.get("cache-control"), "no-store");
      assert.equal(
        redirect.headers.get("location"),
        target + "/_cdn/origin" + path,
      );
      const origin = await request("/_cdn/origin" + path);
      assert.equal(origin.headers.get("access-control-allow-origin"), "*");
      assert.equal(await origin.text(), path);
    }
    for (const file of ["campfire.webp", "campfire.webm"]) {
      const path = `/themes/argon/background/${file}`;
      const redirect = await request(path, { method: "HEAD" });
      assert.equal(redirect.status, 307);
      assert.equal(
        redirect.headers.get("location"),
        `https://themes.example.test${path}`,
      );
      assert.equal(await (await request("/_cdn/origin" + path)).text(), path);
      assert.equal(
        await (await request(path + "?version=1")).text(),
        path + "?version=1",
      );
      assert.equal(
        await (
          await request(path, { headers: { authorization: "test" } })
        ).text(),
        path,
      );
    }
    for (const path of [
      "/_next/static/asset.webp",
      "/_next/image?url=%2Fx.jpg",
      "/__plugins/admin/assets/feature/settings.mjs",
      "/_next/static/asset.js?signature=private",
      "/themes/argon/background/missing.webp",
    ]) {
      const result = await request(path);
      assert.equal(result.status, 200);
      assert.equal(await result.text(), path);
    }
    const pluginFile = "/plugin-assets/example.assets/fonts/reading.woff2";
    const stylesheet = new URL(
      "https://styles.example.test/prefix/_cdn/origin/__plugins/assets/example/styles.css",
    );
    const fontFromCdn = new URL(
      "../../../plugin-assets/example.assets/fonts/reading.woff2",
      stylesheet,
    );
    const font = await request(fontFromCdn.pathname.slice("/prefix".length));
    assert.equal(await font.text(), pluginFile);
    assert.equal(font.headers.get("access-control-allow-origin"), "*");
    assert.equal(
      (await request("/_cdn/origin/plugin-assets/unknown/file.woff2")).status,
      404,
    );
    assert.equal(
      (await request("/_cdn/origin/plugin-assets/example.assets/%2Ffile.woff2"))
        .status,
      404,
    );
    assert.equal((await request("/internal/config.js")).status, 204);
    assert.equal((await request("/_cdn/origin/admin/account.js")).status, 404);
    assert.equal(
      (await request("/_cdn/origin/_next/static/%2Fadmin.js")).status,
      404,
    );
    assert.equal(
      (await request("/_cdn/origin/_next/static/chunks/missing.js")).status,
      404,
    );
    assert.equal(
      (await request("/_cdn/origin/content-features/version/missing.woff2"))
        .status,
      404,
    );
    const recovery = await request("/_cdn/local");
    const cookie = recovery.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    assert.equal(recovery.headers.get("location"), "/admin");
    const local = await request("/_next/static/chunks/asset.js", {
      headers: { cookie },
    });
    assert.equal(await local.text(), "/_next/static/chunks/asset.js");
    const localPage = await request("/", { headers: { cookie } });
    const publicPage = await request("/");
    assert.equal(localPage.headers.get("x-origin-assets"), "1");
    assert.equal(publicPage.headers.get("x-origin-assets"), null);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(root, { recursive: true });
  }
});

test("enabled nodes use only the published site CDN rules", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "everunfold-cdn-runtime-"));
  const { buildPlugin } = await import("../tools/plugins/build.mjs");
  await buildPlugin(resolve("."), "cdn", { output: join(root, "plugins") });
  const config = join(root, "config.yaml");
  const directory = join(root, "settings");
  const previousConfig = process.env.CONFIG_FILE;
  process.env.CONFIG_FILE = config;
  t.after(async () => {
    if (previousConfig === undefined) delete process.env.CONFIG_FILE;
    else process.env.CONFIG_FILE = previousConfig;
    await rm(root, { recursive: true });
  });
  const node = "test-cdn-node";
  const epoch = randomUUID();
  await writeFile(
    config,
    stringify({
      version: 1,
      component: "frontend",
      application: {
        FRONTEND_NODE_ID: node,
        BACKEND_BASE_URL: "http://127.0.0.1:8011",
        settings: { directory, source_epoch: epoch },
        backend: {
          allowed_peer_ips: ["127.0.0.1"],
          fastapi_to_nextjs_token_env: "EVERUNFOLD_TEST_CDN_TOKEN",
        },
      },
      environment: { EVERUNFOLD_TEST_CDN_TOKEN: randomUUID() },
    }),
  );
  const chunks = join(root, ".next/static/chunks");
  await mkdir(chunks, { recursive: true });
  await writeFile(join(chunks, "asset.js"), "fixture");
  await writeFile(join(chunks, "asset.css"), "fixture");

  const store = new FileSettingsStore(directory, node, epoch);
  const value = {
    site: { name: "Test", description: "", author: "Admin" },
    theme: {},
    translations: { public: {}, admin: {}, backend: {} },
  };
  const delivery = {
    protocol: "settings-1",
    node_id: node,
    source_epoch: epoch,
    resource: "public-settings",
  };
  await store.apply({
    ...delivery,
    revision: 1,
    value: {
      ...value,
      cdn: { javascript: "https://site.example.test/assets" },
    },
  });
  const legacyOption = "https://old-node.example.test";
  const options = {
    "core.cdn": { javascript: legacyOption, css: legacyOption },
  };
  function createHandler() {
    const { handler, cdn } = configuredSettingsRuntime(root);
    return frontendHandler(
      (req, res) => res.end(req.url),
      handler,
      undefined,
      cdn,
    );
  }
  let handle = createHandler();
  function applyNode(revision: number, enabled: boolean) {
    publishNodePolicy({
      node,
      epoch,
      revision,
      policy: { enabled: enabled ? ["core.cdn"] : [], services: [], options },
    });
    // Recreate the runtime to test each policy snapshot without waiting for its HTTP cache.
    handle = createHandler();
  }
  const server = createServer((req, res) => handle(req, res)).listen(
    0,
    "127.0.0.1",
  );
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const script = "/_next/static/chunks/asset.js";
  const style = "/_next/static/chunks/asset.css";
  const request = (path: string) =>
    fetch(base + path, { method: "HEAD", redirect: "manual" });

  applyNode(1, true);
  const redirect = await request(script);
  assert.equal(redirect.status, 307);
  assert.equal(
    redirect.headers.get("location"),
    "https://site.example.test/assets/_cdn/origin" + script,
  );
  assert.equal((await request(style)).status, 200);

  applyNode(2, false);
  assert.equal((await request(script)).status, 200);

  await store.apply({ ...delivery, revision: 2, value });
  applyNode(3, true);
  assert.equal((await request(script)).status, 200);
});

test("resources stay on origin unless the correct independent rule applies", () => {
  const selected = "b7bc11d8-3341-5d89-ae4d-9d610af5b2ac";
  const file = (ext: string) => `2026/11/${selected}/original.${ext}`;
  const origin = "https://origin.example.test/media";
  const canonical = (ext: string) => `${origin}/${file(ext)}`;
  const imagePrefix = "https://media.example.test/uploads";
  const videoPrefix = "https://video.example.test/uploads";
  const audioPrefix = "https://audio.example.test/uploads";
  const fontsPrefix = "https://font.example.test/uploads";
  const attachmentPrefix = "https://files.example.test/uploads";
  const themePath = "/themes/argon/background/campfire.webp";
  const resolve = createResourceResolver(
    {
      cdn: {
        media_base_url: origin,
        media: {
          images: imagePrefix,
          videos: videoPrefix,
          audio: audioPrefix,
          fonts: fontsPrefix,
          attachments: attachmentPrefix,
        },
        images: "https://generic.example.test/assets",
      },
    },
    [resolveCdnResource],
  );
  assert.equal(resolve(canonical("webp")), `${imagePrefix}/${file("webp")}`);
  assert.equal(resolve(canonical("webm")), `${videoPrefix}/${file("webm")}`);
  assert.equal(resolve(canonical("mp3")), `${audioPrefix}/${file("mp3")}`);
  assert.equal(
    resolve(canonical("woff2"), {
      kind: "media",
      group: "fonts",
      mediaId: selected,
    }),
    `${fontsPrefix}/${file("woff2")}`,
  );
  assert.equal(resolve(canonical("gif")), `${attachmentPrefix}/${file("gif")}`);
  assert.equal(resolve(canonical("woff2")), canonical("woff2"));
  assert.equal(resolve(themePath), themePath);
  const external = `https://elsewhere.example.test/media/${file("webp")}`;
  const legacyUpload = "/uploads/wordpress/2026/11/portrait.webp";
  for (const url of [
    external,
    canonical("webp") + "?version=1",
    legacyUpload,
  ]) {
    assert.equal(resolve(url), url);
  }
  assert.equal(
    resolve(canonical("webp"), {
      kind: "media",
      group: "images",
      mediaId: "a3aa30bd-275a-43b3-ab2a-7fb32ba9a208",
    }),
    canonical("webp"),
  );
  assert.equal(
    resolve(canonical("gif"), { kind: "media", group: "images" }),
    canonical("gif"),
  );
});
