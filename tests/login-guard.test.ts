import assert from "node:assert/strict";
import test from "node:test";
import { listLoginBans, releaseLoginBan } from "@/core/contracts/accounts";
import { authFailureMessage } from "../src/core/auth/session";
import { RequestError } from "../src/core/http/request";

test("a temporary source ban is distinguished from the general request rate limit", () => {
  assert.match(
    authFailureMessage(new RequestError("http", 429, 42979), "login"),
    /封禁/,
  );
  assert.doesNotMatch(
    authFailureMessage(new RequestError("http", 429, 42901), "login"),
    /封禁/,
  );
});

test("login ban requests keep pagination in the query and bind unblocking to the session CSRF token", async () => {
  const url = "https://example.test";
  const data = { items: [], total: 0, page: 2, page_size: 25 };
  const ok = () => Response.json({ success: true, code: 200, msg: "ok", data });
  const list = await listLoginBans(
    url,
    { page: 2 },
    {
      fetcher: async (input, init) => {
        assert.equal(String(input), url + "/v1/admin/access/login-bans?page=2");
        assert.equal(init?.credentials, "include");
        return ok();
      },
    },
  );
  assert.equal(list.data.page, 2);
  await releaseLoginBan(url, { address: "2001:db8::7" }, "token", {
    fetcher: async (input, init) => {
      assert.equal(String(input), url + "/v1/admin/access/login-bans/release");
      assert.equal(init?.method, "POST");
      assert.equal(new Headers(init?.headers).get("X-CSRF-Token"), "token");
      assert.deepEqual(JSON.parse(String(init?.body)), {
        address: "2001:db8::7",
      });
      return ok();
    },
  });
});
