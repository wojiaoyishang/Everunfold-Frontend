import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tsImport } from "tsx/esm/api";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const directory = "git-blog-sync";
const pluginId = "core.git-blog-sync";
const { buildPlugin, projectRoot } = await tsImport(
  "./plugins/build.mjs",
  import.meta.url,
);
const { publicPackage } = await tsImport(
  "../src/server/plugins/packages.ts",
  import.meta.url,
);
const { createPluginRegistry } = await tsImport(
  "../src/core/plugins/create-registry.ts",
  import.meta.url,
);

async function verifyPackage(output) {
  const manifest = await buildPlugin(projectRoot, directory, { output });
  const bundle = join(output, directory);
  const declaration = createRequire(import.meta.url)(
    join(bundle, manifest.entries.node),
  ).default;
  const plugin = publicPackage(manifest, createPluginRegistry([declaration]));
  const catalog = {
    protocol: "plugin-catalog-2",
    revision: manifest.build,
    plugins: [plugin],
    theme: "argon",
    development: false,
    disabled: [],
    errors: [],
  };
  const { browser, origin, close } = await openBrowserFixture(`
    import {createRoot} from "react-dom/client";
    import {AppRouterContext} from "next/dist/shared/lib/app-router-context.shared-runtime";
    import {AdminRequestContext,AdminAccountContext} from "./src/core/admin/account-context";
    import {AdminPluginRuntimeProvider} from "./src/core/plugins/runtime/provider";
    import {AdminPluginPage} from "./src/themes/argon/admin/layout/plugin-page";
    import {ToastProvider} from "./src/themes/argon/components/ui/toast/toast-provider";
    import "./src/app/globals.css"; import "./src/themes/argon/shared.css"; import "./src/themes/argon/admin/admin.css";
    createRoot(document.querySelector("#root")).render(<AppRouterContext.Provider value={{}}>
      <AdminAccountContext value={{permissions:{"settings:write":"all"}}}><AdminRequestContext value={{baseUrl:location.origin,csrfToken:"fixture"}}>
      <ToastProvider><main className="admin-root admin-main" data-surface="admin" data-admin-mode="system"><div className="admin-page">
        <AdminPluginRuntimeProvider><AdminPluginPage pluginId="${pluginId}" pageId="rules"/></AdminPluginRuntimeProvider>
      </div></main></ToastProvider></AdminRequestContext></AdminAccountContext>
    </AppRouterContext.Provider>);
  `);
  try {
    for (const width of [1280, 390]) {
      for (const mode of ["light", "dark"]) {
        const page = await browser.newPage({
          viewport: { width, height: 960 },
          colorScheme: mode,
          reducedMotion: "reduce",
        });
        const errors = [];
        page.on("pageerror", (error) => errors.push(error.message));
        await page.route("**/__plugins/admin/catalog", (route) =>
          route.fulfill({ json: catalog }),
        );
        await page.route(
          "**/__plugins/admin/assets/git-blog-sync/*",
          async (route) => {
            const file = new URL(route.request().url()).pathname
              .split("/")
              .pop();
            assert.ok(Object.hasOwn(plugin.assets, file));
            await route.fulfill({
              body: await readFile(join(bundle, file)),
              contentType: file.endsWith(".css")
                ? "text/css"
                : "text/javascript",
            });
          },
        );
        const requests = [];
        let rule;
        let holdSave = false;
        let failRead = false;
        const timedOut = Promise.withResolvers();
        await page.route(
          "**/v1/plugins/core.git-blog-sync/configuration**",
          async (route) => {
            const request = route.request();
            const path = new URL(request.url()).pathname;
            let data;
            if (failRead && request.method() === "GET")
              return route.abort("failed");
            if (request.method() === "PUT") {
              if (holdSave) {
                await timedOut.promise;
                await route.abort().catch(() => {});
                return;
              }
              const input = request.postDataJSON();
              requests.push(input);
              assert.equal(request.headers()["x-csrf-token"], "fixture");
              const { webhook_secret, access_token, ...other } = input;
              rule = {
                ...other,
                id: path.split("/").pop(),
                revision: input.revision + 1,
                secret_configured:
                  !!webhook_secret || !!rule?.secret_configured,
                token_configured: !!access_token || !!rule?.token_configured,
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
        try {
          await page.goto(origin);
          await page.getByRole("button", { name: "新增规则" }).click();
          const sheet = page.locator(`link[data-plugin-css="${pluginId}"]`);
          assert.equal(
            await sheet.getAttribute("href"),
            `/__plugins/admin/assets/${directory}/${manifest.entries.css}`,
          );
          assert.ok(
            await sheet.evaluate((link) => link.sheet?.cssRules.length > 0),
          );
          const repo = page.getByRole("textbox", { name: "仓库", exact: true });
          const patterns = page.getByRole("textbox", { name: "文件匹配规则" });
          const branch = page.getByRole("textbox", {
            name: "分支",
            exact: true,
          });
          const provider = page.getByRole("combobox", { name: "托管平台" });
          const toggle = page.getByRole("switch", { name: "启用同步" });
          const secret = page.getByLabel("Webhook 密钥", { exact: true });
          const save = page.getByRole("button", { name: "保存更改" });
          await verifyControlTheme(
            page,
            [repo, branch, patterns, secret],
            width,
            mode,
          );
          await provider.focus();
          await page.keyboard.press("Enter");
          await page
            .getByRole("option", { name: "GitHub", exact: true })
            .click();
          await repo.fill("example/articles");
          await patterns.fill("docs/**/*.md\n!docs/private/**");
          await toggle.focus();
          await page.keyboard.press("Space");
          assert.equal(await toggle.getAttribute("aria-checked"), "true");
          assert.equal(await save.isDisabled(), true);
          await secret.fill("fixture-only");
          assert.equal(await save.isEnabled(), true);
          const navigation = await page
            .getByRole("button", { name: "返回列表" })
            .evaluate((button) => {
              const nav = button.parentElement;
              const css = getComputedStyle(nav);
              return {
                display: css.display,
                rowGap: css.rowGap,
                titleSize: getComputedStyle(nav.querySelector("h2")).fontSize,
              };
            });
          assert.deepEqual(
            navigation,
            { display: "flex", rowGap: "10px", titleSize: "16px" },
            "package navigation styles applied",
          );
          assert.ok(
            await save.evaluate(
              (button) => !!button.closest(".admin-settings-savebar"),
            ),
          );
          await save.click();
          const edit = page.getByRole("button", {
            name: "example/articles",
            exact: true,
          });
          await edit.waitFor();
          if (width === 390 && mode === "dark") {
            failRead = true;
            await page
              .getByRole("button", { name: "刷新", exact: true })
              .click();
            await page
              .getByRole("alert")
              .filter({ hasText: /连接中断.*重试/ })
              .waitFor();
            failRead = false;
            await page
              .getByRole("button", { name: "刷新", exact: true })
              .click();
            await page.getByRole("alert").waitFor({ state: "hidden" });
          }
          const search = page.getByRole("searchbox");
          await search.fill("not-a-matching-repository");
          assert.equal(await edit.count(), 0);
          await search.fill("github");
          await edit.waitFor();
          await search.fill("");
          await page.screenshot({
            path: join(
              tmpdir(),
              `everunfold-git-rule-list-${width}-${mode}.png`,
            ),
            fullPage: true,
          });
          await edit.click();
          assert.deepEqual(requests[0].paths, [
            "docs/**/*.md",
            "!docs/private/**",
          ]);
          assert.equal(requests[0].provider, "github");
          assert.equal(requests[0].revision, 0);
          assert.equal(await secret.inputValue(), "");
          // Capture the complete form with the sticky save bar below the last field.
          const contentHeight = await page.evaluate(
            () => document.documentElement.scrollHeight,
          );
          await page.setViewportSize({ width, height: contentHeight });
          await page.screenshot({
            path: join(
              tmpdir(),
              `everunfold-git-rule-editor-${width}-${mode}.png`,
            ),
            fullPage: true,
          });
          await page.setViewportSize({ width, height: 960 });
          await branch.fill("docs");
          if (width === 1280 && mode === "light") {
            holdSave = true;
            await save.click();
            await page
              .getByRole("alert")
              .filter({ hasText: /超时.*重新读取.*确认/ })
              .waitFor({ timeout: 22_000 });
            assert.equal(await branch.inputValue(), "docs");
            assert.equal(requests.length, 1);
            holdSave = false;
            timedOut.resolve();
          }
          await save.click();
          await edit.click();
          assert.equal(requests[1].revision, 1);
          assert.equal("webhook_secret" in requests[1], false);
          await page
            .getByRole("button", { name: "同步结果", exact: true })
            .click();
          await page.getByText("暂无已同步的文章。").waitFor();
          assert.ok(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
          );
          assert.deepEqual(errors, []);
          console.log(
            `Packaged Git rule UI, inputs, focus, credential retention and draft results passed (${width}px, ${mode}).`,
          );
        } finally {
          timedOut.resolve();
          await page.close();
        }
      }
    }
  } finally {
    await close();
  }
}

async function verifyControlTheme(page, fields, width, mode) {
  for (const field of fields) {
    const style = await field.evaluate((element) => {
      const css = getComputedStyle(element);
      const panel = element.closest(".admin-settings-section");
      return {
        canvas: panel && getComputedStyle(panel).backgroundColor,
        background: css.backgroundColor,
        radius: parseFloat(css.borderTopLeftRadius),
        inset: parseFloat(css.paddingInlineStart),
        height: element.getBoundingClientRect().height,
        width: element.getBoundingClientRect().width,
        font: css.fontFamily,
        themeFont: getComputedStyle(element.closest(".admin-root")).fontFamily,
        colorScheme: css.colorScheme,
        labelGap: getComputedStyle(element.closest(".admin-settings-field"))
          .rowGap,
      };
    });
    assert.equal(
      style.canvas,
      style.background,
      `native settings field color at ${width}px in ${mode}`,
    );
    assert.equal(style.font, style.themeFont);
    assert.equal(style.colorScheme, mode);
    assert.ok(
      parseFloat(style.labelGap) >= 6,
      "label and control use theme spacing",
    );
    assert.ok(style.radius >= 4 && style.inset >= 8);
    assert.ok(style.height >= (width > 860 ? 36 : 44) && style.width > 100);
  }
  const repo = fields[0];
  await repo.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  assert.ok(await repo.evaluate((field) => field.matches(":focus-visible")));
  await page.waitForFunction(
    () => getComputedStyle(document.activeElement).boxShadow !== "none",
  );
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
}

const output = await mkdtemp(join(tmpdir(), "everunfold-git-rules-package-"));
try {
  await verifyPackage(output);
} finally {
  await rm(output, { recursive: true, force: true });
}
