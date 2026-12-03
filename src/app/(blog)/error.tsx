"use client";
import { FailureView } from "@/themes/argon/failure/failure-view";
import { useRouteErrorLog } from "@/core/navigation/route-error";

export default function BlogError({
  error,
  reset,
}: {
  error: unknown;
  reset: () => void;
}) {
  useRouteErrorLog("public", error);
  return <FailureView status={500} reset={reset} />;
}
