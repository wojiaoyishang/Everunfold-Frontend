import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { once } from "node:events";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { stringify } from "yaml";
import { readConfigurationFiles } from "../src/core/config/files";
import { loadPluginHttpRoutes } from "../src/server/plugins/routes";
import { FileSettingsStore } from "../src/server/settings/store";
import { configuredSettingsRuntime } from "../src/server/settings/runtime";

test("the installed media mirror checks credentials and durably applies media changes", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "media-mirror-test-"));
  const configFile = path.join(root, "config.yaml");
  const previousConfigFile = process.env.CONFIG_FILE;
  process.env.CONFIG_FILE = configFile;
  t.after(async () => {
    if (previousConfigFile === undefined) delete process.env.CONFIG_FILE;
    else process.env.CONFIG_FILE = previousConfigFile;
    await rm(root, { recursive: true });
  });
  const node = "node-b";
  const epoch = randomUUID();
  const directory = path.join(
    root,
    "var/instance/media-mirror",
    node,
    epoch,
    "uploads",
  );
  const token = randomBytes(32).toString("hex");
  const key = `2026/11/${randomUUID()}/original.woff2`;
  const object = path.join(directory, key);
  const payload = "wOF2 fixture for media transfer";
  const sha256 = createHash("sha256").update(payload).digest("hex");
  const targetPath = "/internal/plugins/core.media-mirror/v1/objects/" + key;
  function saveConfig(
    prefix = "",
    sourceEpoch = epoch,
    peers = ["127.0.0.1/32"],
    credential = token,
    legacyDirectory?: string,
  ) {
    return writeFile(
      configFile,
      stringify({
        version: 1,
        component: "frontend",
        application: {
          FRONTEND_NODE_ID: node,
          BACKEND_BASE_URL: "http://127.0.0.1:8011",
          settings: { source_epoch: sourceEpoch },
          backend: {
            allowed_peer_ips: peers,
            fastapi_to_nextjs_token_env: "TEST_NODE_IN",
          },
        },
        environment: {
          TEST_NODE_IN: credential,
          ...(legacyDirectory
            ? { EVERUNFOLD_MEDIA_MIRROR_DIRECTORY: legacyDirectory }
            : {}),
          ...(prefix ? { EVERUNFOLD_MEDIA_MIRROR_PUBLIC_PREFIX: prefix } : {}),
        },
      }),
    );
  }
  const load = () =>
    loadPluginHttpRoutes(
      root,
      readConfigurationFiles(root).settings,
      undefined,
      ["core.media-mirror"],
    );
  const { buildPlugin } = await import("../tools/plugins/build.mjs");
  await buildPlugin(process.cwd(), "media-mirror-receiver", {
    output: path.join(root, "plugins"),
  });
  await saveConfig();
  let routes = await load();
  assert.ok(routes);

  async function listen(listener: "web" | "internal" | "paired") {
    const runtime = configuredSettingsRuntime(
      root,
      undefined,
      undefined,
      (req, res) => routes!.paired(req, res),
    );
    const server = createServer(async (request, response) => {
      try {
        if (listener === "paired")
          return await runtime.handler(request, response);
        if (!(await routes![listener](request, response)))
          response.writeHead(404).end();
      } catch {
        response.destroy();
      }
    }).listen(0, "127.0.0.1");
    t.after(
      () => new Promise<void>((resolve) => server.close(() => resolve())),
    );
    await once(server, "listening");
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  const publicUrl = await listen("web");
  const privateUrl = await listen("paired");
  const separate = await listen("internal");
  const target = privateUrl + targetPath;
  const media = publicUrl + "/uploads/" + key;
  const event1 = randomUUID();
  const event2 = randomUUID();
  const event3 = randomUUID();
  const event4 = randomUUID();
  function send(
    method: string,
    revision: number,
    eventId: string,
    visibility: string,
    extra?: Record<string, string>,
    body = method === "PUT" ? payload : undefined,
    destination = target,
  ) {
    return fetch(destination, {
      method,
      headers: {
        Authorization: "Bearer " + token,
        "X-Everunfold-Node": node,
        "X-Everunfold-Source-Epoch": epoch,
        "X-Everunfold-Revision": String(revision),
        "X-Everunfold-Event-Id": eventId,
        "X-Everunfold-Sha256": sha256,
        "X-Everunfold-Visibility": visibility,
        ...(body === undefined
          ? {}
          : {
              "Content-Type": "application/octet-stream",
              "X-Everunfold-Mime": "font/woff2",
              "X-Everunfold-Filename": encodeURIComponent("測試.woff2"),
            }),
        ...extra,
      },
      body,
    });
  }

  assert.equal(
    (
      await send("PUT", 1, event1, "ready", {
        Authorization: "Bearer invalid",
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await send("PUT", 1, event1, "ready", {
        "X-Everunfold-Source-Epoch": randomUUID(),
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await send(
        "PUT",
        1,
        event1,
        "ready",
        undefined,
        payload,
        publicUrl + targetPath,
      )
    ).status,
    404,
  );
  assert.equal((await fetch(media)).status, 404);
  assert.equal(
    (await send("PUT", 1, event1, "ready", {}, payload, separate + targetPath))
      .status,
    404,
  );
  const probe = (origin: string) =>
    fetch(origin + "/internal/plugins/core.media-mirror/v1/status", {
      headers: {
        Authorization: "Bearer " + token,
        "X-Everunfold-Node": node,
        "X-Everunfold-Source-Epoch": epoch,
        "X-Forwarded-For": "192.0.2.1",
      },
    });
  assert.deepEqual(await (await probe(privateUrl)).json(), {
    node_id: node,
    source_epoch: epoch,
  });
  await saveConfig("", epoch, ["192.0.2.1"]);
  assert.equal((await probe(await listen("paired"))).status, 403);
  await saveConfig("", epoch, undefined, randomBytes(32).toString("hex"));
  assert.equal((await probe(privateUrl)).status, 503);
  await saveConfig();
  assert.equal(
    (await send("PUT", 1, event1, "ready", {}, "wrong")).status,
    422,
  );
  await assert.rejects(access(object), { code: "ENOENT" });
  assert.deepEqual(await (await send("PUT", 1, event1, "ready")).json(), {
    event_id: event1,
    revision: 1,
    outcome: "applied",
  });
  assert.equal(await readFile(object, "utf8"), payload);
  assert.equal((await fetch(media)).status, 404); // Synchronization does not publish a new URL.
  await saveConfig("/uploads");
  await wait(1100);
  assert.equal(
    (await fetch(media, { method: "HEAD" })).headers.get("content-type"),
    "font/woff2",
  );
  const partial = await fetch(media, { headers: { Range: "bytes=0-3" } });
  assert.equal(partial.status, 206);
  assert.equal(await partial.text(), "wOF2");
  assert.equal(
    (await fetch(media, { headers: { Range: "bytes=100-200" } })).status,
    416,
  );
  assert.equal(
    (await fetch(media, { headers: { "If-None-Match": '"' + sha256 + '"' } }))
      .status,
    304,
  );

  assert.equal((await send("PATCH", 2, event2, "hidden")).status, 200);
  assert.equal((await fetch(media)).status, 404);
  assert.equal(await readFile(object, "utf8"), payload);
  assert.equal(
    (await (await send("PUT", 1, event1, "ready")).json()).outcome,
    "stale",
  );
  assert.equal((await fetch(media)).status, 404);

  await rm(object);
  assert.equal((await send("PATCH", 3, event3, "ready")).status, 409);
  assert.equal((await send("PUT", 3, event3, "ready")).status, 200);
  routes = await load();
  assert.equal(await (await fetch(media)).text(), payload);
  await rm(object);
  assert.equal(
    (await (await send("PUT", 3, event3, "ready")).json()).outcome,
    "duplicate",
  );
  assert.equal(await (await fetch(media)).text(), payload);

  await saveConfig("/assets/media");
  await wait(1100);
  assert.equal((await fetch(media)).status, 404);
  const newUrl = publicUrl + "/assets/media/" + key;
  assert.equal(await (await fetch(newUrl)).text(), payload);

  const config = readConfigurationFiles(root).settings;
  const policies = new FileSettingsStore(
    path.resolve(root, config.settings.directory),
    node,
    epoch,
  );
  async function applyPolicy(revision: number, prefix?: string) {
    await policies.apply({
      protocol: "settings-1",
      node_id: node,
      source_epoch: epoch,
      resource: "cache-policy",
      revision,
      value: {
        dynamic_freshness_seconds: 30,
        request_timeout_seconds: 8,
        retry_delay_ms: 1500,
        batch_delay_ms: 24,
        ...(prefix === undefined ? {} : { media_mirror_public_prefix: prefix }),
      },
    });
    await wait(1100);
  }
  await applyPolicy(1, "/mirrored");
  const override = publicUrl + "/mirrored/" + key;
  assert.equal((await fetch(newUrl)).status, 404);
  assert.equal(await (await fetch(override)).text(), payload);
  await applyPolicy(2, "");
  assert.equal((await fetch(override)).status, 404);
  assert.equal((await fetch(newUrl)).status, 404);
  await policies.clear("cache-policy");
  await wait(1100);
  assert.equal((await fetch(newUrl)).status, 404);
  await applyPolicy(3);
  assert.equal(await (await fetch(newUrl)).text(), payload);

  assert.equal((await send("DELETE", 4, event4, "hidden")).status, 200);
  assert.equal((await fetch(newUrl)).status, 404);
  await assert.rejects(access(object), { code: "ENOENT" });
  assert.equal(
    (await (await send("DELETE", 4, event4, "hidden")).json()).outcome,
    "duplicate",
  );
  assert.equal((await send("PUT", 5, randomUUID(), "ready")).status, 409);

  await saveConfig("/assets/media", randomUUID(), undefined, token, directory);
  await assert.rejects(load(), /another pairing/);
});
