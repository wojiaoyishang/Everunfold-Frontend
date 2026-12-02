// Real receiver and inventory publisher for the backend's disposable PostgreSQL test.
import { fork } from "node:child_process";
import { once } from "node:events";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readConfigurationFiles } from "../../src/core/config/files";
import { frontendHandler } from "../../src/server/http";
import { nodePluginRuntime } from "../../src/server/plugins/node-runtime";
import { configuredSettingsRuntime } from "../../src/server/settings/runtime";
import { buildPlugin } from "../../tools/plugins/build.mjs";
import { watchInventory } from "../../tools/plugins/inventory.mts";
import { pluginWorkerReports } from "../../tools/plugins/worker-reports";

const root = process.argv[2];
if (!root || process.env.CONFIG_FILE !== path.join(root, "config.yaml"))
  throw Error("An isolated instance directory is required");
const { settings: config } = readConfigurationFiles(root);

if (process.send) {
  const plugins = await nodePluginRuntime(root, config);
  const receiver = configuredSettingsRuntime(
    root,
    undefined,
    undefined,
    plugins.paired,
  );
  const server = createServer(
    frontendHandler(
      (_req, res) => res.writeHead(404).end(),
      receiver.handler,
      undefined,
      undefined,
      plugins.web,
    ),
  ).listen(0, "127.0.0.1");
  await once(server, "listening");
  process.send({ kind: "plugin-listening" });
  const ready = path.join(root, "receiver.json");
  await writeFile(
    ready + ".tmp",
    JSON.stringify({ port: (server.address() as AddressInfo).port }),
  );
  await rename(ready + ".tmp", ready);
  process.once("disconnect", () => {
    plugins.stop();
    receiver.stop();
    server.close();
    server.closeAllConnections();
  });
} else {
  const directory = path.resolve(root, config.plugins.directory);
  await buildPlugin(process.cwd(), "media-mirror-receiver", {
    output: directory,
  });
  const catalogs = path.join(root, "var/cache/build");
  await mkdir(catalogs, { recursive: true });
  await writeFile(path.join(catalogs, "theme-catalog.json"), "[]");

  // Forward the publisher's exact HTTP payload to the isolated Python database fixture.
  const capture = createServer(async (req, res) => {
    if (
      req.method !== "POST" ||
      req.url !== "/internal/extensions/" + config.frontendNodeId
    ) {
      res.writeHead(404).end();
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const target = path.join(root, "inventory.json");
    await writeFile(target + ".tmp", Buffer.concat(chunks));
    await rename(target + ".tmp", target);
    res
      .writeHead(200, {
        "Content-Type": "application/json",
        "X-Everunfold-Plugin-Route-Counts": "1",
      })
      .end(
        JSON.stringify({
          success: true,
          code: 200,
          data: {
            node_id: config.frontendNodeId,
            registered: true,
          },
        }),
      );
  }).listen(0, "127.0.0.1");
  await once(capture, "listening");
  process.env.BACKEND_BASE_URL =
    "http://127.0.0.1:" + (capture.address() as AddressInfo).port;
  const reports = pluginWorkerReports(1);
  const worker = fork(fileURLToPath(import.meta.url), [root], {
    stdio: ["ignore", "inherit", "inherit", "ipc"],
  });
  worker.on("message", (message) => reports.message(worker.pid!, message));
  const stop = watchInventory(root, directory, reports.snapshot);
  process.stdin.resume().once("end", () => {
    stop();
    if (worker.connected) worker.disconnect();
    capture.close();
    capture.closeAllConnections();
  });
}
