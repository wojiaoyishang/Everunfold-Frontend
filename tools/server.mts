import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import next from "next";
import { readConfigurationFiles } from "../src/core/config/files";
import { frontendHandler, limitRequestBody } from "../src/server/http";
import { adminEntry } from "../src/server/admin-entry";
import { adminEntryPeers } from "../src/core/config/admin-entry";
import { retiredAdminEntryWorker } from "../src/server/admin-entry-bootstrap";
import { workspaceRelay } from "../src/server/workspace-relay";
import { configuredSettingsRuntime } from "../src/server/settings/runtime";
import { frontendClusterClient } from "./frontend-cluster";
import { configurationEnvironment } from "../src/core/config/deployment";
import { frontendMetrics } from "./frontend-metrics";
import { frontendHTTPAccess } from "../src/server/http-access";
import { runtimeLog } from "../src/server/runtime-log";
import { nodePluginRuntime } from "../src/server/plugins/node-runtime";

const { values } = parseArgs({
  options: {
    dev: { type: "boolean", default: false },
    port: { type: "string", short: "p" },
    hostname: { type: "string", short: "H" },
  },
});
if (values.port !== undefined) process.env.FRONTEND_PORT = values.port;
if (values.hostname !== undefined) process.env.FRONTEND_HOST = values.hostname;
const root = process.env.EVERUNFOLD_PROJECT_ROOT ?? process.cwd();
const { settings: config, file } = readConfigurationFiles(root);
const environment = configurationEnvironment(config);
if (environment.EVERUNFOLD_LOG_FORMAT !== undefined)
  process.env.EVERUNFOLD_LOG_FORMAT = environment.EVERUNFOLD_LOG_FORMAT;
// The document cache reads this opt-in from the worker process at runtime.
if (environment.EVERUNFOLD_CLOUDFLARE_ARTICLE_TTL !== undefined)
  process.env.EVERUNFOLD_CLOUDFLARE_ARTICLE_TTL =
    environment.EVERUNFOLD_CLOUDFLARE_ARTICLE_TTL;
const { host, port } = config.listener;
const cluster = frontendClusterClient();
const pluginRoutes = await nodePluginRuntime(root, config, cluster?.write);
const internalListener = config.plugins.internalListener;
const pluginServer =
  internalListener &&
  createServer({
    maxHeaderSize: 8192,
    requestTimeout: internalListener.requestTimeoutSeconds * 1000,
    headersTimeout: 5000,
  });
if (pluginServer && internalListener) {
  pluginServer.on("request", async (request, response) => {
    access.observe(request, response, request.url ?? "/");
    if (!(await pluginRoutes?.internal(request, response))) {
      response.writeHead(404, { "Cache-Control": "no-store" }).end();
    }
  });
  pluginServer.on("error", () => {
    runtimeLog(
      "error",
      "listen_failed",
      "前端插件内部监听失败，请检查绑定地址和端口。",
    );
    process.exit(1);
  });
}
const access = frontendHTTPAccess({
  baseUrl: config.backend.baseUrl,
  nodeId: config.frontendNodeId,
  inboundToken: environment[config.backend.fastapiToNextjsTokenEnv ?? ""] ?? "",
  outboundToken:
    environment[config.backend.nextjsToFastapiTokenEnv ?? ""] ?? "",
});
const monitor = frontendMetrics(
  environment,
  config.backend.allowedPeerIps,
  cluster?.metrics,
);
runtimeLog("info", "startup", "前端加载运行配置", {
  config_file: file.filename,
});
const server = createServer({
  maxHeaderSize: 8192,
  requestTimeout: 240000,
  headersTimeout: 5000,
});
const entryPeers = adminEntryPeers(environment.ADMIN_ENTRY_NODES);
const adminWorker = entryPeers.size
  ? await readFile(path.join(root, "public/admin-entry-worker.js"))
  : retiredAdminEntryWorker;
if (environment.ADMIN_ENTRY_UPSTREAM) {
  runtimeLog(
    "warn",
    "admin_entry_config_changed",
    "后台已改用标签页节点选择，请将 ADMIN_ENTRY_UPSTREAM 迁移到 ADMIN_ENTRY_NODES。",
  );
}
const workspaces = workspaceRelay(
  config.backend.baseUrl,
  await readFile(path.join(root, "public/workspace-frame.js")),
);
// Next attaches its own upgrade listener lazily. Give it only non-workspace upgrades.
const nextSockets = createServer();
const app = next({
  dev: values.dev,
  dir: root,
  hostname: host,
  port,
  httpServer: nextSockets,
});
await app.prepare();
const nextRequest = app.getRequestHandler();
const runtime = configuredSettingsRuntime(
  root,
  cluster,
  async (req, res) => {
    if (!(await pluginRoutes.web(req, res))) await nextRequest(req, res);
  },
  pluginRoutes.paired,
);
const entry = adminEntry(
  config.frontendNodeId,
  entryPeers,
  undefined,
  runtime.readSiteBrand,
);
const handler = frontendHandler(
  nextRequest,
  runtime.handler,
  runtime.visit,
  values.dev ? undefined : runtime.cdn,
  pluginRoutes &&
    (async (request, response) => {
      if (!pluginServer && (await pluginRoutes.internal(request, response)))
        return true;
      return pluginRoutes.web(request, response);
    }),
);
server.on("request", async (request, response) => {
  limitRequestBody(request);
  const path = (request.url ?? "/").split("?", 1)[0];
  access.observe(request, response, path);
  if (
    path === "/admin-entry-worker.js" &&
    (request.method === "GET" || request.method === "HEAD")
  ) {
    response
      .writeHead(200, {
        "content-type": "text/javascript; charset=utf-8",
        "cache-control": "private, no-store",
        "service-worker-allowed": "/admin",
        "x-content-type-options": "nosniff",
      })
      .end(request.method === "HEAD" ? undefined : adminWorker);
    return;
  }
  if (workspaces.handle(request, response)) return;
  delete request.headers["x-everunfold-verified-workspace"];
  if (access.handleDiagnostics(request, response, path)) return;
  if (monitor?.handle(path, request, response)) return;
  monitor?.observe(path, response);
  const originalURL = request.url;
  if (entry.handle(request, response)) return;
  // Scoped aliases resolve against this node even when public assets normally redirect to a CDN.
  await handler(request, response, originalURL !== request.url);
});
server.on("upgrade", (request, socket, head) => {
  if (
    !workspaces.upgrade(request, socket, head) &&
    !nextSockets.emit("upgrade", request, socket, head)
  )
    socket.destroy();
});
server.on("error", () => {
  runtimeLog(
    "error",
    "listen_failed",
    "Everunfold Frontend: 无法监听，请检查绑定地址和端口是否已被占用。",
  );
  process.exit(1);
});
server.listen(port, host, () => {
  if (process.connected) process.send?.({ kind: "plugin-listening" }, () => {});
  runtime.start();
  access.start();
  runtimeLog(
    "info",
    "ready",
    `Everunfold Frontend ready: ${host}:${port} (web + internal sync, pid ${process.pid})`,
  );
});
if (pluginServer && internalListener)
  pluginServer.listen(internalListener.port, internalListener.host, () => {
    runtimeLog("info", "ready", "前端插件内部监听已启动", {
      host: internalListener.host,
      port: internalListener.port,
    });
  });
let closing = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    if (closing) return;
    closing = true;
    runtime.stop();
    pluginRoutes.stop();
    access.stop();
    const deadline = setTimeout(() => process.exit(1), 30000);
    deadline.unref();
    void Promise.all([
      new Promise<void>((resolve) => server.close(() => resolve())),
      pluginServer &&
        new Promise<void>((resolve) => pluginServer.close(() => resolve())),
      app.close(),
    ]).then(
      () => {
        clearTimeout(deadline);
        process.exit(0);
      },
      () => process.exit(1),
    );
    server.closeIdleConnections();
    pluginServer?.closeIdleConnections();
  });
}
