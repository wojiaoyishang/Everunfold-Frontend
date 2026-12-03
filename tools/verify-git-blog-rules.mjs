import assert from "node:assert/strict";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const { browser, origin, close } = await openBrowserFixture(`
 import {createRoot} from "react-dom/client";
 import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
 import {AdminRequestContext} from "./src/core/admin/account-context";
 import {SyncRules} from "./src/plugins/git-blog-sync/rules";
 import {ToastProvider} from "./src/themes/argon/components/ui/toast/toast-provider";
 import "./src/app/globals.css"; import "./src/themes/argon/shared.css"; import "./src/themes/argon/admin/admin.css";
 createRoot(document.querySelector("#root")).render(<AppRouterContext.Provider value={{}}>
 <AdminRequestContext value={{baseUrl:location.origin,csrfToken:"fixture"}}><ToastProvider>
 <main className="admin-root admin-main" data-surface="admin"><SyncRules/></main>
 </ToastProvider></AdminRequestContext></AppRouterContext.Provider>);
`);
try {
  for (const width of [1280, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    let rule = null;
    const requests = [];
    await page.route(
      "**/v1/plugins/core.git-blog-sync/configuration**",
      async (route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        let data;
        if (request.method() === "PUT") {
          const input = request.postDataJSON();
          requests.push(input);
          assert.equal(request.headers()["x-csrf-token"], "fixture");
          const { webhook_secret, access_token, ...other } = input;
          rule = {
            ...other,
            id: path.split("/").pop(),
            revision: input.revision + 1,
            secret_configured: !!webhook_secret || !!rule?.secret_configured,
            token_configured: !!access_token,
            status: "idle",
            last_error: null,
            last_synced_commit: null,
          };
          data = rule;
        } else if (path.endsWith("/files")) data = { files: [] };
        else data = { rules: rule ? [rule] : [] };
        await route.fulfill({ json: { success: true, data } });
      },
    );
    await page.goto(origin);
    await page.getByRole("button", { name: "新增规则" }).click();
    await page
      .getByRole("textbox", { name: "仓库", exact: true })
      .fill("example/articles");
    await page
      .getByRole("textbox", { name: "文件匹配规则" })
      .fill("docs/**/*.md\n!docs/private/**");
    await page.getByRole("switch", { name: "启用同步" }).click();
    const save = page.getByRole("button", { name: "保存更改" });
    assert.equal(await save.isDisabled(), true);
    await page.getByLabel("Webhook 密钥", { exact: true }).fill("fixture-only");
    await save.click();
    await page.getByRole("button", { name: "example/articles" }).click();
    assert.deepEqual(requests[0].paths, ["docs/**/*.md", "!docs/private/**"]);
    assert.equal(requests[0].revision, 0);
    assert.equal(
      await page.getByLabel("Webhook 密钥", { exact: true }).inputValue(),
      "",
    );
    await page.getByRole("textbox", { name: "分支", exact: true }).fill("docs");
    await save.click();
    await page.getByRole("button", { name: "example/articles" }).click();
    assert.equal(requests[1].revision, 1);
    assert.equal("webhook_secret" in requests[1], false);
    await page.getByRole("button", { name: "同步结果", exact: true }).click();
    await page.getByText("暂无已同步的文章。").waitFor();
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      "Git blog rule create, edit, credentials and results passed at",
      width,
    );
  }
} finally {
  await close();
}
