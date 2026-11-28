/** Ask the configured backend to enqueue a new sync for the active frontend. */
import { createRequire } from "node:module";
import path from "node:path";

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

async function diagnoseNotFound(response, baseUrl, nodeId) {
  const body = await readEnvelope(response);
  if (body?.success === false && body.code === 40420)
    return "HTTP 404（40420）。后端报告节点不存在，请在后端 /_nodes 核对当前连接的节点 ID。";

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
  if (inventory)
    return "HTTP 404。此入口的插件上报路由支持 POST。请核对运行中的后端版本，以及内网代理是否转发上方的手动同步路径。";
  if (backend)
    return "HTTP 404。此入口的 /health/live 已确认是 Everunfold FastAPI，插件上报路由也未通过探测。请检查内网代理的 /internal/ 转发规则和后端版本。";
  return "HTTP 404。此入口未能确认 Everunfold FastAPI 或插件上报路由。请核对后端内部连接 URL 的主机、端口和代理上游。";
}

function failure(detail) {
  console.error("触发同步失败。" + detail);
  process.exitCode = 1;
}

async function main() {
  let detail = "请检查活动后端连接、节点令牌及运行依赖。";
  try {
    // Resolve from the runtime workspace for both mounted files and piped input.
    const loadConfiguration = createRequire(import.meta.url);
    const { readConfigurationFiles } = loadConfiguration(
      path.resolve("src/core/config/files.ts"),
    );
    const { configurationEnvironment } = loadConfiguration(
      path.resolve("src/core/config/deployment.ts"),
    );
    const { settings, connections, file } = readConfigurationFiles(
      process.cwd(),
    );
    const { backend, frontendNodeId } = settings;
    const target = `${backend.baseUrl}/internal/frontend-nodes/${encodeURIComponent(frontendNodeId)}/sync`;
    // Docker can run this checkout's helper with an older installed loader.
    const source =
      settings.internalBackendUrlSource === "BACKEND_BASE_URL"
        ? "内部 URL 留空，沿用后端发布 URL"
        : settings.internalBackendUrlSource === "backend.base_url" ||
            backend.baseUrl !== settings.backendBaseUrl
          ? "后端内部连接 URL"
          : "与后端发布 URL 相同";
    console.info(
      `配置文件 ${JSON.stringify(file.filename)} · ${connections?.active ?? "主配置"} · 节点 ${frontendNodeId}`,
    );
    console.info(`POST ${target}（${source}）`);
    const token =
      configurationEnvironment(settings)[backend.nextjsToFastapiTokenEnv ?? ""];
    if (!token || !/^[!-~]{32,}$/.test(token))
      return failure("请检查活动后端连接中的前端到后端节点令牌。");

    detail = "无法连接后端内部入口，请检查网络和 TLS 配置。";
    const response = await fetch(target, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 404)
      return failure(
        await diagnoseNotFound(response, backend.baseUrl, frontendNodeId),
      );
    if (response.status !== 200) {
      await response.body?.cancel();
      return failure(
        [401, 403].includes(response.status)
          ? "后端拒绝请求，请核对节点启用状态、内部访问来源及节点令牌。"
          : response.status >= 300 && response.status < 400
            ? "内部入口返回重定向，请检查活动后端连接的内部地址。"
            : `后端返回 HTTP ${response.status}，请查看后端日志。`,
      );
    }
    detail = "后端未确认任务入队，请检查后端版本及日志。";
    const ack = await readEnvelope(response);
    if (
      ack?.success !== true ||
      ack.code !== 200 ||
      ack.data?.node_id !== frontendNodeId ||
      ack.data?.queued !== true
    )
      return failure(detail);
    console.info(
      `节点 ${frontendNodeId} 的同步任务已入队，请查看后端 Worker 投递日志。`,
    );
  } catch {
    failure(detail);
  }
}

await main();
