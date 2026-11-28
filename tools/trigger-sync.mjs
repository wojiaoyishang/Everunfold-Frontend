/** Ask the configured backend to enqueue a new sync for the active frontend. */
import { randomUUID } from "node:crypto";
import { appendFile, mkdir, readdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const syncIdHeader = "X-Everunfold-Sync-Id";
const loadRuntime = createRequire(import.meta.url);

// docker exec and one-shot containers have their own stdout. Retain the same
// attempt in the instance data mount so it can be inspected after the menu exits.
async function writeSyncLog(filename, fields) {
  const directory = path.dirname(filename);
  const line = JSON.stringify({
    time: new Date().toISOString(),
    component: "nodejs",
    ...fields,
  });
  try {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await appendFile(filename, line + "\n", { mode: 0o600 });
  } catch {
    console.warn("同步日志无法写入 " + JSON.stringify(filename) + " " + line);
    return false;
  }
  if (fields.event !== "sync_request_finished") return true;
  const cutoff = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
  try {
    for (const name of await readdir(directory)) {
      const date = /^trigger-sync-(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(name)?.[1];
      if (date && date < cutoff)
        await rm(path.join(directory, name), { force: true });
    }
  } catch {
    console.warn("旧同步日志清理失败，请检查日志目录权限。");
  }
  return true;
}

async function readEnvelope(response) {
  const reader = response.body?.getReader();
  if (!reader) return null;
  try {
    const chunks = [];
    let size = 0;
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.length;
      if (size > 8192) return null;
      chunks.push(part.value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return null;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

async function diagnoseNotFound(response, baseUrl, nodeId, context) {
  const body = await readEnvelope(response);
  if (body?.success === false && body.code === 40420) {
    context.backend_code = 40420;
    return "HTTP 404（40420）。后端报告节点不存在，请在后端 /_nodes 核对当前连接的节点 ID。";
  }

  // Some internal proxies forward /health and /v1 but hide /internal.
  // Both probes are read-only and stay on the chosen address without credentials.
  const probe = (path) =>
    fetch(baseUrl + path, {
      redirect: "manual",
      signal: AbortSignal.timeout(2000),
    });
  const [backend, inventory] = await Promise.all([
    probe("/health/live")
      .then(async (r) => {
        const value = await readEnvelope(r);
        return (
          r.status === 200 &&
          value?.success === true &&
          value.data?.status === "alive" &&
          value.data?.stage === "browser-auth"
        );
      })
      .catch(() => false),
    probe("/internal/extensions/" + encodeURIComponent(nodeId))
      .then(async (r) => {
        await r.body?.cancel();
        return (
          r.status === 405 && /\bPOST\b/i.test(r.headers.get("allow") ?? "")
        );
      })
      .catch(() => false),
  ]);
  context.health_probe_confirmed = backend;
  context.inventory_probe_allows_post = inventory;
  if (inventory)
    return "HTTP 404。此入口的插件上报路由支持 POST。请核对运行中的后端版本，以及内网代理是否转发上方的手动同步路径。";
  if (backend)
    return "HTTP 404。此入口的 /health/live 已确认是 Everunfold FastAPI，插件上报路由也未通过探测。请检查内网代理的 /internal/ 转发规则和后端版本。";
  return "HTTP 404。此入口未能确认 Everunfold FastAPI 或插件上报路由。请核对后端内部连接 URL 的主机、端口和代理上游。";
}

async function main() {
  const started = performance.now();
  const day = new Date().toISOString().slice(0, 10);
  let dataDirectory = process.env.EVERUNFOLD_DATA_DIR ?? "var/instance";
  const filename = () =>
    path.resolve(dataDirectory, "logs", `trigger-sync-${day}.jsonl`);
  const context = {
    sync_request_id: randomUUID(),
    direction: "frontend_to_backend",
    operation: "internal_node_sync",
    config_file: path.resolve(process.env.CONFIG_FILE ?? "config.yaml"),
  };
  let code = "sync_config_invalid";
  let detail = "请检查活动后端连接、节点令牌及运行依赖。";
  console.info("同步请求编号 " + context.sync_request_id);
  try {
    // Resolve from the runtime workspace for both mounted files and piped input.
    const { readConfigurationFiles } = loadRuntime(
      path.resolve("src/core/config/files.ts"),
    );
    const { configurationEnvironment } = loadRuntime(
      path.resolve("src/core/config/deployment.ts"),
    );
    const { settings, connections, file } = readConfigurationFiles(
      process.cwd(),
    );
    const { backend, frontendNodeId } = settings;
    const environment = configurationEnvironment(settings);
    dataDirectory = environment.EVERUNFOLD_DATA_DIR ?? dataDirectory;
    const target = `${backend.baseUrl}/internal/frontend-nodes/${encodeURIComponent(frontendNodeId)}/sync`;
    // Docker can run this checkout's helper with an older installed loader.
    const targetSource =
      settings.internalBackendUrlSource ??
      (backend.baseUrl !== settings.backendBaseUrl
        ? "backend.base_url"
        : "unknown");
    const source = {
      "backend.base_url": "后端内部连接 URL",
      BACKEND_BASE_URL: "内部 URL 留空，沿用后端发布 URL",
      unknown: "与后端发布 URL 相同",
    }[targetSource];
    Object.assign(context, {
      config_file: file.filename,
      profile: connections?.active ?? null,
      node_id: frontendNodeId,
      method: "POST",
      target,
      target_source: targetSource,
    });
    console.info(
      `配置文件 ${JSON.stringify(file.filename)} · ${connections?.active ?? "主配置"} · 节点 ${frontendNodeId}`,
    );
    console.info(`POST ${target}（${source}）`);
    const token = environment[backend.nextjsToFastapiTokenEnv ?? ""];
    if (!token || !/^[!-~]{32,}$/.test(token)) {
      code = "token_missing_or_invalid";
      detail = "请检查活动后端连接中的前端到后端节点令牌。";
      return;
    }

    await writeSyncLog(filename(), {
      ...context,
      level: "info",
      event: "sync_request_started",
      message: "正在请求同步",
    });
    code = "backend_network";
    detail = "无法连接后端内部入口，请检查网络和 TLS 配置。";
    const response = await fetch(target, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        [syncIdHeader]: context.sync_request_id,
      },
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
    });
    context.status = response.status;
    context.sync_id_echoed =
      response.headers.get(syncIdHeader) === context.sync_request_id;
    if (response.status === 404) {
      code = "backend_not_found";
      detail = await diagnoseNotFound(
        response,
        backend.baseUrl,
        frontendNodeId,
        context,
      );
      return;
    }
    if (response.status !== 200) {
      code = "backend_http";
      detail = [401, 403].includes(response.status)
        ? "后端拒绝请求，请核对节点启用状态、内部访问来源及节点令牌。"
        : response.status >= 300 && response.status < 400
          ? "内部入口返回重定向，请检查活动后端连接的内部地址。"
          : `后端返回 HTTP ${response.status}，请查看后端日志。`;
      await response.body?.cancel();
      return;
    }
    code = "sync_invalid_ack";
    detail = "后端未确认任务入队，请检查后端版本及日志。";
    const ack = await readEnvelope(response);
    if (
      ack?.success !== true ||
      ack.code !== 200 ||
      ack.data?.node_id !== frontendNodeId ||
      ack.data?.queued !== true
    )
      return;
    code = "sync_queued";
    detail = `节点 ${frontendNodeId} 的同步任务已入队，请查看后端 Worker 投递日志。`;
  } catch (error) {
    if (code === "backend_network") {
      // Older mounted releases may predate the allowlisted network error formatter.
      try {
        const { syncErrorDetails } = loadRuntime(
          path.resolve("src/server/sync-diagnostics.ts"),
        );
        Object.assign(context, syncErrorDetails(error));
      } catch {
        /* The transport result is still recorded. */
      }
    }
  } finally {
    const ok = code === "sync_queued";
    const message = ok ? detail : "触发同步失败。" + detail;
    const saved = await writeSyncLog(filename(), {
      ...context,
      level: ok ? "info" : "error",
      event: "sync_request_finished",
      code,
      duration_ms: Math.round(performance.now() - started),
      message,
    });
    if (saved) console.info("同步日志 " + JSON.stringify(filename()));
    if (context.status === 404)
      console.info(
        context.sync_id_echoed
          ? "响应已回传同步请求编号，可用此编号查询 FastAPI 访问日志。"
          : "响应未回传同步请求编号，可按请求时间和路径核对 FastAPI 与代理访问日志。",
      );
    if (ok) console.info(message);
    else {
      console.error(message);
      process.exitCode = 1;
    }
  }
}

await main();
