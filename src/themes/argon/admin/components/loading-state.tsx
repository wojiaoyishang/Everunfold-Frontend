"use client";
import { createContext, useContext } from "react";
import { UiText } from "@/core/i18n/provider";
import { LoadingProgress } from "../../components/extension-placeholder";
import {
  LoadingSkeleton,
  SkeletonShape,
} from "../../components/ui/loading-skeleton";
import forms from "../../forms/forms.module.css";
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
            <SkeletonShape className={styles.line} />
          </div>
        )}
        <div className={styles.fields}>
          {(compact ? ["first"] : ["first", "second"]).map((key) => (
            <div key={key} className={styles.field}>
              <SkeletonShape className={styles.line} />
              <SkeletonShape kind="control" className={styles.input} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Reserve the layout of the schema control while its values or plugin are loading. */
export function SettingControlSkeleton({
  label,
  control,
  field,
}: {
  label: string;
  control: string;
  field: boolean;
}) {
  if (!field)
    return (
      <LoadingSkeleton label="正在读取设置…" className="admin-settings-hint">
        <SkeletonShape style={{ inlineSize: "min(75%, 22em)" }} />
      </LoadingSkeleton>
    );
  const toggle = control === "form.boolean";
  return (
    <LoadingSkeleton
      label="正在读取设置…"
      variant="field"
      className="settings-schema-form"
    >
      <div className={toggle ? forms.toggle : "account-field"}>
        <span>
          <UiText text={label} />
        </span>
        {toggle ? (
          <span className={styles.switchSlot}>
            <SkeletonShape kind="block" className={styles.switchShape} />
          </span>
        ) : (
          <SkeletonShape
            kind="control"
            className={
              control === "form.textarea" ? styles.textarea : undefined
            }
          />
        )}
      </div>
    </LoadingSkeleton>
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
