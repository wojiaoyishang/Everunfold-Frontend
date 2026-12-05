/* The entry host serves this bootstrap before any target code. The document has an
   opaque origin, including when opened outside the iframe. No primary cookie is used. */
(() => {
  "use strict";
  const here = new URL(location.href);
  const channel = here.searchParams.get("__ew_frame");
  if (!channel || !/^[\w-]{36}$/.test(channel)) return;
  here.searchParams.delete("__ew_frame");
  const owner = window.parent !== window ? window.parent : window.opener;
  if (!owner) return;
  const entry = location.origin;
  const port = new MessageChannel();
  let lease,
    seq = 0;
  const pending = new Map(),
    watchers = new Map();
  const request = window.fetch.bind(window);
  const root = "/__workspace/";
  const staticPath =
    /^\/(?:(?:_next\/static|themes|content-features|__plugins\/(?:admin\/)?assets|plugin-assets|media)\/|(?:_next\/image|v1\/fonts\.css)$)/;
  window.__ewAsset = asset;
  function asset(value) {
    if (typeof value !== "string") return value;
    const url = new URL(value, location.href);
    if (url.origin !== entry || !staticPath.test(url.pathname)) return value;
    return (
      entry +
      root +
      "assets/" +
      lease.assets +
      url.pathname +
      url.search +
      url.hash
    );
  }
  const framed = (value) => {
    const url = new URL(value, location.href);
    if (url.origin === entry) url.searchParams.set("__ew_frame", channel);
    return url.href;
  };
  function relay(value) {
    const u = new URL(value, location.href);
    if (u.origin !== entry) throw new Error("External workspace destination");
    if (u.searchParams.has("__ew_frame")) u.searchParams.delete("__ew_frame");
    return (
      entry +
      root +
      (u.pathname === root + "renew" ? "renew" : "request" + u.pathname) +
      u.search
    );
  }
  function auth(headers) {
    const h = new Headers(headers);
    h.delete("authorization");
    h.set("x-workspace-session", lease.session);
    h.set("x-workspace-entry", entry);
    h.set("x-workspace-assets", lease.assets);
    return h;
  }
  window.fetch = async (input, init) => {
    const r = new Request(
      input instanceof Request ? input : new URL(input, location.href),
      init,
    );
    if (new URL(r.url).origin !== entry) return request(r);
    const u = new URL(r.url);
    if (u.pathname.startsWith(root + "assets/"))
      return request(r.url, { signal: r.signal, credentials: "omit" });
    const body = ["GET", "HEAD"].includes(r.method)
      ? undefined
      : await r.arrayBuffer();
    return request(relay(r.url), {
      method: r.method,
      headers: auth(r.headers),
      body,
      signal: r.signal,
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
    });
  };
  const openXHR = XMLHttpRequest.prototype.open,
    sendXHR = XMLHttpRequest.prototype.send;
  const owned = new WeakSet();
  XMLHttpRequest.prototype.open = function (method, url, ...args) {
    if (new URL(url, location.href).origin === entry) {
      owned.add(this);
      url = relay(url);
    } else owned.delete(this);
    return openXHR.call(this, method, url, ...args);
  };
  XMLHttpRequest.prototype.send = function (body) {
    if (owned.has(this)) {
      this.withCredentials = false;
      auth().forEach((v, k) => this.setRequestHeader(k, v));
    }
    return sendXHR.call(this, body);
  };
  const Socket = window.WebSocket;
  window.WebSocket = class extends Socket {
    constructor(url, protocols) {
      const u = new URL(url, location.href);
      if (
        u.host === here.host &&
        /^\/ws\/v1\/collab\/[a-f0-9-]{36}$/i.test(u.pathname)
      ) {
        u.pathname = root + "request" + u.pathname;
        super(
          u,
          "ew2." +
            lease.session +
            "." +
            btoa(entry)
              .replace(/=/g, "")
              .replace(/\+/g, "-")
              .replace(/\//g, "_"),
        );
      } else super(url, protocols);
    }
  };
  // Opaque documents cannot access browser storage. Small UI preferences are local
  // to the frame; durable editor data goes through the account/node-scoped IDB broker.
  for (const key of ["localStorage", "sessionStorage"]) {
    const values = new Map();
    Object.defineProperty(window, key, {
      configurable: true,
      value: {
        get length() {
          return values.size;
        },
        key: (i) => Array.from(values.keys())[i] ?? null,
        getItem: (k) => values.get(String(k)) ?? null,
        setItem: (k, v) => values.set(String(k), String(v)),
        removeItem: (k) => values.delete(String(k)),
        clear: () => values.clear(),
      },
    });
  }
  Object.defineProperty(document, "cookie", {
    configurable: true,
    get: () => "",
    set: () => {},
  });
  window.__ewDrafts = {
    request: (op, key, value) =>
      new Promise((resolve, reject) => {
        const id = ++seq;
        pending.set(id, { resolve, reject });
        port.port1.postMessage({ id, op, key, value });
      }),
    watch: (key, fn) => {
      watchers.set(key, fn);
      return () => watchers.delete(key);
    },
  };
  const previewPorts = new WeakMap();
  const activeChildren = new Map();
  window.__ewPreview = (target, data, path) => {
    const peer = previewPorts.get(target);
    if (peer && (!path || peer.path === path))
      peer.port.postMessage({ preview: data });
  };
  function notifyPreview(source, data) {
    window.dispatchEvent(
      new MessageEvent("message", { data, source, origin: entry }),
    );
  }
  port.port1.onmessage = ({ data }) => {
    if (data.type === "ew:lease" && data.channel === channel) {
      const first = !lease;
      lease = data;
      if (data.nested) previewPorts.set(owner, { port: port.port1 });
      for (const [child, peer] of activeChildren) {
        if (child.closed) {
          activeChildren.delete(child);
          peer.close();
        } else peer.postMessage({ ...lease, nested: true });
      }
      if (first) void render().catch(fail);
      return;
    }
    if (data.preview) {
      notifyPreview(owner, data.preview);
      return;
    }
    if (data.changed) {
      watchers.get(data.changed)?.();
      return;
    }
    const call = pending.get(data.id);
    if (!call) return;
    pending.delete(data.id);
    if (data.error) call.reject(new Error("工作区草稿存储不可用"));
    else call.resolve(data.result);
  };
  function rewrite(tag, name, value) {
    if (
      !value ||
      typeof value !== "string" ||
      /^(?:data|blob|javascript|mailto):|^#/.test(value)
    )
      return value;
    if (tag === "IFRAME" && name === "src") return framed(value);
    if (name === "srcset" || name === "imagesrcset")
      return value
        .split(/,\s*/)
        .map((s) => {
          const parts = s.trim().split(/\s+/);
          parts[0] = asset(parts[0]);
          return parts.join(" ");
        })
        .join(", ");
    return asset(value);
  }
  const set = Element.prototype.setAttribute;
  // Next's Flight manifest and Turbopack identify chunks by the build-relative
  // src, including for chunks requested after the initial document has loaded.
  const get = HTMLScriptElement.prototype.getAttribute;
  HTMLScriptElement.prototype.getAttribute = function (k) {
    const value = get.call(this, k);
    const prefix = entry + root + "assets/" + lease?.assets;
    return k.toLowerCase() === "src" &&
      value?.startsWith(prefix + "/_next/static/")
      ? value.slice(prefix.length)
      : value;
  };
  Element.prototype.setAttribute = function (k, v) {
    return set.call(
      this,
      k,
      /^(?:src|href|srcset|imagesrcset|poster)$/i.test(k)
        ? rewrite(this.tagName, k.toLowerCase(), v)
        : v,
    );
  };
  for (const [klass, key] of [
    [HTMLScriptElement, "src"],
    [HTMLLinkElement, "href"],
    [HTMLImageElement, "src"],
    [HTMLImageElement, "srcset"],
    [HTMLSourceElement, "src"],
    [HTMLSourceElement, "srcset"],
    [HTMLMediaElement, "src"],
    [HTMLVideoElement, "poster"],
    [HTMLIFrameElement, "src"],
  ]) {
    const d = Object.getOwnPropertyDescriptor(klass.prototype, key);
    if (d?.set)
      Object.defineProperty(klass.prototype, key, {
        ...d,
        set(v) {
          return d.set.call(this, rewrite(this.tagName, key, v));
        },
      });
  }
  function routeDoc(p, replace = false) {
    const u = new URL(p, location.href);
    if (u.origin !== entry) return false;
    if (replace) location.replace(framed(u));
    else location.assign(framed(u));
    return true;
  }
  const children = new Set();
  const openWindow = window.open.bind(window);
  window.open = (url, name, ...rest) => {
    const blank = !url || url === "about:blank";
    const child = openWindow(
      blank ? "about:blank" : framed(url),
      name,
      ...rest,
    );
    if (!child) return null;
    if (blank || new URL(url, location.href).origin === entry)
      children.add(child);
    if (!blank) return child;
    // Preview actions reserve a window in the click gesture and navigate after saving.
    return {
      get closed() {
        return child.closed;
      },
      focus: () => child.focus(),
      close: () => child.close(),
      set opener(_) {},
      location: {
        replace: (p) => child.location.replace(framed(p)),
        assign: (p) => {
          child.location = framed(p);
        },
      },
    };
  };
  function messages(e) {
    if (
      e.data?.type === "ew:connect" &&
      e.origin === "null" &&
      e.data.channel === channel &&
      lease &&
      (children.has(e.source) ||
        Array.from(document.querySelectorAll("iframe")).some(
          (f) =>
            f.contentWindow === e.source &&
            new URL(f.src, location.href).searchParams.get("__ew_frame") ===
              channel,
        ))
    ) {
      const childPort = e.ports[0];
      if (childPort) {
        activeChildren.get(e.source)?.close();
        activeChildren.set(e.source, childPort);
        previewPorts.set(e.source, { port: childPort, path: e.data.path });
        childPort.onmessage = async ({ data }) => {
          if (data.preview) {
            notifyPreview(e.source, data.preview);
            return;
          }
          try {
            const result = await window.__ewDrafts.request(
              data.op,
              data.key,
              data.value,
            );
            childPort.postMessage({ id: data.id, result });
          } catch {
            childPort.postMessage({ id: data.id, error: true });
          }
        };
        childPort.postMessage({ ...lease, nested: true });
      }
    }
  }
  function fail(error) {
    console.error("[Everunfold] 工作区页面加载失败", {
      path: here.pathname,
      reason: error instanceof Error ? error.message : "工作区请求未能完成",
      stack: error instanceof Error ? error.stack : undefined,
    });
    owner.postMessage({ type: "ew:error", channel }, "*");
  }
  async function render() {
    const result = await window.fetch(here.href);
    if (result.headers.has("x-workspace-location"))
      return routeDoc(result.headers.get("x-workspace-location"));
    if (!result.ok) throw new Error("工作区页面请求返回 HTTP " + result.status);
    if (!result.headers.get("content-type")?.includes("text/html"))
      throw new Error("工作区响应不是 HTML");
    const html = await result.text();
    if (!html) throw new Error("工作区页面响应为空");
    // Parse in an inert template: DOMParser may start fetching images before rewriting.
    const parsed = document.implementation.createHTMLDocument("");
    parsed.documentElement.innerHTML = html
      .replace(/^[\s\S]*?<html(?:\s[^>]*)?>/i, "")
      .replace(/<\/html>\s*$/i, "");
    const attrs = /<html(?:\s[^>]*)?>/i.exec(html)?.[0] ?? "<html>";
    for (const el of parsed.querySelectorAll(
      "[src],[href],[srcset],[imagesrcset],[poster]",
    ))
      for (const k of ["src", "href", "srcset", "imagesrcset", "poster"])
        if (el.hasAttribute(k))
          set.call(el, k, rewrite(el.tagName, k, get.call(el, k)));
    // Keep Next's build-relative URLs in server component payloads and runtime chunks
    // resolvable without altering arbitrary editor content or inline JavaScript text.
    document.open();
    window.__ewNavigate = routeDoc;
    window.addEventListener("message", messages);
    for (const name of ["replaceState", "pushState"]) {
      const orig = history[name].bind(history);
      history[name] = (data, title, url) =>
        orig(data, title, url ? framed(url) : url);
    }
    window.navigation?.addEventListener("navigate", (e) => {
      if (!e.cancelable || e.hashChange || e.destination.sameDocument) return;
      const u = new URL(e.destination.url, location.href);
      if (u.origin === entry && !u.searchParams.has("__ew_frame")) {
        e.preventDefault();
        routeDoc(u, e.navigationType === "replace");
      }
    });
    window.addEventListener("click", (e) => {
      const a = e.target?.closest?.("a[href]");
      if (
        !a ||
        e.defaultPrevented ||
        a.hasAttribute("download") ||
        e.button !== 0
      )
        return;
      const u = new URL(a.href, location.href);
      if (u.origin !== entry || u.pathname.startsWith(root)) return;
      if (a.getAttribute("href")?.startsWith("#")) return;
      e.preventDefault();
      if (a.target === "_blank" || e.ctrlKey || e.metaKey)
        window.open(u.href, "_blank");
      else routeDoc(u);
    });
    window.addEventListener("submit", (e) => {
      const f = e.target;
      if (
        !e.defaultPrevented &&
        f instanceof HTMLFormElement &&
        f.method === "get"
      ) {
        e.preventDefault();
        const u = new URL(f.action, location.href);
        u.search = new URLSearchParams(new FormData(f));
        routeDoc(u);
      }
    });
    document.write(
      "<!doctype html>" + attrs + parsed.documentElement.innerHTML + "</html>",
    );
    document.close();
  }
  window.addEventListener("message", messages);
  owner.postMessage(
    { type: "ew:connect", channel, path: here.pathname + here.search },
    "*",
    [port.port2],
  );
})();
