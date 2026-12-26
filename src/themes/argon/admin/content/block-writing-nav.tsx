"use client";
import { UiText, useT } from "@/core/i18n/provider";
import type { Ref } from "react";
import { Icon } from "../../components/icon";
import { Button } from "../../components/ui/primitives";
import { ActionPopover } from "../../components/ui/action-popover";
import { useBlockComposer } from "./block-composer";
import { BlockLibrary } from "./block-library";
import { SelectionActions } from "./selection-actions";
import styles from "./block-composer.module.css";

export function BlockWritingNav({
  index,
  historyRef,
  hasDock,
}: {
  index: number;
  historyRef: Ref<HTMLDivElement>;
  hasDock: boolean;
}) {
  const { body, writing } = useBlockComposer();
  const t = useT();
  const next = body[index + 1],
    previous = body[index - 1];
  if (!writing) return null;
  return (
    <>
      <nav className={styles.writingNav} aria-label={t("专注写作")}>
        {(!writing.narrow || body.length === 1) && (
          <Button
            onClick={() => writing.select(null)}
            aria-label={writing.narrow ? t("返回") : t("退出专注写作")}
            title={t("退出专注写作")}
          >
            <Icon name="arrow-left" />
            {!writing.narrow && (
              <span>
                <UiText text="完成" />
              </span>
            )}
          </Button>
        )}
        {(!writing.narrow || body.length > 1) && (
          <>
            <Button
              disabled={!previous}
              onClick={() => writing.select(previous.id)}
              aria-label={t("上一个区块")}
              title={t("上一个区块")}
            >
              <Icon name="chevron-left" />
            </Button>
            <span aria-live="polite">
              {index + 1} / {body.length}
            </span>
            <Button
              disabled={!next}
              onClick={() => writing.select(next.id)}
              aria-label={t("下一个区块")}
              title={t("下一个区块")}
            >
              <Icon name="chevron" />
            </Button>
          </>
        )}
        {hasDock ? (
          <div className={styles.history} ref={historyRef} />
        ) : (
          <WritingAdd index={index} />
        )}
        <SelectionActions />
      </nav>
      {writing.narrow && (
        <Button
          className={styles.done}
          aria-label={t("退出专注写作")}
          onClick={() => writing.select(null)}
        >
          <UiText text="完成" />
        </Button>
      )}
    </>
  );
}

export function WritingAdd({ index }: { index: number }) {
  const { body, disabled } = useBlockComposer();
  const t = useT();
  return (
    <ActionPopover
      label={t("在下方添加区块")}
      disabled={disabled || body.length >= 128}
      panelClassName={styles.libraryPickerPanel}
      triggerContent={<Icon name="plus" />}
    >
      {(close) => (
        <BlockLibrary
          compact
          quiet
          before={body[index + 1]?.id ?? null}
          onInsert={close}
        />
      )}
    </ActionPopover>
  );
}
