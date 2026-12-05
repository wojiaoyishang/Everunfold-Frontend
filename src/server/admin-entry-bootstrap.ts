/** Served before any node's application, build or plugin resources are loaded. */
export function adminEntryBootstrap(localNode: string, allowed: string[]) {
  const configuration = JSON.stringify([localNode, allowed]).replaceAll(
    "<",
    "\\u003c",
  );
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>连接管理节点</title><style>
:root{color-scheme:light dark;font:16px/1.6 system-ui,sans-serif}body{margin:0;min-height:100svh;display:grid;place-items:center}main{max-width:32rem;padding:2rem}h1{font-size:1.15rem;margin:0}p{margin:.5rem 0}a{color:LinkText}a+a{margin-inline-start:1rem}
</style></head><body><main><h1>连接管理节点</h1><p id="message" role="status">正在打开后台…</p><p id="actions" hidden><a id="retry" href="">重试</a><a id="reset" href="">重新选择入口</a></p><noscript>请启用 JavaScript 后重新打开后台。</noscript></main><script>
(async () => {
  const [local, allowed] = ${configuration};
  const url = new URL(location.href);
  const key = "everunfold.admin-entry-node";
  const cookieKey = "everunfold_admin_entry_node";
  const explicit = url.searchParams.get("__ew_node");
  let saved, previous;
  try { saved = sessionStorage.getItem(key); } catch {}
  try {
    previous = document.cookie.split(/;\\s*/).find(v => v.startsWith(cookieKey + "="))?.slice(cookieKey.length + 1);
  } catch {}
  const chosen = explicit || saved || previous || local;
  function failure(message) {
    document.getElementById("message").textContent = message;
    document.getElementById("actions").hidden = false;
    const reset = new URL(location.href);
    reset.searchParams.delete("__ew_bound");
    reset.searchParams.delete("__ew_node");
    const link = document.getElementById("reset");
    link.href = reset.href;
    link.onclick = () => {
      try { sessionStorage.removeItem(key); } catch {}
      try { document.cookie = cookieKey + "=; Path=/admin; Max-Age=0; SameSite=Lax"; } catch {}
    };
  }
  if (!allowed.includes(chosen)) return failure("已选的管理节点不在此站点的节点列表中。");
  let service;
  try { service = navigator.serviceWorker; } catch {}
  if (!window.isSecureContext || !service)
    return failure("此后台需要 HTTPS 和浏览器的服务工作线程支持。请在支持该功能的浏览器中打开站点。");
  const workerUrl = new URL("/admin-entry-worker.js", location.href).href;
  let timeout;
  let changed;
  try {
    await Promise.race([
      (async () => {
        await service.register(workerUrl, {scope: "/admin", updateViaCache: "none"});
        await new Promise(resolve => {
          changed = () => {
            if (service.controller?.scriptURL === workerUrl) resolve();
          };
          service.addEventListener("controllerchange", changed);
          changed();
        });
      })(),
      new Promise((_, reject) => { timeout = setTimeout(reject, 15000); }),
    ]);
    try { sessionStorage.setItem(key, chosen); } catch {}
    if (!allowed.includes(previous)) {
      try { document.cookie = cookieKey + "=" + chosen + "; Path=/admin; Max-Age=31536000; SameSite=Lax" + (location.protocol === "https:" ? "; Secure" : ""); } catch {}
    }
    const fields = url.search.slice(1).split("&").filter(field => {
      const key = new URLSearchParams(field).keys().next().value;
      return field && key !== "__ew_node" && key !== "__ew_bound";
    });
    fields.push("__ew_node=" + chosen);
    url.search = fields.join("&");
    history.replaceState(null, "", url.href);
    location.reload();
  } catch {
    failure("浏览器未能建立节点连接。请检查网络连接和站点的服务工作线程权限。");
  } finally {
    clearTimeout(timeout);
    if (changed) service.removeEventListener("controllerchange", changed);
  }
})();
</script></body></html>`;
}

/** A site can return to a single-node deployment without keeping a worker installed. */
export const retiredAdminEntryWorker = `self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => event.waitUntil(self.registration.unregister()));`;

export const retiredAdminEntryBootstrap = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>打开管理后台</title><p id="status">正在重新打开管理后台…</p><a id="continue" href="/admin">返回后台</a><script>
(async () => {
  const url = new URL(location.href);
  url.searchParams.delete("__ew_node");
  url.searchParams.delete("__ew_bound");
  document.getElementById("continue").href = url.href;
  try {
    const registration = await navigator.serviceWorker?.getRegistration(location.href);
    if (registration?.active?.scriptURL === new URL("/admin-entry-worker.js", url).href)
      await registration.unregister();
    try { sessionStorage.removeItem("everunfold.admin-entry-node"); } catch {}
    document.cookie = "everunfold_admin_entry_node=; Max-Age=0; Path=/admin; SameSite=Lax";
    location.replace(url.href);
  } catch {
    document.getElementById("status").textContent = "请重新打开管理后台。";
  }
})();
</script></html>`;
