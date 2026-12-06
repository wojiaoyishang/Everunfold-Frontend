"use client";
import { useEffect, useId, useState } from "react";
import { UiText, useT } from "@/core/i18n/provider";
import { queryFonts, type FontAsset } from "@/core/contracts/settings";
import { useAdminAccount, useAdminRequest } from "@/core/admin/account-context";
import { can } from "@/core/accounts/permissions";
import { useFontLibrary } from "@/core/fonts/library";
import { Button, RadioButton, TextField } from "../../components/ui/primitives";
import { Modal } from "../../components/ui/modal";
import { FilePicker } from "../../components/ui/file-picker";
import { UploadQueueView } from "../../components/ui/upload-queue";
import {
  LibraryFeedback,
  LibraryPagination,
} from "../components/asset-library-controls";
import { UploadedFontSample } from "./preview-feedback";
import { FontCatalogLoading } from "./catalog-loading";
import styles from "./fonts.module.css";

type Selection = { id: string; font?: FontAsset };
export function FontField({
  value,
  onChange,
  fonts,
  label = "默认字体",
  defaultLabel = "默认字体",
  id,
  "aria-describedby": describedBy,
  className = "",
}: {
  value: string;
  onChange: (id: string, font?: FontAsset) => void;
  fonts: FontAsset[];
  label?: string;
  defaultLabel?: string;
  id?: string;
  "aria-describedby"?: string;
  className?: string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [confirmed, setConfirmed] = useState<Selection>();
  const [remembered, setRemembered] = useState<FontAsset>();
  const { baseUrl, csrfToken } = useAdminRequest();
  const current =
    fonts.find((f) => f.id === value) ??
    (remembered?.id === value ? remembered : undefined);
  useEffect(() => {
    if (!value || current) return;
    const abort = new AbortController();
    void queryFonts(baseUrl, { query: value, page: 1 }, csrfToken, {
      signal: abort.signal,
    })
      .then(({ data }) => {
        const font = data.items.find((item) => item.id === value);
        if (font && !abort.signal.aborted) setRemembered(font);
      })
      .catch(() => {});
    return () => abort.abort();
  }, [value, current, baseUrl, csrfToken]);
  const name = current?.info.family ?? t(value ? "已选字体" : defaultLabel);
  return (
    <>
      <Button
        id={id}
        className={styles.trigger + " " + className}
        aria-describedby={describedBy}
        aria-label={t(label) + " · " + name}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <span aria-hidden="true" className={styles.glyph}>
          Aa
        </span>
        <span className={styles.family}>{name}</span>
        <span className={styles.change}>{t("更换")}</span>
      </Button>
      {open && (
        <Modal
          title={label}
          className={styles.picker}
          closeLabel="关闭字体选择"
          closing={closing}
          onClose={() => setClosing(true)}
          onExited={() => {
            setOpen(false);
            setClosing(false);
            if (confirmed) {
              setRemembered(confirmed.font);
              onChange(confirmed.id, confirmed.font);
              setConfirmed(undefined);
            }
          }}
        >
          <FontChoices
            value={value}
            current={current}
            defaultLabel={defaultLabel}
            closing={closing}
            onCancel={() => setClosing(true)}
            onConfirm={(choice) => {
              setConfirmed(choice);
              setClosing(true);
            }}
          />
        </Modal>
      )}
    </>
  );
}

function FontChoices({
  value,
  current,
  defaultLabel,
  closing,
  onCancel,
  onConfirm,
}: {
  value: string;
  current?: FontAsset;
  defaultLabel: string;
  closing: boolean;
  onCancel: () => void;
  onConfirm: (choice: Selection) => void;
}) {
  const library = useFontLibrary(6);
  const canUpload = can(useAdminAccount(), "media:upload");
  const t = useT();
  const group = useId();
  const [draft, setDraft] = useState<Selection>({ id: value, font: current });
  const selectedFont =
    draft.font ??
    library.items.find((f) => f.id === draft.id) ??
    (draft.id === value ? current : undefined);
  const selectedName =
    selectedFont?.info.family ?? t(draft.id ? "已选字体" : defaultLabel);
  const choose = (font: FontAsset) => setDraft({ id: font.id, font });
  return (
    <div className={styles.choiceBody} inert={closing}>
      <div className={styles.pickerTools}>
        <TextField
          type="search"
          aria-label={t("搜索字体")}
          placeholder={t("搜索字体或文件名…")}
          value={library.query}
          onChange={(e) => library.setQuery(e.target.value)}
        />
        {canUpload && (
          <FilePicker
            label="上传字体"
            display={t("上传字体")}
            className="admin-button"
            accept=".woff2,.woff,.ttf,.otf"
            onFiles={library.upload}
          />
        )}
      </div>
      <UploadQueueView
        items={library.uploads}
        queue={library.queue}
        onSelect={choose}
      />
      <LibraryFeedback error={library.error} onRetry={library.refresh} />
      <div
        role="radiogroup"
        aria-label={t("选择字体")}
        className={styles.fontList}
        aria-busy={library.items.length > 0 && library.loading}
      >
        <label className={styles.defaultOption}>
          <RadioButton
            name={group}
            checked={!draft.id}
            onChange={() => setDraft({ id: "" })}
          />
          <span>{t(defaultLabel)}</span>
        </label>
        {library.loading && !library.error && !library.items.length ? (
          <FontCatalogLoading picker />
        ) : (
          <div
            key={library.page + ":" + library.query}
            className={styles.fontCards}
          >
            {library.items.map((font) => (
              <div key={font.id} className={styles.fontCard}>
                <label>
                  <RadioButton
                    name={group}
                    checked={draft.id === font.id}
                    onChange={() => choose(font)}
                  />
                  <span className={styles.cardName}>
                    <strong>{font.info.family}</strong>
                    {font.label !== font.info.family && (
                      <small>{font.label}</small>
                    )}
                  </span>
                  <small>{font.info.format.toUpperCase()}</small>
                </label>
                <UploadedFontSample font={font} />
              </div>
            ))}
          </div>
        )}
        {!library.loading && !library.error && !library.items.length && (
          <p>{t(library.query ? "没有找到字体" : "还没有上传字体")}</p>
        )}
      </div>
      <LibraryPagination library={library} />
      <footer className={styles.pickerActions}>
        <span>{selectedName}</span>
        <Button className="admin-button" onClick={onCancel}>
          <UiText text="取消" />
        </Button>
        <Button
          className="admin-button admin-button-primary"
          onClick={() =>
            draft.id === value
              ? onCancel()
              : onConfirm({ id: draft.id, font: selectedFont })
          }
        >
          <UiText text="使用字体" />
        </Button>
      </footer>
    </div>
  );
}
