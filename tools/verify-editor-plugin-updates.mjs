import assert from "node:assert/strict";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const { browser, origin, close } = await openBrowserFixture(`
  import {createRoot} from "react-dom/client";
  import {AdminPluginRuntimeProvider} from "./src/core/plugins/runtime/provider";
  import {useAdminPluginRuntime} from "./src/core/plugins/runtime/context";
  import {AdminRequestContext, AdminAccountContext} from "./src/core/admin/account-context";

  history.replaceState({}, "", "/admin/content/article/sample/edit");
  function Editor() {
    const {catalog, components} = useAdminPluginRuntime();
    return <><textarea aria-label="正文" /><output>{catalog?.revision} / {components.size}</output></>;
  }
  createRoot(document.querySelector("#root")).render(
    <AdminRequestContext.Provider value={{baseUrl: location.origin, csrfToken: ""}}>
      <AdminAccountContext.Provider value={{id:"fixture", role:"editor"}}>
        <AdminPluginRuntimeProvider><Editor /></AdminPluginRuntimeProvider>
      </AdminAccountContext.Provider>
    </AdminRequestContext.Provider>
  );
`);

try {
  const page = await browser.newPage({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  let build = "v1";
  const assetRequests = [];
  await page.route("**/__plugins/admin/catalog", (route) =>
    route.fulfill({
      json: {
        protocol: "plugin-catalog-2",
        theme: "argon",
        revision: build,
        disabled: [],
        errors: [],
        development: false,
        plugins: [
          {
            protocol: "plugin-package-3",
            sdk: 2,
            id: "fixture.editor",
            directory: "fixture",
            surface: "admin",
            build,
            entries: { shared: `shared.${build}.mjs` },
            components: [],
            pages: [],
          },
        ],
      },
    }),
  );
  await page.route("**/__plugins/admin/assets/fixture/*", (route) => {
    assetRequests.push(new URL(route.request().url()));
    if (assetRequests.length === 1) return route.fulfill({ status: 404 });
    return route.fulfill({
      contentType: "text/javascript",
      body: 'export default {id:"fixture.editor",title:"Editor",surface:"admin",version:"1.0.0",setup(){}};',
    });
  });
  const poll = () =>
    page.evaluate(() =>
      window.dispatchEvent(new Event("everunfold:workspace-updated")),
    );
  const notice = page.getByText(
    "后台插件已更新，重新打开编辑器后应用。当前编辑内容已保留。",
    { exact: true },
  );
  await page.goto(origin);
  await page.locator("output").getByText("v1 / 0").waitFor();
  const editor = page.getByRole("textbox", { name: "正文" });
  await editor.fill("手机上还在编辑的草稿");

  await poll();
  await page.locator("output").getByText("v1 / 1").waitFor();
  assert.equal(await notice.count(), 0);
  assert.equal(assetRequests.length, 2);
  assert.equal(assetRequests[0].pathname, assetRequests[1].pathname);
  assert.equal(assetRequests[1].searchParams.get("ew_retry"), "1");

  build = "v2";
  await poll();
  await notice.waitFor();
  assert.equal(assetRequests.length, 2);

  build = "v1";
  await poll();
  await notice.waitFor({ state: "hidden" });
  assert.equal(assetRequests.length, 2);
  assert.equal(await editor.inputValue(), "手机上还在编辑的草稿");
  console.log(
    "Mobile editor retries failed imports, defers build changes and clears reverted updates.",
  );
} finally {
  await close();
}
