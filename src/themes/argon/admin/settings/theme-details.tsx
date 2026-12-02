"use client";
import { useState } from "react";
import type { InstalledTheme } from "@/core/contracts/settings";
import { UiText } from "@/core/i18n/provider";
import { Modal } from "../../components/ui/modal";
import { ThemeInformation, ThemePreview } from "./theme-information";
import styles from "./theme-card.module.css";

export function ThemeDetails({
  theme,
  onClose,
}: {
  theme: InstalledTheme;
  onClose: () => void;
}) {
  const [closing, setClosing] = useState(false);
  return (
    <Modal
      title={theme.title}
      closeLabel="关闭主题详情"
      closing={closing}
      onClose={() => setClosing(true)}
      onExited={onClose}
    >
      <div className={styles.preview}>
        <ThemePreview key={theme.preview} source={theme.preview} />
      </div>
      {theme.description && (
        <p className={styles.description}>
          <UiText text={theme.description} />
        </p>
      )}
      <ThemeInformation theme={theme} />
    </Modal>
  );
}
