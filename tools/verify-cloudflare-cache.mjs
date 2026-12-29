import assert from "node:assert/strict";
import { openBrowserFixture } from "./fixtures/browser.mjs";
const fixture = await openBrowserFixture(`
import {createRoot} from "react-dom/client";
import {AdminRequestContext} from "@/core/admin/account-context";
import components from "./src/plugins/cloudflare-cache/components";
import {TextField} from "@everunfold/plugin-sdk/client";
import "./src/app/globals.css";
import "./src/themes/argon/shared.css";
import "./src/themes/argon/admin/admin.css";
const Settings=components["core.cloudflare-cache.settings"];
createRoot(document.querySelector("#root")).render(<AdminRequestContext value={{baseUrl:location.origin,csrfToken:"test"}}><main className="admin-root" data-surface="admin" style={{padding:16}}>
<div className="admin-density-controls" hidden><div className="admin-settings-field"><TextField id="reference"/></div></div>
<Settings/></main></AdminRequestContext>);
`);
try {
  for (const width of [375, 1440]) {
    const page = await fixture.browser.newPage({
      viewport: { width, height: 900 },
      hasTouch: width < 500,
      isMobile: width < 500,
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(4000);
    const posted = [];
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const binding = {
      zone: "saas.example",
      hostname: "blog.example",
      enabled: true,
      home: true,
      zone_id: "a".repeat(32),
    };
    await page.route("**/v1/plugins/core.cloudflare-cache/**", (route) => {
      const req = route.request(),
        op = req.url().split("/").pop();
      const ok = (data) =>
        route.fulfill({ json: { success: true, msg: "", code: 200, data } });
      if (op === "configuration")
        return ok({
          revision: 2,
          bindings: [binding, { ...binding, hostname: "other.example" }],
          history: [],
        });
      const body = req.postDataJSON();
      if (op === "debug")
        return ok({ zone_verified: true, message: "区域正常" });
      if (op === "targets")
        return ok({
          items: [{ title: body.kind + " 例子", path: "/" + body.kind }],
          more: false,
        });
      assert.equal(op, "purge");
      posted.push(body);
      return ok(body.paths.length);
    });
    await page.goto(fixture.origin);
    const btn = (name) => page.getByRole("button", { name, exact: true });
    const field = page.getByLabel("公开域名", { exact: true }).first();
    await field.waitFor();
    const style = (e) => {
      const s = getComputedStyle(e);
      return [s.paddingLeft, s.minBlockSize, s.borderRadius, s.backgroundColor];
    };
    const actual = await field.evaluate(style);
    assert.equal(actual[0], "11px");
    assert.deepEqual(actual, await page.locator("#reference").evaluate(style));
    await btn("调试连接").first().click();
    await page.getByText("区域正常").waitFor();
    assert.equal(posted.length, 0);
    const pick = async (label, option) => {
      await page
        .locator(".admin-settings-field")
        .filter({ hasText: label })
        .locator(".ui-select-trigger")
        .click();
      await page.getByRole("option", { name: option, exact: true }).click();
    };
    await page.getByText("article 例子").click();
    await pick("目标域名", "other.example · saas.example");
    assert(await btn("清理所选缓存").isDisabled());
    await page.getByText("article 例子").click();
    await pick("内容类型", "页面");
    await page.getByText("page 例子").click();
    await pick("内容类型", "自定义路径");
    const path = page.getByLabel("路径或本站网址");
    await path.fill("https://wrong.example/test");
    assert(await btn("添加路径").isDisabled());
    await path.fill("https://other.example/old");
    await path.press("Enter");
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
    );
    await btn("清理所选缓存").click();
    await page.getByText(/已受理清理请求/).waitFor();
    assert.deepEqual(posted, [
      {
        hostname: "other.example",
        zone_id: binding.zone_id,
        paths: ["/article", "/page", "/old"],
        revision: 2,
      },
    ]);
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await fixture.close();
}
