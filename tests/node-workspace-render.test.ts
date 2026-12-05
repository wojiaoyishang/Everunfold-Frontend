import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import {
  renderWorkspace,
  verifiedWorkspace,
  workspaceHeader,
} from "../src/server/settings/workspace-render";
import { workspacePath } from "../src/core/admin/workspace-path";

test("only a local admin page is restored when switching nodes", () => {
  assert.equal(
    workspacePath(
      "/admin/media?__ew_node=node-b&__ew_bound=1&__ew_frame=temporary&view=list#items",
    ),
    "/admin/media?view=list#items",
  );
  for (const path of [
    "/admin",
    "/admin/content/article/new?mode=blocks#title",
    "/admin/plugins/example/settings",
  ])
    assert.equal(workspacePath(path), path);
  for (const path of [
    "https://blog.test/admin",
    "//node.test/admin",
    "/admin/../login",
    "/admin/_nodes/settings",
    "/admin/%5c/other",
    "/admin/%252F",
    "/admin-area",
  ])
    assert.equal(workspacePath(path), null);
});

test("a paired renderer supplies its own signed identity and never passes administrator or internal credentials to the document", async () => {
  const secret = "fixture".repeat(8);
  const identity = { node_id: "node-b", source_epoch: "epoch" };
  const origin = "https://a.blog.test",
    parent = origin;
  const server = createServer((req, res) => {
    void renderWorkspace(
      req,
      res,
      identity,
      secret,
      async (document, output) => {
        const marker = document.headers[workspaceHeader];
        assert.equal(typeof marker, "string");
        assert.equal(verifiedWorkspace(String(marker), secret, "node-a"), null);
        assert.equal(
          verifiedWorkspace(
            String(marker),
            "different".repeat(8),
            identity.node_id,
          ),
          null,
        );
        assert.equal(
          verifiedWorkspace(String(marker), secret, identity.node_id)?.parent,
          parent,
        );
        output.end(
          JSON.stringify({ url: document.url, headers: document.headers }),
        );
      },
    ).catch(() => res.writeHead(500).end());
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const url = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
    const headers = {
      "x-everunfold-node-id": identity.node_id,
      "x-everunfold-source-epoch": identity.source_epoch,
      "x-everunfold-workspace-origin": origin,
      "x-everunfold-workspace-parent": parent,
      "x-everunfold-workspace-path":
        "/admin/content/article/new?mode=components",
      "x-everunfold-admin-locale": "zh-CN",
      [workspaceHeader]: "client-value",
      authorization: "Bearer fixture",
      cookie: "admin=fixture",
    };
    const response = await fetch(url, { method: "POST", headers });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-everunfold-render-node"), "node-b");
    const document = await response.json();
    assert.equal(document.headers.host, new URL(origin).host);
    assert.equal(document.headers.origin, origin);
    assert.equal(document.headers.cookie, "everunfold-admin-locale=zh-CN");
    assert.equal(document.headers.authorization, undefined);
    assert.equal(document.headers["x-everunfold-source-epoch"], undefined);
    assert.equal(document.url, headers["x-everunfold-workspace-path"]);
    assert.equal(
      (
        await fetch(url, {
          headers: {
            ...headers,
            "x-everunfold-workspace-origin": "https://obsolete.test",
          },
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await fetch(url, {
          headers: { ...headers, "x-everunfold-source-epoch": "obsolete" },
        })
      ).status,
      409,
    );
    assert.equal(
      (
        await fetch(url, {
          headers: {
            ...headers,
            "x-everunfold-workspace-path": "/internal/settings/status",
          },
        })
      ).status,
      404,
    );
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((e) => (e ? reject(e) : resolve())),
    );
  }
});
