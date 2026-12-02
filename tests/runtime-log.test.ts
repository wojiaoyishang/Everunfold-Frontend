import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { frontendHTTPAccess } from "../src/server/http-access";
import { frontendHandler } from "../src/server/http";
import { runtimeLogger } from "../src/server/runtime-log";
import { workspaceRelay } from "../src/server/workspace-relay";

test("access logs retain request diagnostics without query values", async (t) => {
  const lines: string[] = [];
  const logged = Promise.withResolvers<void>();
  t.mock.method(console, "info", (line: string) => {
    lines.push(line);
    logged.resolve();
  });
  t.mock.method(console, "warn", (line: string) => lines.push(line));
  const format = process.env.EVERUNFOLD_LOG_FORMAT;
  delete process.env.EVERUNFOLD_LOG_FORMAT;
  t.after(() => {
    if (format !== undefined) process.env.EVERUNFOLD_LOG_FORMAT = format;
  });
  const access = frontendHTTPAccess({
    baseUrl: "",
    nodeId: "log-tests",
    inboundToken: "",
    outboundToken: "",
  });
  const server = createServer((request, response) => {
    access.observe(request, response, request.url!);
    response.end();
  });
  server.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  const response = await fetch(
    `http://127.0.0.1:${port}/health/live?token=private-query`,
    { headers: { "User-Agent": "Everunfold-Test/1.0" } },
  );
  await response.text();
  await logged.promise;
  assert.equal(response.status, 200);
  runtimeLogger.warn("published", "已发布", { symbol: "文章.publish" });
  assert.equal(lines.length, 2);
  const [accessRecord, appRecord] = lines.map((line) => JSON.parse(line));
  assert.equal(accessRecord.request_url, "/health/live");
  assert.equal(accessRecord.message, "GET /health/live → 200");
  assert.equal(accessRecord.user_agent, "Everunfold-Test/1.0");
  assert.equal(accessRecord.node_id, "log-tests");
  assert.equal(accessRecord.outcome, "completed");
  assert.match(accessRecord.request_id, /^[a-f0-9]{32}$/);
  assert.ok(accessRecord.duration_ms >= 0);
  assert.ok(!lines[0].includes("private-query"));
  assert.equal(appRecord.symbol, "文章.publish");
  assert.equal(appRecord.level, "warning");
});

test("frontend and workspace errors are classified without logging request or error contents", async (t) => {
  const lines: string[] = [];
  t.mock.method(console, "warn", (line: string) => lines.push(line));
  t.mock.method(console, "error", (line: string) => lines.push(line));
  const format = process.env.EVERUNFOLD_LOG_FORMAT;
  delete process.env.EVERUNFOLD_LOG_FORMAT;
  t.after(() => {
    if (format !== undefined) process.env.EVERUNFOLD_LOG_FORMAT = format;
  });
  const access = frontendHTTPAccess({
    baseUrl: "",
    nodeId: "test",
    inboundToken: "",
    outboundToken: "",
  });
  const relay = workspaceRelay("http://127.0.0.1", Buffer.alloc(0));
  const handler = frontendHandler(
    () => {
      throw new SyntaxError("private_exception_payload");
    },
    () => {},
  );
  const server = createServer((req, res) => {
    access.observe(req, res, req.url!);
    if (!relay.handle(req, res)) void handler(req, res);
  });
  server.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  for (const [url, status] of [
    ["/__workspace/request/test?token=private_query", 403],
    ["/page?token=private_query", 503],
  ] as const) {
    const response = await fetch(origin + url, {
      headers: { Authorization: "Bearer private_header" },
    });
    assert.equal(response.status, status);
    await response.text();
  }
  assert.equal(lines.length, 2);
  assert.ok(!lines.join("").includes("private_"));
  const [denied, failed] = lines.map((line) => JSON.parse(line));
  assert.equal(denied.level, "warning");
  assert.equal(denied.error_code, "workspace_forbidden");
  assert.equal(failed.level, "error");
  assert.equal(failed.error_code, "frontend_unavailable");
  assert.equal(failed.cause_code, "SyntaxError");
  assert.equal(failed.event, "http_access");
});
