// Real receiver for the backend's opt-in, disposable PostgreSQL integration test.
import { createServer } from "node:http";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { rename, writeFile } from "node:fs/promises";
import receiverPlugin from "../../src/plugins/media-mirror-receiver/plugin";
import { buildPlugin } from "../../tools/plugins/build.mjs";
import { readConfigurationFiles } from "../../src/core/config/files";
import { frontendHandler } from "../../src/server/http";
import { nodePluginRuntime } from "../../src/server/plugins/node-runtime";
import { activeNodePolicy } from "../../src/server/plugins/worker-state";
import { configuredSettingsRuntime } from "../../src/server/settings/runtime";
import { FileSettingsStore } from "../../src/server/settings/store";

const root = process.argv[2];
if (!root || process.env.CONFIG_FILE !== path.join(root, "config.yaml"))
  throw Error("An isolated instance directory is required");
const { settings: config } = readConfigurationFiles(root);
const pkg = await buildPlugin(process.cwd(), "media-mirror-receiver", {
  output: path.join(root, config.plugins.directory),
});
const epoch = config.settings.sourceEpoch!;
const store = new FileSettingsStore(
  path.resolve(root, config.settings.directory),
  config.frontendNodeId,
  epoch,
);
await store.apply({
  protocol: "settings-1",
  node_id: config.frontendNodeId,
  source_epoch: epoch,
  resource: "cache-policy",
  revision: 1,
  value: {
    dynamic_freshness_seconds: 30,
    request_timeout_seconds: 8,
    retry_delay_ms: 1500,
    batch_delay_ms: 24,
    plugins: { enabled: [pkg.id], services: [pkg.id] },
  },
});
const plugins = await nodePluginRuntime(root, config);
const receiver = configuredSettingsRuntime(
  root,
  undefined,
  undefined,
  plugins.paired,
);
const handler = frontendHandler(
  (request, response) => {
    const applied = activeNodePolicy(config.frontendNodeId, epoch);
    if (request.url !== "/__paired-media/worker" || !applied) {
      response.writeHead(404).end();
      return;
    }
    // Report the running fixture worker, not merely the durable settings receipt.
    const { enabled, services } = applied.policy;
    response.writeHead(200, { "Content-Type": "application/json" }).end(
      JSON.stringify({
        revision: applied.revision,
        count: 1,
        enabled,
        services,
        builds: enabled?.includes(pkg.id) ? { [pkg.id]: pkg.build } : {},
      }),
    );
  },
  receiver.handler,
  undefined,
  undefined,
  plugins.web,
);
const server = createServer(handler).listen(0, "127.0.0.1");
await once(server, "listening");
const ready = path.join(root, "receiver.json");
await writeFile(
  ready + ".tmp",
  JSON.stringify({
    port: (server.address() as AddressInfo).port,
    plugin: {
      id: pkg.id,
      title: pkg.title,
      build: pkg.build,
      server_entry: Boolean(pkg.entries.server),
      management: receiverPlugin.management,
    },
  }),
);
await rename(ready + ".tmp", ready);
process.stdin.resume().once("end", () => {
  plugins.stop();
  receiver.stop();
  server.close();
  server.closeAllConnections();
});
