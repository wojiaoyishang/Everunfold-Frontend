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
import { retiredAdminEntryBootstrap } from "../src/server/admin-entry-bootstrap";
import { adminEntryPeers } from "../src/core/config/admin-entry";
const bootstrap = (node: string, ids: string[]) =>
  "bootstrap " + node + " " + ids.join(",");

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
  return new Promise<{
    status: number;
    body: string;
    cookie?: string[];
    location?: string;
    node?: string | string[];
  }>((resolve, reject) => {
    const client = request(origin, { ...opts, path }, (res) => {
      const bytes: Buffer[] = [];
      res.on("data", (chunk) => bytes.push(chunk));
      res.on("error", reject);
      res.on("end", () =>
        resolve({
          status: res.statusCode!,
          body: Buffer.concat(bytes).toString(),
          cookie: res.headers["set-cookie"],
          location: res.headers.location,
          node: res.headers["x-everunfold-admin-node"],
        }),
      );
    });
    client.on("error", reject);
    client.end(body);
  });
}

test("the first document bootstraps the tab and either ingress honors either chosen node", async (t) => {
  const urls: Record<string, string> = {};
  for (const id of ["main", "remote"]) {
    let entry: ReturnType<typeof adminEntry>;
    urls[id] = await start(
      t,
      createServer((req, res) => {
        entry ??= adminEntry(
          id,
          adminEntryPeers(JSON.stringify(urls)),
          bootstrap,
        );
        if (!entry.handle(req, res)) res.end(id + " " + req.url);
      }),
    );
  }
  for (const [receiver, url] of Object.entries(urls)) {
    for (const path of [
      "/admin",
      "/admin/",
      "/admin/posts?page=2&__ew_node=remote",
    ])
      assert.equal(
        (await read(url, path)).body,
        "bootstrap " + receiver + " main,remote",
      );
    for (const id of Object.keys(urls)) {
      const probe = "/__plugins/node-catalog?__ew_node=" + id;
      const catalog = await read(url, probe);
      assert.equal(catalog.status, 200);
      assert.equal(catalog.node, id);
      assert.equal(catalog.body, id + " /__plugins/catalog");
      assert.equal((await read(url, probe, { method: "HEAD" })).node, id);
      assert.equal((await read(url, probe, { method: "POST" })).status, 405);
      for (const [path, expected = path] of [
        ["/admin"],
        ["/admin/"],
        ["/admin/articles/edit?_rsc=q&title=a%20b"],
        ["/__plugins/admin/catalog"],
        ["/__plugins/admin/assets/ktv/plugin.mjs"],
        ["/__plugins/admin/public/catalog?x=1", "/__plugins/catalog?x=1"],
        [
          "/__plugins/admin/public/assets/ktv/file.css",
          "/__plugins/assets/ktv/file.css",
        ],
        [
          "/__plugins/admin/files/core.ktv/art.webp",
          "/plugin-assets/core.ktv/art.webp",
        ],
        ["/_next/static/chunks/all.js"],
        ["/__plugins/node-identity"],
        ["/themes/argon/logo.png"],
        ["/_next/image?url=%2Fthemes%2Fargon%2Flogo.png&w=48&q=75"],
      ]) {
        const marked =
          path +
          (path.includes("?") ? "&" : "?") +
          "__ew_node=" +
          id +
          "&__ew_bound=1";
        assert.equal(
          (await read(url, marked)).body,
          id + " " + expected,
          receiver + " -> " + marked,
        );
      }
    }
    assert.equal((await read(url, "/__plugins/admin/catalog")).status, 409);
    for (const [query, status] of [
      ["", 409],
      ["?__ew_node=missing", 421],
      ["?__ew_node=", 400],
      ["?__ew_node=https%3A%2F%2Fother", 400],
      ["?__ew_node=main&%5F_ew_node=remote", 400],
    ] as const)
      assert.equal(
        (await read(url, "/__plugins/node-catalog" + query)).status,
        status,
      );
    assert.equal(
      (await read(url, "/admin/articles?_rsc=x", { headers: { rsc: "1" } }))
        .status,
      409,
    );
    assert.equal(
      (
        await read(
          url,
          "/_next/image?url=https://example.test/test.png&__ew_node=remote",
        )
      ).status,
      400,
    );
    assert.equal((await read(url, "/admin?__ew_node=missing")).status, 421);
    const staleBookmark = await read(
      url,
      "/admin?__ew_node=missing&__ew_bound=1",
      {
        headers: { accept: "text/html" },
      },
    );
    assert.equal(staleBookmark.status, 421);
    assert.equal(staleBookmark.body, "bootstrap " + receiver + " main,remote");
    assert.equal(
      (await read(url, "/admin?__ew_node=http%3A%2F%2Fother")).status,
      400,
    );
    assert.equal(
      (await read(url, "/admin?__ew_node=main&%5F_ew_node=remote")).status,
      400,
    );
    assert.equal((await read(url, "/admin?__ew_bound=1")).status, 400);
    assert.equal(
      (
        await read(url, "/__plugins/admin/files/ktv/x?__ew_node=main", {
          method: "POST",
        })
      ).status,
      405,
    );
    for (const path of [
      "/admin/%2e%2e/internal",
      "/%61dmin/posts",
      "/public/../admin/posts",
      "/__plugins/%61dmin/catalog",
      "/__plugins/%6eode-catalog",
    ])
      assert.equal((await read(url, path)).status, 400);
    for (const path of [
      "/",
      "/administrator",
      "/admin/_nodes",
      "/admin/settings/real-ip/diagnostics",
      "/__workspace/open",
      "/internal/cache/v1/identity",
      "/v1/admin/media/upload",
    ])
      assert.equal(
        (await read(url, path + "?__ew_node=main")).body,
        receiver + " " + path + "?__ew_node=main",
      );
    for (const path of [
      "/__plugins/catalog",
      "/plugin-assets/core.ktv/foo",
      "/_next/static/chunks/public.js",
    ]) {
      assert.equal((await read(url, path)).body, receiver + " " + path);
    }
  }
});

test("admin POST forwarding preserves the public origin, session, Next fields and bytes", async (t) => {
  const local = adminEntry("main", new Map(), bootstrap);
  const main = await start(
    t,
    createServer(async (req, res) => {
      if (local.handle(req, res)) return;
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
  const secondary = adminEntry(
    "remote",
    new Map([["main", new URL(main)]]),
    bootstrap,
  );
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
    "/admin/articles/edit?q=1&__ew_node=main",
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

test("an unavailable, misconfigured or looped peer cannot substitute its local data", async (t) => {
  let peers: Record<string, string> = {};
  const local = await start(
    t,
    createServer((req, res) => {
      const entry = adminEntry(
        "a",
        adminEntryPeers(JSON.stringify(peers)),
        bootstrap,
      );
      if (!entry.handle(req, res)) res.end("a");
    }),
  );
  const marked = "/__plugins/admin/catalog?__ew_node=b";
  const wrong = await start(
    t,
    createServer((_req, res) => res.end("old unmarked server")),
  );
  peers = { b: wrong };
  assert.equal(
    JSON.parse((await read(local, marked)).body).error,
    "admin_entry_identity_mismatch",
  );
  peers = { b: local };
  assert.equal(
    (await read(local, marked, { headers: { "x-everunfold-admin-hop": "1" } }))
      .status,
    508,
  );
  assert.equal((await read(local, marked)).status, 502);
  const dead = createServer().listen(0, "127.0.0.1");
  await once(dead, "listening");
  const port = (dead.address() as AddressInfo).port;
  await new Promise<void>((resolve) => dead.close(() => resolve()));
  peers = { b: "http://127.0.0.1:" + port };
  assert.equal(
    JSON.parse((await read(local, marked)).body).error,
    "admin_entry_unavailable",
  );
  for (const value of ["null", "[]", "{}", "relative", "1"]) {
    if (value === "{}") assert.equal(adminEntryPeers(value).size, 0);
    else assert.throws(() => adminEntryPeers(value), /ADMIN_ENTRY_NODES/);
  }
  for (const value of [
    "relative",
    "file:///private",
    "https://name:pass@node",
    "https://node/path",
  ])
    assert.throws(
      () => adminEntryPeers(JSON.stringify({ b: value })),
      /ADMIN_ENTRY_NODES/,
    );
});

test("admin runtime aliases resolve at the local origin while direct public assets may use a CDN", async (t) => {
  const entry = adminEntry("only", new Map(), bootstrap);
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

test("retiring federation clears stale document routing while rejecting wrong-node assets", async (t) => {
  const entry = adminEntry("only", new Map(), bootstrap);
  const url = await start(
    t,
    createServer((req, res) => {
      if (!entry.handle(req, res)) res.end("app");
    }),
  );
  assert.equal((await read(url, "/admin")).body, "app");
  assert.equal(
    (await read(url, "/admin?__ew_node=old&__ew_bound=1")).body,
    retiredAdminEntryBootstrap(),
  );
  assert.equal(
    (
      await read(url, "/admin?__ew_node=only&__ew_bound=1", {
        headers: { "x-everunfold-admin-hop": "1" },
      })
    ).body,
    "app",
  );
  assert.equal(
    (await read(url, "/__plugins/admin/catalog?__ew_node=old")).status,
    421,
  );
});

test("HTTP redirects into another admin document retain the current tab selection", async (t) => {
  const main = await start(
    t,
    createServer((req, res) => {
      if (mainEntry.handle(req, res)) return;
      const target = new URL(req.url!, "http://local.invalid").searchParams.get(
        "to",
      )!;
      res.writeHead(307, { location: target }).end();
    }),
  );
  const remote = await start(
    t,
    createServer((req, res) => {
      if (!remoteEntry.handle(req, res)) res.end("remote");
    }),
  );
  const peers = new Map([
    ["main", new URL(main)],
    ["remote", new URL(remote)],
  ]);
  const mainEntry = adminEntry("main", peers, bootstrap);
  const remoteEntry = adminEntry("remote", peers, bootstrap);
  for (const entry of [main, remote]) {
    for (const [target, expected = target] of [
      ["/admin/next?q=a%20b#mail", "/admin/next?q=a%20b&__ew_node=main#mail"],
      [entry + "/admin/settings/mail", "/admin/settings/mail?__ew_node=main"],
      ["/admin/_nodes"],
      ["/login"],
      ["https://blog.example/admin"],
    ]) {
      const result = await read(
        entry,
        "/admin/settings/mail?__ew_node=main&__ew_bound=1&to=" +
          encodeURIComponent(target),
      );
      assert.equal(result.status, 307);
      assert.equal(result.location, expected);
    }
  }
});

test("entry documents use the site's brand when available and still open when it cannot be read", async (t) => {
  const brand = { name: "Local & Studio", icon_url: "/uploads/site-icon.png" };
  let reads = 0;
  const entry = adminEntry(
    "local",
    new Map([["remote", new URL("http://other.invalid")]]),
    undefined,
    async () => {
      if (++reads === 1) return brand;
      throw new Error("snapshot is absent");
    },
  );
  const url = await start(
    t,
    createServer((req, res) => {
      if (!entry.handle(req, res)) res.end();
    }),
  );
  const head = await read(url, "/admin", { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(head.body, "");
  assert.equal(reads, 0);
  const branded = await read(url, "/admin");
  assert.equal(branded.status, 200);
  assert.match(branded.body, /Local &amp; Studio/);
  assert.ok(branded.body.includes(brand.icon_url));
  const offline = await read(url, "/admin");
  assert.equal(offline.status, 200);
  assert.match(offline.body, /Everunfold/);
  assert.equal(reads, 2);
});
