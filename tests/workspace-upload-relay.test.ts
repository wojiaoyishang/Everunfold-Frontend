import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { ClientRequest, createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { mediaUploadIdleMs } from "../src/core/media/upload-timing";
import { limitRequestBody } from "../src/server/http";
import { frontendHTTPAccess } from "../src/server/http-access";
import { workspaceRelay } from "../src/server/workspace-relay";

async function listen(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return "http://127.0.0.1:" + (server.address() as AddressInfo).port;
}

test("a streamed workspace upload uses an idle deadline and records server-observed transfer progress", async (t) => {
  // Scale both upstream idle intervals while exercising real sockets and the public relay.
  const timeout = ClientRequest.prototype.setTimeout;
  t.mock.method(
    ClientRequest.prototype,
    "setTimeout",
    function (this: ClientRequest, ms: number, callback?: () => void) {
      return timeout.call(
        this,
        ms === mediaUploadIdleMs ? 500 : ms === 30000 ? 40 : ms,
        callback,
      );
    },
  );
  const format = process.env.EVERUNFOLD_LOG_FORMAT;
  delete process.env.EVERUNFOLD_LOG_FORMAT;
  t.after(() => {
    if (format !== undefined) process.env.EVERUNFOLD_LOG_FORMAT = format;
  });
  const records: string[] = [];
  for (const level of ["info", "warn", "error"] as const)
    t.mock.method(console, level, (line: string) => records.push(line));
  const heardHeaders = Promise.withResolvers<void>();
  const path = "/__workspace/request/v1/admin/media/upload";
  const delayed = randomUUID();
  const expired = "x".repeat(43);
  const backendId = randomUUID().replaceAll("-", "");
  const aborted = randomUUID();
  const partial = Promise.withResolvers<void>();
  const upstreamClosed = Promise.withResolvers<void>();
  const source = createServer((req, res) => {
    if (req.headers["x-workspace-session"] === expired) {
      res.writeHead(401).end();
      return;
    }
    heardHeaders.resolve();
    res.setHeader("x-request-id", backendId);
    res.setHeader("access-control-expose-headers", "content-type");
    if (req.url?.includes(aborted)) {
      req.once("data", () => partial.resolve());
      req.once("close", () => upstreamClosed.resolve());
    }
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
    });
    req.on("end", () => {
      const delay = req.url?.includes(delayed) ? 1500 : 90;
      const timer = setTimeout(() => res.end(String(size)), delay);
      res.once("close", () => clearTimeout(timer));
    });
  });
  const relay = workspaceRelay(await listen(source), Buffer.alloc(0));
  const access = frontendHTTPAccess({
    baseUrl: "",
    nodeId: "upload-test",
    inboundToken: "",
    outboundToken: "",
  });
  const entry = createServer((req, res) => {
    limitRequestBody(req, 40);
    access.observe(req, res, req.url!.split("?")[0]);
    relay.handle(req, res);
  });
  const origin = await listen(entry);
  t.after(() => {
    for (const server of [entry, source]) {
      server.closeAllConnections();
      server.close();
    }
  });
  function start(id: string, session = "s".repeat(43), route = path) {
    const sent = request(
      origin + route + "?upload_id=" + id + "&filename=private-file",
      {
        method: "POST",
        headers: {
          origin: "null",
          "x-workspace-entry": origin,
          "x-workspace-session": session,
          "content-type": "application/octet-stream",
          "content-length": 2,
        },
      },
    );
    const result = once(sent, "response").then(async ([response]) => {
      let body = "";
      for await (const chunk of response) body += chunk;
      return { status: response.statusCode, body, headers: response.headers };
    });
    sent.flushHeaders();
    return { sent, result };
  }
  const active = randomUUID();
  const slow = start(active);
  await heardHeaders.promise;
  slow.sent.write("a");
  await wait(90);
  slow.sent.end("b");
  const result = await slow.result;
  assert.equal(result.status, 200);
  assert.equal(result.body, "2");
  assert.equal(result.headers["x-request-id"], backendId);
  assert.match(result.headers["access-control-expose-headers"], /x-request-id/);

  const interrupted = start(aborted);
  interrupted.sent.write("a");
  await partial.promise;
  interrupted.sent.destroy();
  await assert.rejects(interrupted.result, { code: "ECONNRESET" });
  await upstreamClosed.promise;

  const expiredSession = start(randomUUID(), expired);
  const denial = await expiredSession.result;
  assert.equal(denial.status, 401);
  assert.equal(denial.headers.connection, "close");
  expiredSession.sent.destroy();

  const ordinary = start(randomUUID(), "s".repeat(43), path + "-limits");
  await assert.rejects(ordinary.result, { code: "ECONNRESET" });

  const stalledId = randomUUID();
  const stalled = start(stalledId);
  stalled.sent.write("a");
  assert.equal((await stalled.result).status, 408);
  stalled.sent.destroy();
  const waiting = start(delayed);
  waiting.sent.end("ab");
  assert.equal((await waiting.result).status, 504);

  const logs = records
    .filter((line) => line.startsWith("{"))
    .map((line) => JSON.parse(line));
  const row = (id: string) => logs.find((entry) => entry.upload_id === id);
  assert.equal(row(active).upstream_request_id, backendId);
  assert.equal(row(aborted).received_bytes, 1);
  assert.equal(row(aborted).upload_phase, "receiving");
  assert.equal(row(aborted).outcome, "aborted");
  assert.equal(row(active).declared_bytes, 2);
  assert.equal(row(active).received_bytes, 2);
  assert.ok(row(active).last_progress_ms >= 40);
  assert.equal(row(active).upload_phase, "receipt");
  assert.equal(row(stalledId).received_bytes, 1);
  assert.equal(row(stalledId).error_code, "workspace_upload_receive_timeout");
  assert.equal(row(delayed).received_bytes, 2);
  assert.equal(row(delayed).error_code, "workspace_upload_receipt_timeout");
  assert.ok(!records.join("").includes("private-file"));
});
