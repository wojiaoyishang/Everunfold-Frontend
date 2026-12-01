/** Production SSR and HTTP smoke with a synthetic replica and loopback listeners. */
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFile, writeFile } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import path from "node:path";
import { setTimeout } from "node:timers/promises";
import { promisify } from "node:util";

async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
}

function close(server) {
  return new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
}

async function withFrontend(workspace, fixture, entry, backend, verify) {
  const probe = createServer();
  const port = await listen(probe);
  await close(probe);
  const configFile = path.join(workspace, `${entry.node}.toml`);
  await writeFile(
    configFile,
    `BACKEND_BASE_URL = "${backend}"
FRONTEND_NODE_ID = "${entry.node}"
[backend]
allowed_peer_ips = ["127.0.0.1"]
fastapi_to_nextjs_token_env = "EVERUNFOLD_VERIFY_CDN_INBOUND_TOKEN"
connect_timeout_seconds = 1
request_timeout_seconds = 1
[settings]
directory = "${entry.directory}/settings"
source_epoch = "${fixture.epoch}"
[cache]
directory = "${entry.directory}/content"
`,
  );
  const child = spawn(
    process.execPath,
    [
      "--import",
      "tsx",
      "tools/server.mts",
      "--hostname",
      "127.0.0.1",
      "--port",
      `${port}`,
    ],
    {
      cwd: workspace,
      env: {
        ...process.env,
        NODE_ENV: "production",
        CONFIG_FILE: configFile,
        EVERUNFOLD_LISTEN_CIDRS: "",
        EVERUNFOLD_PROJECT_ROOT: workspace,
        FRONTEND_NODE_ID: entry.node,
        BACKEND_BASE_URL: backend,
        PLUGINS_DIRECTORY: path.join(workspace, "plugins"),
        EVERUNFOLD_VERIFY_CDN_INBOUND_TOKEN:
          randomBytes(32).toString("base64url"),
        NEXT_TELEMETRY_DISABLED: "1",
      },
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let logs = "";
  const capture = (chunk) => {
    logs = (logs + chunk.toString()).slice(-4000);
  };
  child.stdout.on("data", capture);
  child.stderr.on("data", capture);
  let launchError;
  child.on("error", (error) => {
    launchError = error;
  });
  const origin = `http://127.0.0.1:${port}`;
  try {
    for (let attempt = 0; attempt < 80; attempt++) {
      if (launchError || child.exitCode !== null || child.signalCode !== null)
        throw launchError ?? new Error(`Frontend exited: ${logs}`);
      let ready = false;
      try {
        const response = await fetch(`${origin}/health/ready`, {
          signal: AbortSignal.timeout(1000),
        });
        await response.body?.cancel();
        ready = response.ok;
      } catch (error) {
        // Retry only while the listener or the first response is not ready.
        if (!(error instanceof TypeError || error.name === "TimeoutError"))
          throw error;
      }
      if (ready) return await verify(origin);
      await setTimeout(250);
    }
    throw new Error(`Isolated frontend did not become ready: ${logs}`);
  } finally {
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill();
      await exited;
    }
  }
}

async function verifyHome(
  browser,
  origin,
  fixture,
  bytes,
  enabled,
  local = false,
) {
  const expected = enabled && !local ? fixture.cdn : fixture.origin;
  const page = await browser.newPage({
    viewport: { width: enabled ? 1280 : 390, height: 850 },
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const images = new Set(
    [
      fixture.external,
      fixture.cdn.cover,
      fixture.cdn.avatar,
      fixture.cdn.poster,
      fixture.origin.cover,
      fixture.origin.avatar,
    ].map((source) => new URL(source, origin).href),
  );
  try {
    if (local) {
      const recovery = await page.request.get(`${origin}/_cdn/local`, {
        maxRedirects: 0,
      });
      assert.equal(recovery.status(), 302);
      assert.equal(recovery.headers().location, "/admin");
    }
    await page.route("**/*", (route) => {
      const url = route.request().url();
      if (images.has(url))
        return route.fulfill({ contentType: "image/webp", body: bytes });
      return new URL(url).origin === origin ? route.continue() : route.abort();
    });
    const response = await page.goto(origin, { waitUntil: "load" });
    assert.equal(response.status(), 200);
    const imageFor = (href) =>
      page
        .locator(".post-card")
        .filter({ has: page.locator(`.post-card-open[href="${href}"]`) })
        .locator(".post-cover-image img");
    assert.equal(
      await imageFor(fixture.coverPath).getAttribute("src"),
      expected.cover,
      "Homepage library cover",
    );
    assert.equal(
      await page.locator("img.profile-avatar").getAttribute("src"),
      expected.avatar,
      "Homepage library-selected author avatar",
    );
    assert.equal(
      await imageFor(fixture.externalPath).getAttribute("src"),
      fixture.external,
      "Third-party cover must not be rewritten",
    );
    assert.equal(
      await page
        .locator(".blog-shell")
        .evaluate((node) => node.style.getPropertyValue("--site-background")),
      `url("${expected.poster}")`,
      "SSR Argon background",
    );
    assert.equal(
      await page.locator(".background-video").getAttribute("poster"),
      expected.poster,
      "SSR Argon video poster",
    );
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

export async function verifyCdnRuntime({ workspace, projectRoot }) {
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");
  const { stdout } = await promisify(execFile)(
    process.execPath,
    ["--import", "tsx", "tools/fixtures/cdn-snapshot.mts", workspace],
    { cwd: projectRoot, windowsHide: true },
  );
  const fixture = JSON.parse(stdout);
  const bytes = await readFile(
    path.join(workspace, "public", fixture.origin.poster.slice(1)),
  );
  const offlineBackend = createHttpServer((_request, response) => {
    response.writeHead(503, { "Content-Type": "application/json" });
    response.end(
      '{"success":false,"code":503,"msg":"unavailable","data":null}',
    );
  });
  const backendPort = await listen(offlineBackend);
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_EXECUTABLE,
    });
    for (const entry of fixture.nodes) {
      await withFrontend(
        workspace,
        fixture,
        entry,
        `http://127.0.0.1:${backendPort}`,
        async (origin) => {
          await verifyHome(browser, origin, fixture, bytes, entry.enabled);
          if (entry.enabled)
            await verifyHome(browser, origin, fixture, bytes, true, true);
          const theme = await fetch(origin + fixture.origin.poster, {
            redirect: "manual",
          });
          assert.equal(theme.status, entry.enabled ? 307 : 200);
          if (entry.enabled)
            assert.equal(theme.headers.get("location"), fixture.cdn.poster);
          else assert.match(theme.headers.get("content-type"), /^image\/webp/);
          await theme.body?.cancel();
          const old = await fetch(
            `${origin}/_cdn/origin${fixture.origin.poster}`,
            { redirect: "manual" },
          );
          assert.equal(old.status, 200);
          assert.match(old.headers.get("content-type"), /^image\/webp/);
          await old.body?.cancel();
        },
      );
    }
    console.log("Production CDN browser and HTTP fallback checks passed.");
  } finally {
    await browser?.close();
    await close(offlineBackend);
  }
}
