import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import {
  changePageCache,
  inspectPageCache,
  localPageCache,
  maxPageBytes,
} from "../src/server/page-cache/control";
import {
  cachedDocument,
  documentLifetime,
} from "../src/server/page-cache/document";
import {
  currentPublicRequest,
  withPublicRequest,
} from "../src/server/public-request";
import { content } from "./fixtures";

async function temporaryCache(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), "everunfold-pages-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

const preload = "</style.css>; rel=preload; as=style";
async function serve(t: TestContext) {
  const env: Record<string, string | undefined> = process.env;
  const original = env.NODE_ENV;
  env.NODE_ENV = "production";
  t.after(() => {
    if (original === undefined) delete env.NODE_ENV;
    else env.NODE_ENV = original;
  });
  const directory = await temporaryCache(t);
  const page = {
    directory,
    site: "",
    locale: "zh",
    ttl: 60,
    version: "1",
    article: false,
  };
  let renders = 0;
  const server = createServer((request, response) => {
    withPublicRequest(
      async () => {
        const scope = currentPublicRequest()!;
        scope.version = page.version;
        const path = new URL(request.url!, page.site).pathname;
        const headers = new Headers();
        const hit = await cachedDocument({ ...page, path }, headers);
        (hit?.headers ?? headers).forEach((value, key) =>
          response.setHeader(key, value),
        );
        if (hit) {
          response.statusCode = hit.status;
          return response.end(await hit.text());
        }
        response.setHeader("Content-Type", "text/html; charset=utf-8");
        response.setHeader("Link", preload);
        if (path === "/cookie")
          response.setHeader("Set-Cookie", "session=private");
        if (path === "/error") response.statusCode = 503;
        if (path === "/late-skip") scope.skipCache = true;
        response.write('<!DOCTYPE html><html><body data-page-ready="true">');
        response.write(Buffer.from("页面 " + ++renders));
        if (path === "/oversize")
          response.write("文".repeat(Math.ceil(maxPageBytes / 3)));
        if (path === "/stream-error") response.write("<!--$!-->");
        response.end(path === "/partial" ? "" : "</body></html>");
      },
      { request, response, started: performance.now() },
    ).catch((error) => response.destroy(error));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server[Symbol.asyncDispose]());
  const address = server.address();
  assert.ok(address && typeof address === "object");
  page.site = "http://127.0.0.1:" + address.port;
  const get = async (path = "/", headers: Record<string, string> = {}) => {
    const res = await fetch(page.site + path, {
      // Keep fetch from injecting Pragma: no-cache on conditional requests.
      cache: "force-cache",
      headers: { Accept: "text/html", ...headers },
    });
    return {
      cache: res.headers.get("X-Everunfold-Page-Cache"),
      status: res.status,
      headers: res.headers,
      body: await res.text(),
    };
  };
  return { get, page };
}

test("restricted and scheduled articles remain uncached even on a public route", () => {
  assert.ok(documentLifetime("/", content({ access: "public" }), false) > 0);
  for (const article of [
    content({ access: "password" }),
    content({ access: "scheduled" }),
    content({ access: "captcha" }),
    content({ password_required: true }),
    content({ captcha_required: true }),
    content({ opens_at: "2099-01-01T00:00:00Z" }),
  ]) {
    assert.equal(documentLifetime("/", article, false), 0);
  }
  assert.equal(documentLifetime("/unknown", undefined, false), 0);
});

test("anonymous HTML is replayed only for the same version and locale", async (t) => {
  const { get, page } = await serve(t);
  const first = await get();
  assert.equal(first.cache, "MISS");
  const second = await get();
  assert.equal(second.cache, "HIT");
  assert.equal(second.body, first.body);
  assert.equal(second.headers.get("link"), preload);
  assert.match(second.headers.get("cache-control") ?? "", /no-store/);
  for (const headers of [
    { Cookie: "session=private" },
    { Authorization: "Bearer secret" },
    { "Cache-Control": "no-cache" },
    { "Cache-Control": "max-age=0" },
    { RSC: "1" },
    { "Next-Router-Prefetch": "1" },
    { "X-Forwarded-Host": "other.example.test" },
  ] as Record<string, string>[]) {
    const result = await get("/", headers);
    assert.equal(result.cache, "BYPASS", JSON.stringify(headers));
    assert.notEqual(result.body, first.body);
  }
  for (const path of ["/?draft=1", "/admin", "/account/settings", "/login"]) {
    assert.equal((await get(path)).cache, "BYPASS", path);
  }
  assert.equal((await get()).body, first.body);
  page.version = "2";
  const changed = await get();
  assert.equal(changed.cache, "MISS");
  assert.notEqual(changed.body, first.body);
  assert.equal((await get()).body, changed.body);
  page.locale = "en";
  assert.equal((await get()).cache, "MISS");
  page.version = "";
  assert.equal((await get()).cache, "BYPASS");
});

test("only verified public article hits allow revalidation and opt-in edge caching", async (t) => {
  const { get, page } = await serve(t);
  const name = "EVERUNFOLD_CLOUDFLARE_ARTICLE_TTL";
  const saved = process.env[name];
  t.after(() => {
    if (saved === undefined) delete process.env[name];
    else process.env[name] = saved;
  });
  delete process.env[name];
  page.article = true;
  const path = "/sample.html";
  const edge = "cloudflare-cdn-cache-control";
  const cold = await get(path);
  assert.equal(cold.headers.get(edge), null);
  const warm = await get(path);
  assert.equal(warm.headers.get(edge), "no-store");
  assert.match(warm.headers.get("cache-control")!, /private, no-cache/);
  assert.match(warm.headers.get("vary")!, /Cookie/);
  const etag = warm.headers.get("etag")!;
  assert.ok(etag);
  const conditional = { "If-None-Match": etag, "Cache-Control": "max-age=0" };
  const same = await get(path, conditional);
  assert.equal(same.status, 304);
  assert.equal(same.body, "");
  assert.equal(same.headers.get("etag"), etag);
  process.env[name] = "30";
  assert.equal(
    (await get(path)).headers.get(edge),
    "public, max-age=30, must-revalidate",
  );
  for (const extra of [
    { Cookie: "session=test" },
    { RSC: "1" },
    { Authorization: "Bearer test" },
    { "Cache-Control": "no-cache" },
    { Range: "bytes=0-10" },
  ] as Record<string, string>[]) {
    const bypass = await get(path, { ...conditional, ...extra });
    assert.equal(bypass.status, 200);
    assert.equal(bypass.cache, "BYPASS");
    assert.equal(bypass.headers.get(edge), null);
  }
  assert.equal((await get(path + "?preview=1", conditional)).cache, "BYPASS");
  page.version = "2";
  assert.equal((await get(path, conditional)).cache, "MISS");
  const updated = await get(path, conditional);
  assert.equal(updated.status, 200);
  assert.notEqual(updated.body, warm.body);
  assert.notEqual(updated.headers.get("etag"), etag);
  process.env[name] = "61";
  assert.equal((await get(path)).headers.get(edge), "no-store");
});

test("unsafe, incomplete and oversized responses never enter the cache", async (t) => {
  const { get, page } = await serve(t);
  for (const path of [
    "/cookie",
    "/error",
    "/stream-error",
    "/partial",
    "/oversize",
    "/late-skip",
  ]) {
    assert.equal((await get(path)).cache, "MISS", path);
    assert.equal((await inspectPageCache(page.directory)).entries, 0, path);
  }
});

test("disable, clear and enable invalidate warm pages on the next request", async (t) => {
  const { get, page } = await serve(t);
  assert.equal((await get()).cache, "MISS");
  assert.equal((await get()).cache, "HIT");
  await changePageCache(page.directory, "disable");
  assert.equal((await get()).cache, "BYPASS");
  assert.equal((await inspectPageCache(page.directory)).bypasses, 1);
  await changePageCache(page.directory, "clear");
  assert.equal((await get()).cache, "BYPASS");
  await changePageCache(page.directory, "enable");
  assert.equal((await get()).cache, "MISS");
  await changePageCache(page.directory, "clear");
  assert.equal((await get()).cache, "MISS");
});

test("eviction preserves recently used pages and expiry releases their bytes", async (t) => {
  const cache = await localPageCache(await temporaryCache(t));
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  for (let i = 0; i < 64; i++) cache.store(String(i), "文", now + 100);
  assert.equal(cache.read("0")?.html, "文");
  cache.store("64", "文", now + 100);
  assert.equal(cache.read("1"), undefined);
  assert.equal(cache.read("0")?.html, "文");
  assert.equal(cache.status().bytes, 64 * 3);
  now += 100;
  assert.equal(cache.read("0"), undefined);
  assert.equal(cache.status().bytes, 0);
  assert.equal(cache.status().entries, 0);
});
