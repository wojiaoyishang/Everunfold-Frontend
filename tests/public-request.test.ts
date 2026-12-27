import assert from "node:assert/strict";
import test from "node:test";
import {
  publicReadOnce,
  withPublicRequest,
} from "../src/server/public-request";
import { reportDirective } from "../src/server/csp-report";

test("parallel requests share a pending read only within the same HTTP request", async () => {
  let calls = 0;
  const read = async () => {
    calls++;
    return {};
  };
  const one = () =>
    withPublicRequest(async () => {
      const first = publicReadOnce("term:en", read);
      await Promise.resolve();
      const second = publicReadOnce("term:en", read);
      assert.equal(first, second);
      assert.notEqual(await first, await publicReadOnce("term:zh", read));
      return first;
    });
  const [a, b] = await Promise.all([one(), one()]);
  assert.notEqual(a, b);
  assert.equal(calls, 4);
  assert.notEqual(await publicReadOnce("term:en", read), a);
});

test("report-only diagnostics accept only monitored directives and discard URLs", () => {
  const report = (name: string) =>
    JSON.stringify({
      "csp-report": {
        "effective-directive": name,
        "document-uri": "https://example.test/?private",
      },
    });
  assert.equal(reportDirective(report("base-uri")), "base-uri");
  assert.equal(reportDirective(report("object-src /something")), null);
  assert.equal(reportDirective("{}"), null);
  assert.equal(reportDirective("{"), null);
});
