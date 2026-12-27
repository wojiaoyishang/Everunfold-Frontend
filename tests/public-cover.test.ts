import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { content, snapshot } from "./fixtures";
import { publicCoverKey } from "../src/core/content/cover";
import { serveCover } from "../src/server/assets/covers";

const id = "473bc0a0-af7c-572a-997f-3b167279874c";
const key = "2026/11/" + id + "/original.png";
const roots = new Set(["/uploads"]);
const cover = "/uploads/" + key;
const makeArticle = (url = cover) =>
  content({ cover_url: url, media_urls: { [id]: { original: url } } });
const article = makeArticle();

test("only published local cover identities are eligible for resizing", () => {
  assert.equal(publicCoverKey(article, roots), key);
  for (const item of [
    makeArticle("https://other.test" + cover),
    makeArticle(cover + "?signature=private"),
    makeArticle(cover.replace(".png", ".svg")),
    { ...article, media_urls: {} },
    { ...article, password_required: true },
    { ...article, captcha_required: true },
    { ...article, access: "password" as const },
  ])
    assert.equal(publicCoverKey(item, roots), undefined);
});

test("responsive covers coalesce decoding and check publication before cache and ETag hits", async () => {
  const data = snapshot();
  data.contents = [{ ...article, coverKey: publicCoverKey(article, roots) }];
  const png = await sharp({
    create: { width: 820, height: 410, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  let count = 0;
  const origin = "https://origin.test";
  const load: typeof fetch = async (source, options) => {
    count++;
    assert.equal(source, origin + "/_cdn/origin/media/" + key);
    assert.equal(options?.redirect, "error");
    assert.equal(options?.credentials, "omit");
    return new Response(new Uint8Array(png), {
      headers: {
        "Content-Type": "image/png",
        "Content-Length": String(png.length),
      },
    });
  };
  const url = "https://site.test/content-features/covers/384/" + key;
  const send = (path = url, headers?: HeadersInit) =>
    serveCover(new Request(path, { headers }), data, origin, load);
  for (const path of [
    url + "?url=https://other.test",
    url.replace("384", "385"),
    url.replace("384", "0384"),
    url.replace("11/", "12/"),
  ])
    assert.equal((await send(path)).status, 404);
  assert.equal(count, 0);
  const [a, b] = await Promise.all([send(), send()]);
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  assert.match(a.headers.get("cache-control")!, /private, no-cache/);
  const info = await sharp(Buffer.from(await a.arrayBuffer())).metadata();
  assert.deepEqual([info.format, info.width, info.height], ["webp", 384, 192]);
  const validators = { "If-None-Match": a.headers.get("etag")! };
  assert.equal((await send(url, validators)).status, 304);
  data.contents[0].access = "password";
  assert.equal((await send(url, validators)).status, 404);
  data.contents = [];
  assert.equal((await send()).status, 404);
  assert.equal(count, 1);
});
