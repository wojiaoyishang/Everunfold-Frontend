import { once } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { basename, dirname, resolve, sep } from "node:path";
import { globSync, readFileSync } from "node:fs";
import { build } from "esbuild";
import { nodeCatalogSource } from "../extensions/node-catalog.mjs";

const require = createRequire(import.meta.url);

// Expand the literal theme-entry globs that Turbopack handles for application bundles.
const themeCatalog = {
  name: "local-theme-catalog",
  setup(build) {
    build.onLoad(
      { filter: /[\\/]src[\\/]core[\\/]extensions[\\/]discovered\.ts$/ },
      () => ({
        contents: nodeCatalogSource(process.cwd(), true),
        loader: "js",
        resolveDir: process.cwd(),
      }),
    );
    build.onLoad(
      {
        filter:
          /[\\/]core[\\/](extensions[\\/](server-)?components|themes[\\/]presentation|settings[\\/]theme-settings-host)\.tsx$/,
      },
      ({ path }) => {
        const source = readFileSync(path, "utf8");
        const contents = source.replace(
          /import\.meta\.glob<[^>]+>\(\s*"(\/src\/themes\/\*\/[\w.-]+)"\s*,?\s*(\{\s*eager:\s*true,?\s*\})?\s*,?\s*\)/g,
          (_, pattern, eager) => {
            const entries = globSync(pattern.slice(1))
              .sort()
              .map((file) => {
                const key = JSON.stringify("/" + file.split(sep).join("/"));
                const target = JSON.stringify(resolve(file));
                const loader = eager
                  ? `require(${target})`
                  : `() => import(${target})`;
                return `${key}: ${loader}`;
              });
            return `({${entries.join(",")}})`;
          },
        );
        if (contents.includes("import.meta.glob"))
          throw new Error("Unsupported theme glob in browser fixture: " + path);
        return { contents, loader: "tsx", resolveDir: dirname(path) };
      },
    );
  },
};

/** Serve an isolated React fixture and its bundled styles on a loopback port. */
export async function openBrowserFixture(contents) {
  const bundle = await build({
    stdin: { resolveDir: process.cwd(), loader: "tsx", contents },
    bundle: true,
    platform: "browser",
    outfile: "fixture.js",
    write: false,
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    banner: { js: "var process = { env: {}, browser: true };" },
    external: ["/themes/*", "/content-features/*"],
    loader: { ".woff2": "empty", ".woff": "empty", ".svg": "empty" },
    plugins: [themeCatalog],
    logLevel: "error",
  });
  const files = new Map(
    bundle.outputFiles.map((file) => [
      "/" + basename(file.path),
      file.contents,
    ]),
  );
  const css = files.has("/fixture.css")
    ? '<link rel="stylesheet" href="/fixture.css">'
    : "";
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url, "http://localhost");
    if (pathname === "/") {
      response
        .setHeader("Content-Type", "text/html;charset=utf-8")
        .end(
          '<!doctype html><html lang="zh-CN"><meta name="viewport" content="width=device-width,initial-scale=1">' +
            css +
            '<div id="root"></div><script src="/fixture.js"></script></html>',
        );
    } else if (files.has(pathname)) {
      response
        .setHeader(
          "Content-Type",
          pathname.endsWith(".js") ? "text/javascript" : "text/css",
        )
        .end(files.get(pathname));
    } else {
      response.writeHead(404).end();
    }
  });
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE ?? "playwright");
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  let browser;
  async function close() {
    try {
      await browser?.close();
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  }
  try {
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_EXECUTABLE,
    });
    return {
      browser,
      origin: `http://127.0.0.1:${server.address().port}`,
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
