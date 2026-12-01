/** Browser smoke for the CDN panel using the generated settings client. */
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { build } from "esbuild";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const bundle = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: `
      import {createRoot} from "react-dom/client";
      import {AdminRequestContext} from "./src/core/admin/account-context";
      import {CdnSettingsPage} from "./src/themes/argon/admin/settings/cdn-global";
      import {ToastProvider} from "./src/themes/argon/components/ui/toast/toast-provider";
      import "./src/app/globals.css";
      import "./src/themes/argon/shared.css";
      import "./src/themes/argon/admin/admin.css";
      createRoot(document.querySelector("#root")).render(
        <AdminRequestContext.Provider value={{baseUrl:location.origin,csrfToken:"fixture"}}>
          <ToastProvider>
            <div className="admin-root" data-surface="admin">
              <main className="admin-main"><CdnSettingsPage/></main>
            </div>
          </ToastProvider>
        </AdminRequestContext.Provider>);`,
  },
  bundle: true,
  platform: "browser",
  outfile: "panel.js",
  write: false,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  banner: { js: "var process = { env: {}, browser: true };" },
  external: ["/content-features/*"],
  loader: { ".woff2": "empty", ".woff": "empty", ".svg": "empty" },
  logLevel: "error",
});
const assets = new Map(
  bundle.outputFiles.map((file) => [
    file.path.split(/[\\/]/).pop(),
    file.contents,
  ]),
);
const server = createServer((request, response) => {
  const asset = assets.get(request.url.slice(1));
  if (asset)
    return response
      .setHeader(
        "Content-Type",
        request.url.endsWith(".js") ? "text/javascript" : "text/css",
      )
      .end(asset);
  if (request.url !== "/") return response.writeHead(404).end();
  response
    .setHeader("Content-Type", "text/html;charset=utf-8")
    .end(
      '<!doctype html><html lang="zh-CN"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/panel.css"><div id="root"></div><script src="/panel.js"></script>',
    );
}).listen(0, "127.0.0.1");
await once(server, "listening");
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE,
  });
  for (const width of [1280, 390]) {
    const page = await browser.newPage({
      viewport: { width, height: 850 },
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(10_000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const initial = {
      enabled: true,
      media: { images: "https://cdn.example.test/uploads" },
      frontend: {
        images: "https://static.example.test/images",
        theme: "https://static.example.test/themes",
      },
    };
    let data = { revision: 8, settings: initial };
    const writes = [];
    await page.route("**/*", (route) =>
      route.request().url().startsWith(`${origin}/`)
        ? route.continue()
        : route.abort(),
    );
    await page.route(`${origin}/v1/admin/settings/cdn`, async (route) => {
      const request = route.request();
      if (request.method() === "PATCH") {
        const body = request.postDataJSON();
        writes.push({ body, csrf: request.headers()["x-csrf-token"] });
        data = { revision: data.revision + 1, settings: body.settings };
      }
      await route.fulfill({
        json: { success: true, code: 200, msg: "ok", data },
      });
    });
    await page.goto(origin);
    const theme = page.getByRole("region", { name: "主题 CDN" });
    const prefix = theme.getByRole("textbox", { name: "主题资源 HTTPS 前缀" });
    await prefix.waitFor();
    assert.equal(await prefix.inputValue(), initial.frontend.theme);
    for (const reference of [
      "https://static.example.com/themes/argon/background/campfire.webp",
      "src/themes/argon/assets/",
      "public/themes/",
    ])
      assert.ok(await theme.getByText(reference, { exact: true }).isVisible());
    assert.equal(
      await page
        .getByRole("link", { name: "用原站资源打开后台" })
        .getAttribute("href"),
      "/_cdn/local",
    );
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );

    const save = page.getByRole("button", { name: "保存设置" });
    assert.ok(await save.isDisabled());
    const nextPrefix =
      width === 1280 ? "https://assets.example.test/themes" : "";
    await prefix.fill(nextPrefix);
    await save.click();
    await page.getByText("CDN 设置已保存", { exact: true }).waitFor();
    const settings = {
      ...initial,
      frontend: { ...initial.frontend, theme: nextPrefix },
    };
    assert.deepEqual(writes, [
      { body: { expected_revision: 8, settings }, csrf: "fixture" },
    ]);
    assert.ok(await save.isDisabled());
    assert.equal(await prefix.inputValue(), nextPrefix);

    await page
      .getByRole("textbox", { name: "JavaScript", exact: true })
      .fill("https://scripts.example.test");
    await save.click();
    const dialog = page.getByRole("alertdialog", {
      name: "启用 JavaScript CDN",
    });
    await dialog.waitFor();
    assert.equal(writes.length, 1);
    await dialog
      .getByRole("button", { name: "取消", exact: true })
      .press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.equal(writes.length, 1);
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log("CDN settings verified in Chromium at 1280px and 390px.");
} finally {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
}
