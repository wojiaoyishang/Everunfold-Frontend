import type { Instrumentation } from "next";
import { runtimeLog } from "@/server/runtime-log";
import { syncErrorDetails } from "@/server/sync-diagnostics";

function errorText(value: string | undefined) {
  return value
    ?.replace(
      /\b(?:https?|postgres(?:ql)?|redis|amqps?):\/\/[^\s"'<>]+/gi,
      "[URL]",
    )
    .replace(
      /\b(authorization|cookie|token|password|secret|api[_-]?key)\s*[:=]\s*(?:(?:Bearer|Basic)\s+[^\s,;]+|"[^"]*"|'[^']*'|[^\s,;]+)/gi,
      "$1=[redacted]",
    )
    .slice(0, 16000);
}

export const onRequestError: Instrumentation.onRequestError = (
  error,
  request,
  context,
) => {
  const failure = error instanceof Error ? error : undefined;
  const cause = failure?.cause instanceof Error ? failure.cause : undefined;
  const digest =
    failure && "digest" in failure && typeof failure.digest === "string"
      ? failure.digest
      : undefined;
  runtimeLog("error", "request_error", "前端处理请求时发生异常", {
    method: request.method,
    route: context.routePath,
    route_type: context.routeType,
    render_source: context.renderSource,
    digest,
    error_name: failure?.name,
    ...syncErrorDetails(error),
    error_message: errorText(failure?.message),
    stack: errorText(failure?.stack),
    cause: errorText(cause?.message),
    cause_stack: errorText(cause?.stack),
  });
};
