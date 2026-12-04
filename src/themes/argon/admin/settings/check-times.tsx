"use client";
import { adminDateTime } from "@/core/date-time";

import { UiText } from "@/core/i18n/provider";

export function CacheCheckTimes({
  checkedAt,
  lastSyncCheckAt,
  nextSyncCheckAt,
}: {
  checkedAt: string;
  lastSyncCheckAt?: string | null;
  nextSyncCheckAt?: string | null;
}) {
  const checks = [
    ["检查时间", checkedAt],
    ["上次同步检查", lastSyncCheckAt],
    ["下次同步检查", nextSyncCheckAt],
  ] as const;
  return checks.map(([label, value]) => {
    const instant = Date.parse(value ?? "");
    return (
      <div key={label}>
        <dt>
          <UiText text={label} />
        </dt>
        <dd>
          {Number.isFinite(instant) ? (
            <time dateTime={value ?? undefined}>
              {adminDateTime(instant, { seconds: true, zone: true })}
            </time>
          ) : (
            "—"
          )}
        </dd>
      </div>
    );
  });
}
