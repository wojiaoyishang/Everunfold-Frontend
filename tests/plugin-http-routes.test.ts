import assert from "node:assert/strict";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { readConfigurationFiles } from "../src/core/config/files";
import {
  publicPackage,
  readInstalledPlugins,
} from "../src/server/plugins/packages";
import { loadPluginHttpRoutes } from "../src/server/plugins/routes";
import { frontendHandler } from "../src/server/http";

const token = "fixture-abcdefghijklmnopqrstuvwxyz1234";
const namespace = "/internal/plugins/example.http/v1";
const declaration = `
import { defineServerPlugin } from '@everunfold/plugin-sdk/server';
export default defineServerPlugin(({ routes, readEnvironment, requestBackend, readPluginSettings }) => {
  if (readPluginSettings().empty) return;
  routes.register({ methods: ['GET'], path: '${namespace}/identify', listener: 'internal',
    internalAuth: { allowedPeerIps: ['127.0.0.0/8'], token: '${token}' },
    async handler({ response }) {
      const result = await requestBackend('/v1/sample/identity', {method:'POST', json:{check:true}});
      response.writeHead(result.status).end(await result.text());
    }
  });
  routes.register({ methods: ['GET'], path: '/export/:record', handler({ response, params, url }) {
    response.end(params.record + ':' + url.searchParams.get('format'));
  }});
  routes.register({ methods: ['GET', 'HEAD'], path: '/*asset', publicPrefix: () => readEnvironment().PLUGIN_TEST_PREFIX,
    handler({ response, params }) { response.end(params.asset); }
  });
  for (const [path, allowed] of [['objects', '127.0.0.0/8'], ['blocked', '192.0.2.0/24']]) {
    routes.register({ methods: ['PUT'], path: '${namespace}/' + path + '/*key', listener: 'internal',
      internalAuth: { allowedPeerIps: [allowed], token: '${token}' },
      async handler({ request, response, params }) {
        const body = [];
        for await (const chunk of request) body.push(chunk);
        response.end(params.key + ':' + Buffer.concat(body).toString());
      }
    });
  }
});`;

test("SDK 2 packages register private and public HTTP routes on their own listeners", async () => {
  const { buildPlugin } = await import("../tools/plugins/build.mjs");
  const root = await mkdtemp(path.join(tmpdir(), "everunfold-plugin-routes-"));
  const source = path.join(root, "src/plugins/http");
  const configPath = path.join(root, "config.yaml");
  let backendUrl: string;
  const configure = (prefix: string, enabled = "['example.http']") =>
    writeFile(
      configPath,
      `version: 1\ncomponent: frontend\nenvironment:\n  PLUGIN_TEST_PREFIX: '${prefix}'\n  TEST_NODE_AUTH: '${token}'\napplication:\n  FRONTEND_NODE_ID: example\n  BACKEND_BASE_URL: https://public.invalid\n  backend:\n    base_url: ${backendUrl}\n    nextjs_to_fastapi_token_env: TEST_NODE_AUTH\n  plugins:\n    server_enabled: ${enabled}\n`,
    );
  const servers: Server[] = [];
  function start(server: Server) {
    servers.push(server);
    server.listen(0, "127.0.0.1");
    return once(server, "listening").then(
      () => `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    );
  }
  try {
    await mkdir(source, { recursive: true });
    await mkdir(path.join(root, "public/reference"), { recursive: true });
    await writeFile(
      path.join(root, "tsconfig.json"),
      JSON.stringify({ extends: path.resolve("tsconfig.json") }),
    );
    await writeFile(
      path.join(source, "plugin.ts"),
      `export default {id: 'example.http', title: 'HTTP', version: '1.0.0', setup() {}};`,
    );
    await writeFile(path.join(source, "server.ts"), declaration);
    backendUrl = await start(
      createServer(async (request, response) => {
        const chunks: Buffer[] = [];
        for await (const chunk of request) chunks.push(Buffer.from(chunk));
        const verified =
          request.method === "POST" &&
          request.url === "/v1/sample/identity" &&
          request.headers.authorization === "Bearer " + token &&
          Buffer.concat(chunks).toString() === '{"check":true}';
        response
          .writeHead(verified ? 200 : 403)
          .end(verified ? request.headers["x-everunfold-node-id"] : "");
      }),
    );
    await configure("/uploads/files");
    const manifest = await buildPlugin(root, "http");
    assert.equal(manifest.protocol, "plugin-package-3");
    assert.ok(manifest.entries.server);
    assert.equal("server" in publicPackage(manifest).entries, false);
    assert.equal(
      Object.hasOwn(manifest.assets, manifest.entries.server),
      false,
    );
    const configuration = readConfigurationFiles(root).settings;
    const routes = await loadPluginHttpRoutes(root, configuration, undefined, [
      "example.http",
    ]);
    assert.ok(routes);
    assert.deepEqual(routes.routeCounts, { "example.http": 5 });
    const empty = await loadPluginHttpRoutes(
      root,
      configuration,
      undefined,
      ["example.http"],
      {
        "example.http": { empty: true },
      },
    );
    assert.deepEqual(empty?.routeCounts, { "example.http": 0 });
    assert.equal(
      await loadPluginHttpRoutes(root, configuration, undefined, []),
      undefined,
    );
    const web = await start(
      createServer(
        frontendHandler(
          (_request, response) => response.end("web fallback"),
          (_request, response) => response.writeHead(404).end(),
          undefined,
          undefined,
          routes.web,
        ),
      ),
    );
    const internal = await start(
      createServer(async (request, response) => {
        if (!(await routes.internal(request, response)))
          response.writeHead(404).end();
      }),
    );
    const identified = await fetch(internal + namespace + "/identify", {
      headers: { Authorization: "Bearer " + token },
    });
    assert.equal(identified.status, 200);
    assert.equal(await identified.text(), "example");
    assert.equal(
      await (await fetch(web + "/export/hello?format=json")).text(),
      "hello:json",
    );
    assert.equal(
      (await fetch(web + "/export/hello", { method: "POST" })).headers.get(
        "allow",
      ),
      "GET",
    );
    assert.equal(
      await (await fetch(web + "/uploads/files/year/item.png")).text(),
      "year/item.png",
    );
    assert.equal(
      await (await fetch(web + "/uploads/files/not%2Fcanonical.png")).text(),
      "web fallback",
    );
    await configure("/assets/media");
    assert.equal(
      await (await fetch(web + "/assets/media/year/item.png")).text(),
      "year/item.png",
    );
    assert.equal(
      await (await fetch(web + "/uploads/files/year/item.png")).text(),
      "web fallback",
    );
    for (const blocked of ["/admin", "/reference"]) {
      await configure(blocked);
      assert.equal(
        await (await fetch(web + blocked + "/year/item.png")).text(),
        "web fallback",
      );
    }
    const address = namespace + "/objects/year/file.png";
    const authorized = {
      method: "PUT",
      body: "payload",
      headers: { Authorization: `Bearer ${token}` },
    };
    assert.equal((await fetch(web + address, authorized)).status, 404);
    assert.equal(
      (await fetch(internal + address, { method: "PUT", body: "payload" }))
        .status,
      403,
    );
    assert.equal(
      (
        await fetch(internal + namespace + "/blocked/fake.png", {
          ...authorized,
          headers: { ...authorized.headers, "X-Forwarded-For": "192.0.2.50" },
        })
      ).status,
      403,
    );
    assert.equal(
      await (await fetch(internal + address, authorized)).text(),
      "year/file.png:payload",
    );
    await configure("/uploads", "[]");
    assert.equal((await fetch(internal + address, authorized)).status, 503);

    const old = path.join(root, "old");
    await cp(path.join(root, "plugins/http"), path.join(old, "http"), {
      recursive: true,
    });
    await writeFile(
      path.join(old, "http/manifest.json"),
      JSON.stringify({ ...manifest, protocol: "plugin-package-1", sdk: 1 }),
    );
    const scanned = await readInstalledPlugins(
      old,
      path.join(root, "old-cache"),
    );
    assert.equal(scanned.packages.length, 0);
    assert.equal(scanned.errors.length, 1);
  } finally {
    await Promise.all(
      servers.map(
        (server) =>
          new Promise<void>((resolve) => server.close(() => resolve())),
      ),
    );
    await rm(root, { recursive: true, force: true });
  }
});
