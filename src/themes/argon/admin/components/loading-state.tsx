import { LoadingProgress } from "../../components/extension-placeholder";
import styles from "./loading-state.module.css";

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
