import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

const run = promisify(execFile);

test("deployment sync uses the active profile and only reports a verified queue acknowledgement", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "everunfold-trigger-sync-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const token = "synthetic-sync-trigger-token-".repeat(2);
  const requests: { method?: string; url?: string; token?: string }[] = [];
  const ids: string[] = [];
  let status = 200;
  let showInventory = true;
  let showHealth = true;
  const acknowledgement = {
    success: true,
    code: 200,
    data: { node_id: "active-node", queued: true },
  };
  let body = JSON.stringify(acknowledgement);
  const backend = createServer((request, response) => {
    requests.push({
      method: request.method,
      url: request.url,
      token: request.headers.authorization,
    });
    request.resume();
    if (request.method === "GET") {
      assert.equal(request.headers["x-everunfold-sync-id"], undefined);
      if (showHealth && request.url === "/health/live") {
        response.writeHead(200, { "Content-Type": "application/json" });
        return response.end(
          JSON.stringify({
            success: true,
            code: 200,
            data: { status: "alive", stage: "browser-auth" },
          }),
        );
      }
      if (showInventory && request.url === "/internal/extensions/active-node") {
        response.writeHead(405, { Allow: "POST" });
        return response.end();
      }
      response.writeHead(404);
      return response.end();
    }
    const id = request.headers["x-everunfold-sync-id"];
    assert.equal(typeof id, "string");
    assert.match(
      String(id),
      /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/,
    );
    ids.push(String(id));
    response.writeHead(status, {
      "Content-Type": "application/json",
      ...(status === 404 ? {} : { "X-Everunfold-Sync-Id": String(id) }),
      ...(status === 302 ? { Location: "/redirect-check" } : {}),
    });
    response.end(body);
  });
  backend.listen(0, "127.0.0.1");
  await once(backend, "listening");
  t.after(() => new Promise<void>((resolve) => backend.close(() => resolve())));
  const origin = `http://127.0.0.1:${(backend.address() as AddressInfo).port}`;
  const config = path.join(root, "active-config.yaml");
  const data = path.join(root, "instance");
  const logs = path.join(data, "logs");
  await mkdir(logs, { recursive: true });
  await writeFile(path.join(logs, "trigger-sync-2000-01-01.jsonl"), "");
  await writeFile(path.join(logs, "other-service.log"), "keep");
  const helper = path.join(root, "mounted-helper.mjs");
  await copyFile("tools/trigger-sync.mjs", helper);
  const profile = (id: string, baseUrl: string, tokenReference: string) => ({
    FRONTEND_NODE_ID: id,
    BACKEND_BASE_URL: "https://public.example.test",
    source_epoch: "12345678-1234-1234-1234-123456789abc",
    backend: { base_url: baseUrl, nextjs_to_fastapi_token_env: tokenReference },
  });
  await writeFile(
    config,
    JSON.stringify({
      version: 1,
      component: "frontend",
      application: {},
      environment: {
        EVERUNFOLD_DATA_DIR: data,
        ACTIVE_TEST_TOKEN: token,
        OTHER_TEST_TOKEN: "unused-sync-trigger-token-".repeat(2),
      },
      connection_profiles: {
        active: "target",
        profiles: {
          target: profile("active-node", origin, "ACTIVE_TEST_TOKEN"),
          other: profile(
            "other-node",
            "http://127.0.0.1:1",
            "OTHER_TEST_TOKEN",
          ),
        },
      },
    }),
  );
  const trigger = (...args: string[]) =>
    run(
      process.execPath,
      ["--import", "tsx", ...(args.length ? args : [helper])],
      {
        env: { CONFIG_FILE: config, NODE_ENV: "test", PATH: process.env.PATH },
      },
    );
  const result = await trigger();
  assert.ok(result.stdout.includes("同步请求编号 " + ids[0]));
  assert.match(result.stdout, /active-node.*已入队/);
  assert.ok(
    result.stdout.includes(
      `POST ${origin}/internal/frontend-nodes/active-node/sync（后端内部连接 URL）`,
    ),
  );
  assert.ok(result.stdout.includes(config) && result.stdout.includes("target"));
  assert.ok(!result.stdout.includes("public.example.test"));
  assert.doesNotMatch(result.stdout + result.stderr, new RegExp(token));
  const expectedRequest = {
    method: "POST",
    url: "/internal/frontend-nodes/active-node/sync",
    token: `Bearer ${token}`,
  };
  assert.deepEqual(requests, [expectedRequest]);
  const fromStdin = trigger("--input-type=module");
  fromStdin.child.stdin?.end(await readFile(helper));
  assert.match((await fromStdin).stdout, /active-node.*已入队/);

  const expectFailure = async (
    diagnostic: RegExp,
    source = "后端内部连接 URL",
  ) => {
    await assert.rejects(trigger(), (error: Error) => {
      const result = error as Error & {
        code: number;
        stdout: string;
        stderr: string;
      };
      assert.equal(result.code, 1);
      assert.match(result.stderr, diagnostic);
      assert.ok(
        result.stdout.includes(
          `POST ${origin}${expectedRequest.url}（${source}）`,
        ),
      );
      assert.doesNotMatch(result.stdout + result.stderr, new RegExp(token));
      return true;
    });
  };
  status = 302;
  await expectFailure(/重定向/);
  status = 403;
  body = token;
  await expectFailure(/后端拒绝请求/);
  status = 200;
  body = JSON.stringify({
    ...acknowledgement,
    data: { node_id: "other-node", queued: true },
  });
  await expectFailure(/未确认任务入队/);
  assert.deepEqual(requests, Array(5).fill(expectedRequest));

  // A valid internal address can expose inventory or articles but hide manual sync.
  status = 404;
  body = token;
  const start = requests.length;
  await expectFailure(/HTTP 404.*插件上报路由支持 POST/);
  assert.deepEqual(requests[start], expectedRequest);
  assert.deepEqual(
    requests
      .slice(start + 1)
      .map((r) => r.url)
      .sort(),
    ["/health/live", "/internal/extensions/active-node"],
  );
  assert.ok(
    requests
      .slice(start + 1)
      .every((r) => r.method === "GET" && r.token === undefined),
  );
  showInventory = false;
  await expectFailure(/HTTP 404.*已确认是 Everunfold FastAPI/);
  showHealth = false;
  await expectFailure(/HTTP 404.*未能确认 Everunfold FastAPI/);
  body = JSON.stringify({ success: false, code: 40420, msg: token });
  const beforeNodeError = requests.length;
  await expectFailure(/40420.*节点 ID/);
  assert.deepEqual(requests.slice(beforeNodeError), [expectedRequest]);

  const saved = JSON.parse(await readFile(config, "utf8"));
  const active = saved.connection_profiles.profiles.target;
  active.BACKEND_BASE_URL = origin;
  delete active.backend.base_url;
  await writeFile(config, JSON.stringify(saved));
  await expectFailure(/40420/, "内部 URL 留空，沿用后端发布 URL");
  const journal: Record<string, unknown>[] = [];
  for (const name of await readdir(logs)) {
    if (name === "other-service.log") continue;
    assert.notEqual(name, "trigger-sync-2000-01-01.jsonl");
    const filename = path.join(logs, name);
    assert.equal((await stat(filename)).mode & 0o777, 0o600);
    const text = await readFile(filename, "utf8");
    assert.ok(!text.includes(token));
    journal.push(
      ...text
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line)),
    );
  }
  assert.equal(
    await readFile(path.join(logs, "other-service.log"), "utf8"),
    "keep",
  );
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) {
    const attempt = journal.filter((entry) => entry.sync_request_id === id);
    assert.deepEqual(
      attempt.map((entry) => entry.event),
      ["sync_request_started", "sync_request_finished"],
    );
    assert.equal(attempt[1].node_id, "active-node");
    assert.equal(attempt[1].profile, "target");
    assert.equal(attempt[1].target, origin + expectedRequest.url);
    assert.equal(typeof attempt[1].duration_ms, "number");
  }
  assert.ok(
    journal.some((e) => e.code === "sync_queued" && e.sync_id_echoed === true),
  );
  assert.ok(
    journal.some(
      (e) =>
        e.status === 404 &&
        e.sync_id_echoed === false &&
        e.health_probe_confirmed === true &&
        e.inventory_probe_allows_post === true,
    ),
  );
  assert.ok(
    journal.some(
      (e) => e.backend_code === 40420 && e.target_source === "BACKEND_BASE_URL",
    ),
  );
  // A read-only/broken log mount must never turn a queued sync into a failed operation.
  saved.environment.EVERUNFOLD_DATA_DIR = config;
  active.backend.base_url = origin;
  await writeFile(config, JSON.stringify(saved));
  status = 200;
  body = JSON.stringify(acknowledgement);
  const unwritable = await trigger();
  assert.match(unwritable.stdout, /已入队/);
  assert.match(unwritable.stderr, /同步日志无法写入.*sync_queued/);
  assert.ok(!unwritable.stderr.includes(token));
});
