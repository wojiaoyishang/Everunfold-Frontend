"use client";

import { useEffect } from "react";

export function useRouteErrorLog(
  boundary: "public" | "admin" | "route" | "root",
  error: unknown,
) {
  useEffect(() => {
    const digest =
      typeof error === "object" &&
      error !== null &&
      "digest" in error &&
      typeof error.digest === "string"
        ? error.digest
        : undefined;
    const failure =
      error instanceof Error || error instanceof DOMException ? error : null;
    console.error(
      "[Everunfold] 页面显示出错",
      failure ?? "页面抛出了非 Error 值",
      {
        boundary,
        path: location.pathname.replace(
          /^(\/__workspace\/assets\/)[^/]+/,
          "$1[redacted]",
        ),
        ...(digest ? { digest } : {}),
        reason: failure?.message,
        stack: failure?.stack,
      },
    );
  }, [boundary, error]);
}
