"use client";
import { createContext, useContext } from "react";
import { UiText } from "@/core/i18n/provider";
import { LoadingProgress } from "../../components/extension-placeholder";
import styles from "./loading-state.module.css";

export const SettingsLoadingContext = createContext(false);

export function SettingsSkeleton({
  label = "正在读取设置…",
  compact = false,
  showLabel = false,
}: {
  label?: string;
  compact?: boolean;
  showLabel?: boolean;
}) {
  return (
    <div
      className={styles.skeleton}
      data-compact={compact || undefined}
      role="status"
    >
      <span className={showLabel ? styles.caption : "sr-only"}>
        <UiText text={label} />
      </span>
      <div className={styles.card} aria-hidden="true">
        {!compact && (
          <div className={styles.heading}>
            <span className={styles.line} />
          </div>
        )}
        <div className={styles.fields}>
          {(compact ? ["first"] : ["first", "second"]).map((key) => (
            <div key={key} className={styles.field}>
              <span className={styles.line} />
              <span className={styles.input} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Shared template for initial admin data loads. */
export function AdminLoadingState({
  label = "正在读取设置…",
  compact = false,
  showLabel = false,
}: {
  label?: string;
  compact?: boolean;
  showLabel?: boolean;
}) {
  if (useContext(SettingsLoadingContext))
    return (
      <SettingsSkeleton label={label} compact={compact} showLabel={showLabel} />
    );
  return (
    <div
      className={styles.loading}
      data-compact={compact || undefined}
      aria-busy={showLabel ? undefined : true}
    >
      <LoadingProgress label={label} showLabel={showLabel} />
    </div>
  );
}
