import { readFileSync } from "node:fs";
import { resourceUrl } from "../core/content/urls";
import { escapeMarkup } from "../core/rendering/features/model";
import { defaultSiteName, type SiteBrand } from "../core/site/brand";

const gateStyles = readFileSync(
  new URL("../themes/argon/admin/styles/access.css", import.meta.url),
  "utf8",
);

function workspaceDocument(
  brand: SiteBrand | null | undefined,
  retired: boolean,
  script: string,
) {
  const name = escapeMarkup(brand?.name.trim() || defaultSiteName);
  const icon = resourceUrl(brand?.icon_url);
  const title = retired ? "打开管理后台" : "连接管理节点";
  const message = retired ? "正在重新打开工作空间" : "正在确认管理节点";
  const hint = retired
    ? "站点已切换为单节点，稍后将自动返回当前页面。"
    : "连接后将自动打开工作空间。";
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${title} · ${name}</title><style>body{margin:0}${gateStyles}</style>
<noscript><style>.admin-access-status[role="status"],#hint{display:none}</style></noscript></head><body>
<main class="admin-root admin-access" data-surface="admin" data-admin-mode="system">
<section class="admin-access-card" aria-labelledby="access-title">
<div class="admin-status-brand"><span class="admin-brand-mark" aria-hidden="true">
<svg id="brand-fallback" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M4 3h7l1 2 1-2h7v16h-7l-1 2-1-2H4V3ZM12 5v16"/></svg>
${icon ? `<img id="brand-image" class="admin-brand-image" src="${escapeMarkup(icon)}" alt="" width="24" height="24" referrerpolicy="no-referrer" decoding="async" hidden>` : ""}</span>
<span class="admin-eyebrow" dir="auto">${name}</span></div>
<h1 id="access-title">工作空间</h1>
<div class="admin-access-status" role="status" aria-atomic="true">
<span id="spinner" class="admin-status-indicator" aria-hidden="true"><svg class="admin-access-spinner" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" aria-hidden="true" focusable="false"><circle class="ui-loading-ring-line" cx="9" cy="9" r="7.5" pathLength="100"/></svg></span>
<p id="message">${message}</p></div>
<p id="hint" class="admin-access-hint">${hint}</p>
<noscript><p>请启用 JavaScript 后重新打开后台。</p></noscript>
<div class="admin-access-actions">
${retired ? '<a class="admin-button admin-button-primary" id="continue" href="/admin" hidden>重新打开后台</a>' : '<a class="admin-button admin-button-primary" id="retry" href="" hidden>重试</a><a class="admin-button" id="reset" href="/admin" hidden>重新选择入口</a>'}
<a class="admin-button" href="/">返回站点</a></div>
</section></main><script>
const image = document.getElementById("brand-image");
if (image) {
  function showImage() {
    image.hidden = false;
    document.getElementById("brand-fallback").setAttribute("hidden", "");
  }
  image.addEventListener("load", showImage, {once:true});
  if (image.complete && image.naturalWidth > 0) showImage();
}
function showFailure(reason, hint) {
  document.getElementById("spinner").setAttribute("hidden", "");
  document.getElementById("message").parentElement.setAttribute("role","alert");
  document.getElementById("message").textContent = reason;
  document.getElementById("hint").textContent = hint;
}
${script}
</script></body></html>`;
}

/** Served before any node's application, build or plugin resources are loaded. */
export function adminEntryBootstrap(
  localNode: string,
  allowed: string[],
  brand?: SiteBrand | null,
) {
  const configuration = JSON.stringify([localNode, allowed]).replaceAll(
    "<",
    "\\u003c",
  );
  return workspaceDocument(
    brand,
    false,
    `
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
  function failure(reason, hint) {
    showFailure(reason, hint);
    const retry = document.getElementById("retry");
    retry.hidden = false;
    retry.onclick = event => { event.preventDefault(); location.reload(); };
    const reset = new URL(location.href);
    reset.searchParams.delete("__ew_bound");
    reset.searchParams.delete("__ew_node");
    const link = document.getElementById("reset");
    link.hidden = false;
    link.href = reset.href;
    link.onclick = event => {
      event.preventDefault();
      try { sessionStorage.removeItem(key); } catch {}
      try { document.cookie = cookieKey + "=; Path=/admin; Max-Age=0; SameSite=Lax"; } catch {}
      history.replaceState(null, "", reset.href);
      location.reload();
    };
  }
  if (!allowed.includes(chosen))
    return failure("已选的管理节点不在此站点的节点列表中。", "请重新选择入口，再打开工作空间。");
  document.getElementById("message").textContent = "正在连接管理节点 " + chosen;
  let service;
  try { service = navigator.serviceWorker; } catch {}
  if (!window.isSecureContext || !service)
    return failure("浏览器无法建立节点连接。", "请通过 HTTPS 在支持服务工作线程的浏览器中打开本站。");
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
    failure("未能连接管理节点 " + chosen + "。", "请检查网络连接和浏览器的服务工作线程权限，然后重试。");
  } finally {
    clearTimeout(timeout);
    if (changed) service.removeEventListener("controllerchange", changed);
  }
})();`,
  );
}

/** A site can return to a single-node deployment without keeping a worker installed. */
export const retiredAdminEntryWorker = `self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => event.waitUntil(self.registration.unregister()));`;

export function retiredAdminEntryBootstrap(brand?: SiteBrand | null) {
  return workspaceDocument(
    brand,
    true,
    `
(async () => {
  const url = new URL(location.href);
  url.searchParams.delete("__ew_node");
  url.searchParams.delete("__ew_bound");
  const link = document.getElementById("continue");
  link.href = url.href;
  try {
    const registration = await navigator.serviceWorker?.getRegistration(location.href);
    if (registration?.active?.scriptURL === new URL("/admin-entry-worker.js", url).href)
      await registration.unregister();
    try { sessionStorage.removeItem("everunfold.admin-entry-node"); } catch {}
    document.cookie = "everunfold_admin_entry_node=; Max-Age=0; Path=/admin; SameSite=Lax";
    location.replace(url.href);
  } catch {
    showFailure("未能自动打开工作空间。","请重新打开后台，继续访问当前页面。");
    link.hidden = false;
  }
})();`,
  );
}
