import type { IncomingMessage, ServerResponse } from "node:http";
import { runtimeLogger } from "./runtime-log";

const directives = new Set(["base-uri", "frame-ancestors", "object-src"]);
const logged = new Map<string, number>();

export function reportDirective(body: string): string | null {
  try {
    const name = JSON.parse(body)?.["csp-report"]?.["effective-directive"];
    return directives.has(name) ? name : null;
  } catch {
    return null;
  }
}

export async function collectCspReport(
  request: IncomingMessage,
  response: ServerResponse,
) {
  const length = Number(request.headers["content-length"]);
  if (
    request.method !== "POST" ||
    request.headers["content-type"]?.split(";")[0] !==
      "application/csp-report" ||
    !Number.isSafeInteger(length) ||
    length < 1 ||
    length > 8192 ||
    (request.headers["sec-fetch-site"] &&
      request.headers["sec-fetch-site"] !== "same-origin")
  ) {
    request.resume();
    response.writeHead(400).end();
    return;
  }
  const buffers: Buffer[] = [];
  for await (const chunk of request) buffers.push(chunk);
  const directive = reportDirective(Buffer.concat(buffers).toString("utf8"));
  if (directive && Date.now() - (logged.get(directive) ?? 0) > 60000) {
    logged.set(directive, Date.now());
    runtimeLogger.info("csp_report", "Report-only policy violation", {
      directive,
    });
  }
  response.writeHead(204, { "Cache-Control": "no-store" }).end();
}
