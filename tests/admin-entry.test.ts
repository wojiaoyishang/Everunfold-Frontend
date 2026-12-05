import assert from "node:assert/strict";
import { once } from "node:events";
import {
  createServer,
  request,
  type Server,
  type RequestOptions,
} from "node:http";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";
import { frontendHandler } from "../src/server/http";
import { adminEntry } from "../src/server/admin-entry";

async function start(t: TestContext, server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  );
  return "http://127.0.0.1:" + (server.address() as AddressInfo).port;
}
function read(
  origin: string,
  path: string,
  opts: RequestOptions = {},
  body = "",
) {
  return new Promise<{ status: number; body: string; cookie?: string[] }>(
    (resolve, reject) => {
      const client = request(origin, { ...opts, path }, (res) => {
        const bytes: Buffer[] = [];
        res.on("data", (chunk) => bytes.push(chunk));
        res.on("error", reject);
        res.on("end", () =>
          resolve({
            status: res.statusCode!,
            body: Buffer.concat(bytes).toString(),
            cookie: res.headers["set-cookie"],
          }),
        );
      });
      client.on("error", reject);
      client.end(body);
    },
  );
}

test("both ingress nodes serve the canonical admin document, plugin catalogs and assets", async (t) => {
  const canonical = adminEntry();
  const main = await start(
    t,
    createServer((req, res) => {
      if (!canonical.handle(req, res)) res.end("main " + req.url);
    }),
  );
  const secondary = adminEntry(main);
  const remote = await start(
    t,
    createServer((req, res) => {
      if (!secondary.handle(req, res)) res.end("remote " + req.url);
    }),
  );
  for (const entry of [main, remote]) {
    for (const [path, expected = path] of [
      ["/admin"],
      ["/admin/"],
      ["/admin/articles/edit?_rsc=q"],
      ["/__plugins/admin/catalog"],
      ["/__plugins/admin/assets/ktv/plugin.mjs"],
      ["/__plugins/admin/public/catalog?x=1", "/__plugins/catalog?x=1"],
      [
        "/__plugins/admin/public/assets/ktv/file.css",
        "/__plugins/assets/ktv/file.css",
      ],
      [
        "/__plugins/admin/files/ktv/preview.webp",
        "/plugin-assets/ktv/preview.webp",
      ],
    ]) {
      assert.equal((await read(entry, path)).body, "main " + expected);
    }
    assert.equal(
      (await read(entry, "/__plugins/admin/files/ktv/x", { method: "POST" }))
        .status,
      405,
    );
    for (const value of [
      "/admin/%2e%2e/internal",
      "/%61dmin/posts",
      "/public/../admin/posts",
      "/__plugins/%61dmin/catalog",
    ])
      assert.equal((await read(entry, value)).status, 400);
  }
  for (const path of [
    "/",
    "/administrator",
    "/admin/_nodes",
    "/admin/settings/real-ip/diagnostics",
    "/__workspace/open",
    "/__plugins/catalog",
    "/plugin-assets/ktv/foo",
    "/v1/admin/media/upload",
  ]) {
    assert.equal((await read(remote, path)).body, "remote " + path);
  }
});

test("admin POST forwarding preserves the public origin, session, Next fields and bytes", async (t) => {
  const main = await start(
    t,
    createServer(async (req, res) => {
      const bytes = [];
      for await (const chunk of req) bytes.push(chunk);
      res.setHeader("set-cookie", ["a=1; Secure", "b=2; HttpOnly"]);
      res.end(
        JSON.stringify({
          headers: req.headers,
          body: Buffer.concat(bytes).toString(),
          method: req.method,
        }),
      );
    }),
  );
  const secondary = adminEntry(main);
  const remote = await start(
    t,
    createServer((req, res) => {
      secondary.handle(req, res);
    }),
  );
  const headers = {
    host: "blog.example",
    cookie: "session=sample",
    origin: "https://blog.example",
    "x-forwarded-proto": "https",
    "next-action": "form",
    rsc: "1",
    "x-forwarded-host": "untrusted.invalid",
    "x-everunfold-verified-workspace": "ignored",
    "x-middleware-subrequest": "ignored",
  };
  const reply = await read(
    remote,
    "/admin/articles/edit?q=1",
    { method: "POST", headers },
    "正文",
  );
  const received = JSON.parse(reply.body);
  assert.equal(reply.status, 200);
  assert.deepEqual(reply.cookie, ["a=1; Secure", "b=2; HttpOnly"]);
  assert.equal(received.body, "正文");
  assert.equal(received.method, "POST");
  for (const name of [
    "cookie",
    "host",
    "origin",
    "x-forwarded-proto",
    "next-action",
    "rsc",
  ] as const)
    assert.equal(received.headers[name], headers[name]);
  assert.equal(received.headers["x-forwarded-host"], "blog.example");
  assert.equal(received.headers["x-everunfold-verified-workspace"], undefined);
  assert.equal(received.headers["x-middleware-subrequest"], undefined);
});

test("an unreachable or circular admin upstream never substitutes a local catalog", async (t) => {
  let proxy = adminEntry();
  const remote = await start(
    t,
    createServer((req, res) => {
      if (!proxy.handle(req, res)) res.end("local");
    }),
  );
  proxy = adminEntry(remote);
  const loop = await read(remote, "/admin");
  assert.equal(loop.status, 508);
  assert.equal(JSON.parse(loop.body).error, "admin_entry_routing_loop");

  const dead = createServer();
  dead.listen(0, "127.0.0.1");
  await once(dead, "listening");
  const port = (dead.address() as AddressInfo).port;
  await new Promise<void>((resolve) => dead.close(() => resolve()));
  proxy = adminEntry("http://127.0.0.1:" + port);
  const failure = await read(remote, "/__plugins/admin/catalog");
  assert.equal(failure.status, 502);
  assert.equal(JSON.parse(failure.body).error, "admin_entry_unavailable");
  for (const value of [
    "relative",
    "file:///private",
    "https://name:pass@node",
    "https://node/path",
  ])
    assert.throws(() => adminEntry(value), /ADMIN_ENTRY_UPSTREAM/);
});

test("admin runtime aliases resolve at the local origin while direct public assets may use a CDN", async (t) => {
  const entry = adminEntry();
  const app = frontendHandler(
    (req, res) => res.end(req.url),
    () => assert.fail(),
    undefined,
    async (_req, res) => {
      res.writeHead(307, { location: "https://cdn.invalid" }).end();
      return true;
    },
  );
  const server = await start(
    t,
    createServer((req, res) => {
      const url = req.url;
      if (!entry.handle(req, res)) void app(req, res, req.url !== url);
    }),
  );
  for (const [path, expected] of [
    [
      "/__plugins/admin/public/assets/book/main.css",
      "/__plugins/assets/book/main.css",
    ],
    [
      "/__plugins/admin/plugin-assets/book/icon.svg",
      "/plugin-assets/book/icon.svg",
    ],
  ]) {
    const result = await read(server, path);
    assert.equal(result.status, 200);
    assert.equal(result.body, expected);
    assert.equal((await read(server, expected)).status, 307);
  }
});
