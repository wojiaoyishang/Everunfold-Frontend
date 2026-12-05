/* Each controlled admin document chooses its own trusted frontend by ID. */
const nodeParam = "__ew_node";
const boundParam = "__ew_bound";
const nodeId = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const documents = new Map();

self.addEventListener("install", (event) =>
  event.waitUntil(self.skipWaiting()),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim()),
);

function adminPage(url) {
  return (
    /^\/admin(?:\/|$)/.test(url.pathname) &&
    !/^\/admin\/_nodes(?:\/|$)/.test(url.pathname) &&
    !/^\/admin\/settings\/real-ip\/diagnostics\/?$/.test(url.pathname) &&
    !url.searchParams.has("__ew_frame")
  );
}

function routedFile(path) {
  return (
    /^\/__plugins\/(?:node-identity\/?$|catalog\/?$|assets\/|admin\/(?:catalog\/?$|assets\/|public\/(?:catalog\/?$|assets\/)|(?:files|plugin-assets)\/))/.test(
      path,
    ) ||
    /^\/(?:plugin-assets|themes|content-features|reference|_next\/static)\//.test(
      path,
    ) ||
    path === "/_next/image"
  );
}

function documentNode(id, url) {
  const node = url.searchParams.get(nodeParam);
  if (!id || !node || !nodeId.test(node)) return null;
  // Keep early parser preloads bound until the browser exposes the new WindowClient.
  // On worker restart the selected node is still in that document's URL.
  if (documents.size >= 256) documents.delete(documents.keys().next().value);
  documents.set(id, node);
  return node;
}

async function fetchOnNode(request, url, node) {
  const navigation = request.mode === "navigate";
  const writable = request.method !== "GET" && request.method !== "HEAD";
  // Preserve the bytes of any application query (for example a signed preview).
  const fields = url.search
    .slice(1)
    .split("&")
    .filter((field) => {
      const key = new URLSearchParams(field).keys().next().value;
      return field && key !== nodeParam && key !== boundParam;
    });
  fields.push(nodeParam + "=" + node);
  if (adminPage(url)) fields.push(boundParam + "=1");
  url.search = fields.join("&");
  if (!navigation && !writable) return fetch(new Request(url, request));
  // Navigate mode is browser-only. Passing a Request as init for a POST
  // instead sends a streaming upload, which Chromium rejects over HTTP/1.1.
  // Only frontend handlers such as Next Server Actions pass through here.
  return fetch(url, {
    method: request.method,
    headers: request.headers,
    credentials: request.credentials,
    cache: navigation ? "no-store" : request.cache,
    mode: navigation ? "same-origin" : request.mode,
    redirect: navigation ? "manual" : request.redirect,
    referrer: request.referrer,
    referrerPolicy: request.referrerPolicy,
    integrity: request.integrity,
    signal: request.signal,
    body: writable ? await request.blob() : undefined,
  });
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.searchParams.has("__ew_frame"))
    return;
  const page = adminPage(url);
  if (request.mode === "navigate") {
    if (!page) return;
    const node = url.searchParams.get(nodeParam);
    // Unmarked navigations need the bootstrap to read per-tab sessionStorage.
    if (!node || !nodeId.test(node)) return;
    documentNode(event.resultingClientId, url);
    event.respondWith(fetchOnNode(request, url, node));
    return;
  }
  if (!page && !routedFile(url.pathname)) return;
  if (!event.clientId) return;
  event.respondWith(
    (async () => {
      const windowClient = await self.clients.get(event.clientId);
      const documentURL = windowClient && new URL(windowClient.url);
      if (documentURL && !adminPage(documentURL)) return fetch(request);
      const node =
        documents.get(event.clientId) ??
        (documentURL && documentNode(event.clientId, documentURL));
      if (!node) {
        return new Response("无法确定当前后台的管理节点，请重新打开页面。", {
          status: 409,
          headers: { "Cache-Control": "private, no-store" },
        });
      }
      return fetchOnNode(request, url, node);
    })(),
  );
});
