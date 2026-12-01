import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { openBrowserFixture } from "./fixtures/browser.mjs";

const { browser, origin, close } = await openBrowserFixture(`
  import {createRoot} from "react-dom/client";
  import {PluginRuntimeProvider} from "./src/core/plugins/runtime/provider";
  import {usePluginRuntime} from "./src/core/plugins/runtime/context";
  function Probe() {
    const {loading, components} = usePluginRuntime();
    return <output>{loading ? "loading" : Array.from(components.keys()).join(",") || "empty"}</output>;
  }
  createRoot(document.querySelector("#root")).render(<PluginRuntimeProvider initial={window.catalog}><Probe/></PluginRuntimeProvider>);
`);
const pkg = {
  id: "demo.sdk",
  directory: "demo",
  title: "Probe",
  protocol: "plugin-package-2",
  sdk: 2,
  entries: { shared: "shared.mjs", browser: "browser.mjs" },
  components: ["demo.sdk.control"],
  build: "a",
  fonts: [],
};
const root = path.resolve("plugins/cdn");
try {
  const manifest = JSON.parse(
    await readFile(path.join(root, "manifest.json"), "utf8"),
  );
  for (const mode of ["disabled", "declaration", "browser"]) {
    const page = await browser.newPage();
    const issued = [];
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const catalog = {
      protocol: "plugin-catalog-2",
      revision: mode,
      theme: "argon",
      errors: [],
      development: false,
      disabled: mode === "disabled" ? [pkg.id] : [],
      plugins: [
        mode === "declaration"
          ? { ...pkg, entries: { shared: "shared.mjs" }, components: [] }
          : pkg,
      ],
    };
    await page.addInitScript((value) => {
      window.catalog = value;
    }, catalog);
    await page.route("**/__plugins/assets/demo/*", async (route) => {
      const file = new URL(route.request().url()).pathname.split("/").pop();
      issued.push(file);
      const body =
        file === "shared.mjs"
          ? 'export default {id:"demo.sdk",version:"1.0.0",setup(){}};'
          : 'const client=globalThis[Symbol.for("everunfold.plugin-sdk.2")].client; export default Object.freeze({"demo.sdk.control":client.Button});';
      await route.fulfill({ contentType: "text/javascript", body });
    });
    await page.goto(origin);
    await page
      .getByText(mode === "disabled" ? "empty" : pkg.id, { exact: true })
      .waitFor();
    assert.deepEqual(
      issued,
      mode === "disabled"
        ? []
        : mode === "declaration"
          ? ["shared.mjs"]
          : ["shared.mjs", "browser.mjs"],
    );
    assert.equal(
      await page.evaluate(() =>
        Boolean(globalThis[Symbol.for("everunfold.plugin-sdk.2")]),
      ),
      mode === "browser",
    );
    if (mode === "browser") {
      const assets = [path.join(root, manifest.entries.browser)];
      if (process.env.LEGACY_CDN_BROWSER)
        assets.push(process.env.LEGACY_CDN_BROWSER);
      for (const [i, file] of assets.entries()) {
        const url = origin + "/package-" + i + ".mjs";
        await page.route(url, async (route) =>
          route.fulfill({
            contentType: "text/javascript",
            body: await readFile(file),
          }),
        );
        assert.ok(
          await page.evaluate(async (url) => {
            const { default: components } = await import(url);
            const { client } =
              globalThis[Symbol.for("everunfold.plugin-sdk.2")];
            return (
              !!client.CdnSettingsPage &&
              components["core.cdn.settings"] === client.CdnSettingsPage
            );
          }, url),
        );
      }
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  console.log(
    "SDK activation verified for disabled, declaration-only and browser packages" +
      (process.env.LEGACY_CDN_BROWSER
        ? ", including the supplied precompiled SDK 2 bundle."
        : "."),
  );
} finally {
  await close();
}
