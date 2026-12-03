"use client";

import { AdminRouteState } from "@/themes/argon/admin/components/route-state";
import { useRouteErrorLog } from "@/core/navigation/route-error";

export default function ErrorPage({
  error,
  reset,
}: {
  error: unknown;
  reset: () => void;
}) {
  useRouteErrorLog("admin", error);
  return <AdminRouteState error onRetry={reset} />;
}
