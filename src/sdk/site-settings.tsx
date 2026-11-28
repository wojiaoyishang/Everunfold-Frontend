"use client";
import dynamic from "next/dynamic";
import { AdminLoadingState } from "@/themes/argon/admin/components/loading-state";

const loading = () => <AdminLoadingState compact label="正在读取设置…" />;
export const CdnSettingsPage = dynamic(
  () =>
    import("@/themes/argon/admin/settings/cdn-global").then(
      (m) => m.CdnSettingsPage,
    ),
  { loading },
);
export const SenderSettings = dynamic(
  () =>
    import("@/themes/argon/admin/settings/mirror-sender").then(
      (m) => m.SenderSettings,
    ),
  { loading },
);
