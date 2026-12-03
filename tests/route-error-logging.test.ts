import assert from "node:assert/strict";
import test from "node:test";
import { onRequestError } from "../src/instrumentation";

test("server render failures log the matching digest and stack without request credentials", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const cause = new Error(
    "upstream failed with Authorization: Bearer fixture-bearer",
  );
  const error = Object.assign(new Error("homepage render failed", { cause }), {
    digest: "fixture-digest",
  });
  await onRequestError(
    error,
    {
      method: "GET",
      path: "/?token=fixture-query",
      headers: { cookie: "fixture-cookie" },
    },
    {
      routerKind: "App Router",
      routePath: "/",
      routeType: "render",
      renderSource: "react-server-components",
      revalidateReason: undefined,
    },
  );
  assert.equal(log.mock.callCount(), 1);
  const line = String(log.mock.calls[0].arguments[0]);
  assert.match(line, /request_error/);
  assert.match(line, /fixture-digest/);
  assert.match(line, /homepage render failed/);
  assert.match(line, /cause_stack/);
  assert.match(line, /upstream failed/);
  assert.doesNotMatch(line, /fixture-(?:bearer|query|cookie)/);
});
