/** Post-build installation and browser execution in a disposable production deployment. */
import assert from "node:assert/strict";
import { launchChromium } from "./fixtures/chromium.mjs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { setTimeout } from "node:timers/promises";
import { mkdir, writeFile, readFile, rm } from "node:fs/promises";
import path from "node:path";
const execute = promisify(execFile);
// Managed workers restore their policy asynchronously and periodically rescan for new packages.
async function waitForActivation(base, id) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const response = await fetch(base + "/__plugins/catalog");
    assert.equal(response.status, 200);
    const catalog = await response.json();
    assert.deepEqual(catalog.errors, []);
    if (
      catalog.plugins.some((item) => item.id === id) &&
      !catalog.disabled.includes(id)
    )
      return catalog;
    await setTimeout(250);
  }
  throw new Error(`Node policy did not activate ${id}`);
}

export async function verifyRuntimePlugins({ base, workspace, projectRoot }) {
  const catalog = await waitForActivation(base, "verification.plugin");
  assert.ok(
    catalog.disabled.includes("core.gallery"),
    "unselected installed packages stay disabled",
  );
  assert.ok(catalog.plugins.every((plugin) => !("node" in plugin.entries)));
  const pkg = catalog.plugins[0];
  assert.equal(
    (await fetch(base + `/__plugins/assets/${pkg.directory}/manifest.json`))
      .status,
    404,
  );
  assert.equal(
    (
      await fetch(
        base +
          `/__plugins/assets/${pkg.directory}/shared.${"0".repeat(64)}.cjs`,
      )
    ).status,
    404,
  );
  if (!process.env.PLAYWRIGHT_MODULE) {
    console.log(
      "Runtime package HTTP checks passed; set PLAYWRIGHT_MODULE and CHROMIUM_EXECUTABLE for post-build browser installation checks.",
    );
    return;
  }
  const browser = await launchChromium({
    args: ["--no-sandbox"],
  });
  const author = path.join(workspace, "var/cache/late-plugin-author"),
    source = path.join(author, "src/plugins/late");
  async function compile(label) {
    await mkdir(source, { recursive: true });
    await writeFile(
      path.join(author, "tsconfig.json"),
      JSON.stringify({ extends: path.join(workspace, "tsconfig.json") }),
    );
    await writeFile(
      path.join(source, "plugin.ts"),
      'export default {id:"verification.late",title:"Late plugin",version:"1.0.0",setup({components}){components.register("verification.late-control");}};',
    );
    await writeFile(
      path.join(source, "mark.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"></svg>',
    );
    await writeFile(
      path.join(source, "components.tsx"),
      `import mark from "./mark.svg";import {useState} from "react";import {Button} from "@everunfold/plugin-sdk/client";function Control(){const [count,setCount]=useState(0);${label === "Broken" ? 'throw new Error("Expected isolated plugin render failure");' : ""}return <Button data-late-plugin="true" onClick={()=>setCount(count+1)}><img src={mark} alt=""/>${label} {count}</Button>;}export default {"verification.late-control":Control};export function activate({onDispose}){window.__lateActivations=(window.__lateActivations??0)+1;onDispose(()=>window.__lateDisposals=(window.__lateDisposals??0)+1);}`,
    );
    const script = `const {buildPlugin}=await import("./tools/plugins/build.mjs");await buildPlugin(${JSON.stringify(author)},"late",{output:${JSON.stringify(path.join(workspace, "plugins"))}});`;
    await execute(
      process.execPath,
      ["--import", "tsx", "--input-type=module", "-e", script],
      { cwd: projectRoot },
    );
  }
  try {
    const page = await browser.newPage();
    const errors = [];
    const disabledDirectories = new Set(
      catalog.plugins
        .filter((p) => catalog.disabled.includes(p.id))
        .map((p) => p.directory),
    );
    const disabledImports = [];
    page.on("request", (request) => {
      const asset = new URL(request.url()).pathname.match(
        /^\/__plugins\/assets\/([^/]+)\/[^/]+\.mjs$/,
      );
      if (asset && disabledDirectories.has(asset[1]))
        disabledImports.push(asset[0]);
    });
    page.on("pageerror", (error) => errors.push(error.message));
    await page.clock.install();
    // Exercise the public runtime's production poll without waiting a minute for each build.
    const poll = () => page.clock.fastForward(61_000);
    await page.goto(base + "/health/extension-verification");
    await page.locator('[data-extension-plugin="true"]').waitFor();
    await compile("Late");
    await waitForActivation(base, "verification.late");
    await poll();
    await page.getByRole("button", { name: "Late 0", exact: true }).waitFor();
    const image = page.locator("[data-late-plugin] img");
    await page.waitForFunction(() => {
      const image = document.querySelector("[data-late-plugin] img");
      return image?.complete && image.naturalWidth === 1;
    });
    assert.match(
      await image.getAttribute("src"),
      /^\/__plugins\/assets\/late\/asset\.[0-9a-f]{64}\.svg$/,
    );
    await page.getByRole("button", { name: "Late 0", exact: true }).click();
    await page.getByRole("button", { name: "Late 1", exact: true }).click();
    const installed = await (await fetch(base + "/__plugins/catalog")).json();
    const previous = installed.plugins.find(
      (p) => p.id === "verification.late",
    );
    // Exercise the editor-update guard without impersonating a logged-in editor.
    await page.evaluate(() => history.pushState({}, "", "/admin/pages/qa"));
    await compile("Updated late");
    await poll();
    await page
      .getByText("扩展已更新，重新打开编辑器后应用。当前编辑内容已保留。", {
        exact: true,
      })
      .waitFor();
    assert.equal(
      await page.getByRole("button", { name: "Late 2", exact: true }).count(),
      1,
    );
    await page.evaluate(() =>
      history.pushState({}, "", "/health/extension-verification"),
    );
    await poll();
    await page
      .getByRole("button", { name: "Updated late 0", exact: true })
      .waitFor();
    assert.equal(
      (await fetch(base + `/__plugins/assets/late/${previous.entries.browser}`))
        .status,
      200,
    );
    assert.ok(await page.evaluate(() => window.__lateDisposals >= 1));
    await compile("Broken");
    await poll();
    await page
      .getByText("verification.late-control", { exact: true })
      .waitFor();
    await compile("Recovered");
    await poll();
    await page
      .getByRole("button", { name: "Recovered 0", exact: true })
      .waitFor();
    const manifest = path.join(workspace, "plugins/late/manifest.json"),
      bytes = await readFile(manifest);
    await writeFile(manifest, "{partial-upload");
    const retained = await (await fetch(base + "/__plugins/catalog")).json();
    assert.ok(retained.plugins.some((p) => p.id === "verification.late"));
    assert.ok(retained.errors.length);
    assert.equal(
      await page
        .getByRole("button", { name: "Recovered 0", exact: true })
        .count(),
      1,
    );
    await writeFile(manifest, bytes);
    await rm(path.join(workspace, "plugins/late"), { recursive: true });
    await poll();
    await page
      .getByRole("button", { name: "Recovered 0", exact: true })
      .waitFor({ state: "detached" });
    assert.deepEqual(errors, []);
    assert.deepEqual(
      disabledImports,
      [],
      "disabled packages must not fetch executable modules",
    );
    console.log(
      "Production runtime plugins passed: no host plugin source, post-build install, shared React hooks, hot replacement, editor guard, retained assets, lifecycle disposal, render-error recovery and partial-upload rollback.",
    );
  } finally {
    await browser.close();
    await rm(author, { recursive: true, force: true });
  }
}
