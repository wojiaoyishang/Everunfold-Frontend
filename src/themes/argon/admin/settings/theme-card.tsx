"use client";
import { useId } from "react";
import type { InstalledTheme } from "@/core/contracts/settings";
import { UiText, useT } from "@/core/i18n/provider";
import { RadioButton, Button } from "../../components/ui/primitives";
import { ThemePreview } from "./theme-information";
import styles from "./theme-card.module.css";

export function ThemeOption({
  group,
  title,
  description,
  theme,
  value,
  checked,
  saved,
  onChoose,
  onDetails,
}: {
  group: string;
  title: string;
  description: string;
  theme?: InstalledTheme;
  value: string;
  checked: boolean;
  saved: boolean;
  onChoose: (value: string) => void;
  onDetails?: () => void;
}) {
  const id = useId();
  const t = useT();
  return (
    <div className={styles.option} data-theme-id={value}>
      <label className={styles.choose}>
        <RadioButton
          name={group}
          value={value}
          checked={checked}
          aria-labelledby={id}
          aria-describedby={saved ? id + "-saved" : undefined}
          onChange={() => onChoose(value)}
        />
        {theme && (
          <span className={styles.thumbnail}>
            <ThemePreview key={theme.preview} source={theme.preview} />
          </span>
        )}
        <span className={styles.copy}>
          <span className={styles.heading}>
            <strong id={id}>{title}</strong>
            {saved && (
              <small id={id + "-saved"}>
                <UiText text="已选用" />
              </small>
            )}
          </span>
          {description && (
            <span className={styles.description}>{description}</span>
          )}
        </span>
      </label>
      {onDetails && (
        <Button
          className={styles.detailButton}
          aria-haspopup="dialog"
          aria-label={t("查看主题详情") + " · " + title}
          onClick={onDetails}
        >
          <UiText text="查看详情" />
        </Button>
      )}
    </div>
  );
}
