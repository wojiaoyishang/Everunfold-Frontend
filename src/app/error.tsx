"use client";
import { FailureView } from "@/themes/argon/failure/failure-view";
import { useRouteErrorLog } from "@/core/navigation/route-error";

export default function ErrorPage({
  error,
  reset,
}: {
  error: unknown;
  reset: () => void;
}) {
  useRouteErrorLog("route", error);
  return <FailureView status={500} reset={reset} embedded={false} />;
}
