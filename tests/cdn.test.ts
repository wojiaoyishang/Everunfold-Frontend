import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { frontendCdn } from "../src/server/cdn";
import { frontendHandler } from "../src/server/http";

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
