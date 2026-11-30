import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  access,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { createServer, request } from "node:http";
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
  const plugin = "core.media-mirror";
  type MirrorOptions = { receive_directory?: string; public_prefix?: string };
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
  const load = (options?: MirrorOptions) =>
    loadPluginHttpRoutes(
      root,
      readConfigurationFiles(root).settings,
      undefined,
      [plugin],
      options ? { [plugin]: options } : undefined,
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
  function mutationHeaders(
    revision: number,
    eventId: string,
    visibility: string,
    upload: boolean,
  ) {
    return {
      Authorization: "Bearer " + token,
      "X-Everunfold-Node": node,
      "X-Everunfold-Source-Epoch": epoch,
      "X-Everunfold-Revision": String(revision),
      "X-Everunfold-Event-Id": eventId,
      "X-Everunfold-Sha256": sha256,
      "X-Everunfold-Visibility": visibility,
      ...(upload
        ? {
            "Content-Type": "application/octet-stream",
            "X-Everunfold-Mime": "font/woff2",
            "X-Everunfold-Filename": encodeURIComponent("測試.woff2"),
          }
        : {}),
    };
  }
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
        ...mutationHeaders(revision, eventId, visibility, body !== undefined),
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
  const pathsView = "?view=paths";
  const probe = (
    origin: string,
    query = "",
    headers?: Record<string, string>,
  ) =>
    fetch(origin + "/internal/plugins/core.media-mirror/v1/status" + query, {
      headers: {
        Authorization: "Bearer " + token,
        "X-Everunfold-Node": node,
        "X-Everunfold-Source-Epoch": epoch,
        "X-Forwarded-For": "192.0.2.1",
        ...headers,
      },
    });
  const identity = { node_id: node, source_epoch: epoch };
  async function expectPaths(
    defaultDirectory: string,
    effectiveDirectory = defaultDirectory,
  ) {
    const response = await probe(privateUrl, pathsView);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), {
      ...identity,
      default_receive_directory: defaultDirectory,
      effective_receive_directory: effectiveDirectory,
    });
  }
  assert.deepEqual(await (await probe(privateUrl)).json(), identity);
  assert.deepEqual(
    await (await probe(privateUrl, `${pathsView}&view=status`)).json(),
    identity,
  );
  await expectPaths(directory);
  assert.equal((await probe(publicUrl, pathsView)).status, 404);
  assert.equal((await probe(separate, pathsView)).status, 404);
  assert.equal(
    (await probe(privateUrl, pathsView, { Authorization: "Bearer invalid" }))
      .status,
    403,
  );
  assert.equal(
    (
      await probe(privateUrl, pathsView, {
        "X-Everunfold-Source-Epoch": randomUUID(),
      })
    ).status,
    403,
  );
  await saveConfig("", epoch, ["192.0.2.1"]);
  assert.equal((await probe(await listen("paired"), pathsView)).status, 403);
  await saveConfig("", epoch, undefined, randomBytes(32).toString("hex"));
  assert.equal((await probe(privateUrl)).status, 503);
  const overrideDirectory = path.join(root, "alternate-media");
  await saveConfig("", epoch, undefined, token, overrideDirectory);
  const restart = await probe(privateUrl, pathsView);
  assert.equal(restart.status, 503);
  assert.deepEqual(await restart.json(), {
    error: "receiver_restart_required",
  });
  routes = await load();
  await expectPaths(overrideDirectory);
  await saveConfig();
  routes = await load();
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
  async function applyPolicy(
    revision: number,
    prefix?: string,
    options?: MirrorOptions,
    enabled = true,
  ) {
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
        ...(options
          ? {
              plugins: {
                enabled: enabled ? [plugin] : [],
                services: enabled ? [plugin] : [],
                options: { [plugin]: options },
              },
            }
          : {}),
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

  const custom = {
    receive_directory: "library/archive",
    public_prefix: "/library-media",
  };
  const locationHeader = {
    "X-Everunfold-Mirror-Location": custom.receive_directory,
  };
  const customDirectory = path.join(
    directory + ".locations",
    custom.receive_directory,
    ".objects",
  );
  const customObject = path.join(customDirectory, key);
  const customUrl = publicUrl + custom.public_prefix + "/" + key;
  await assert.rejects(
    load({ receive_directory: "../escape" }),
    /Invalid media mirror receive directory/,
  );
  await assert.rejects(load({ public_prefix: "/admin/media" }), /冲突/);

  // Stage a real request in the old worker before switching to the new policy.
  const late = request(target, {
    method: "PUT",
    headers: {
      ...mutationHeaders(3, event3, "ready", true),
      "Content-Length": Buffer.byteLength(payload),
    },
  });
  late.setTimeout(10000, () =>
    late.destroy(new Error("Late test request timed out")),
  );
  const lateStatus = new Promise<number | undefined>((resolve, reject) => {
    late.once("response", (response) => {
      response.resume();
      resolve(response.statusCode);
    });
    late.once("error", reject);
  });
  void lateStatus.catch(() => {});
  try {
    late.write(payload.slice(0, 4));
    const staging = path.join(directory + ".everunfold-mirror", "staging");
    let staged = false;
    for (let attempt = 0; attempt < 50 && !staged; attempt++) {
      await wait(20);
      staged = (await readdir(staging)).length > 0;
    }
    assert.equal(staged, true);
    await applyPolicy(4, custom.public_prefix, custom);
    const pending = await probe(privateUrl, pathsView);
    assert.equal(pending.status, 503);
    assert.deepEqual(await pending.json(), {
      error: "receiver_policy_pending",
    });
    assert.equal((await fetch(newUrl)).status, 404);
    routes = await load(custom);
    await expectPaths(directory, customDirectory);
    assert.equal((await fetch(customUrl)).status, 404);
    assert.equal((await send("PUT", 3, event3, "ready")).status, 409);
    assert.equal(
      (await send("PUT", 3, event3, "ready", locationHeader)).status,
      200,
    );
  } finally {
    late.end(payload.slice(4));
  }
  assert.equal(await lateStatus, 503);
  assert.equal(await readFile(customObject, "utf8"), payload);
  assert.equal(await (await fetch(customUrl)).text(), payload);
  assert.equal(await readFile(object, "utf8"), payload);

  const privateOptions = { ...custom, public_prefix: "" };
  await applyPolicy(5, "", privateOptions);
  assert.equal((await fetch(customUrl)).status, 404);
  routes = await load(privateOptions);
  assert.equal((await probe(privateUrl)).status, 200);
  assert.equal((await fetch(newUrl)).status, 404);

  await applyPolicy(6);
  routes = await load();
  assert.equal((await fetch(newUrl)).status, 404);
  assert.equal((await send("PUT", 3, event3, "ready")).status, 200);
  assert.equal(await (await fetch(newUrl)).text(), payload);
  assert.equal((await send("DELETE", 4, event4, "hidden")).status, 200);
  assert.equal((await fetch(newUrl)).status, 404);
  await assert.rejects(access(object), { code: "ENOENT" });
  assert.equal(
    (await (await send("DELETE", 4, event4, "hidden")).json()).outcome,
    "duplicate",
  );
  assert.equal((await send("PUT", 5, randomUUID(), "ready")).status, 409);

  await applyPolicy(7, custom.public_prefix, custom);
  routes = await load(custom);
  assert.equal((await fetch(customUrl)).status, 404);
  assert.equal(
    (await send("PUT", 5, randomUUID(), "ready", locationHeader)).status,
    409,
  );
  await applyPolicy(8, custom.public_prefix, custom, false);
  assert.equal((await probe(privateUrl, pathsView)).status, 503);
  assert.equal(
    (await send("PUT", 5, randomUUID(), "ready", locationHeader)).status,
    503,
  );
  await saveConfig("/assets/media", randomUUID(), undefined, token, directory);
  await assert.rejects(load(), /another pairing/);
});
