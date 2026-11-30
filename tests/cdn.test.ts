import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { stringify } from "yaml";
import { frontendCdn } from "../src/server/cdn";
import { frontendHandler } from "../src/server/http";
import { publishNodePolicy } from "../src/server/plugins/worker-state";
import { configuredSettingsRuntime } from "../src/server/settings/runtime";
import { FileSettingsStore } from "../src/server/settings/store";

test("the frontend routes only allowlisted static assets through the selected CDN", async () => {
  const root = await mkdtemp(join(tmpdir(), "everunfold-cdn-test-"));
  const publicFonts = join(root, "public/content-features/version");
  const chunks = join(root, ".next/static/chunks");
  await mkdir(publicFonts, { recursive: true });
  await mkdir(chunks, { recursive: true });
  await writeFile(join(publicFonts, "font.woff2"), "fixture");
  await writeFile(join(chunks, "asset.js"), "fixture");
  await writeFile(join(chunks, "asset.css"), "fixture");
  const cdn = frontendCdn(root, async () => ({
    javascript: "https://scripts.example.test",
    css: "https://styles.example.test/prefix",
    fonts: "https://fonts.example.test",
  }));
  const server = createServer(
    frontendHandler(
      (request, response) => response.end(request.url),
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
    for (const path of [
      "/_next/static/asset.webp",
      "/_next/image?url=%2Fx.jpg",
      "/__plugins/admin/assets/feature/settings.mjs",
      "/_next/static/asset.js?signature=private",
    ]) {
      const result = await request(path);
      assert.equal(result.status, 200);
      assert.equal(await result.text(), path);
    }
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
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(root, { recursive: true });
  }
});

test("enabled nodes use only the published site CDN rules", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "everunfold-cdn-runtime-"));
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
