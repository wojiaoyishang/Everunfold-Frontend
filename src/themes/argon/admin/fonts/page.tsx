"use client";
import {
  LibraryFeedback,
  LibraryPagination,
} from "../components/asset-library-controls";
import { FileDropZone } from "../../components/ui/file-drop-zone";
import { UiText } from "@/core/i18n/provider";

import { useId, useState } from "react";
import { FontPreviewFeedback } from "./preview-feedback";
import { useFontPreview } from "@/core/fonts/preview";
import { useFontLibrary } from "@/core/fonts/library";
import { Button, TextField } from "../../components/ui/primitives";
import { FilePicker } from "../../components/ui/file-picker";
import { UploadQueueView } from "../../components/ui/upload-queue";
import { MediaDetailsDialog } from "../media/media-details";
import { AdminPageHeading } from "../components/page-heading";
import { formatBytes } from "@/core/media/image-editor";
import type { FontAsset } from "@/core/contracts/settings";
import { Icon } from "../../components/icon";
import styles from "./fonts.module.css";
import { RegisteredFonts } from "./registered";
import { can } from "@/core/accounts/permissions";
import { useAdminAccount } from "@/core/admin/account-context";

export function FontLibraryPage({
  onSelect,
  compact = false,
}: { onSelect?: (font: FontAsset) => void; compact?: boolean } = {}) {
  const library = useFontLibrary();
  const sampleId = useId();
  const uploadAllowed = can(useAdminAccount(), "media:upload");
  const [sample, setSample] = useState(
    "山川与日常，记录在这里。 The quick brown fox 0123456789",
  );
  const [selected, setSelected] = useState<FontAsset | null>(null);
  return (
    <FileDropZone
      className="admin-settings-page admin-library-page"
      onFiles={library.upload}
      disabled={!uploadAllowed}
    >
      {!compact && <AdminPageHeading title="字体库" />}
      <div className="admin-library-toolbar">
        <TextField
          type="search"
          aria-label="搜索字体"
          placeholder="搜索字体或文件名…"
          value={library.query}
          onChange={(e) => library.setQuery(e.target.value)}
        />
        <div className="admin-upload-actions">
          <FilePicker
            disabled={!uploadAllowed}
            label="上传字体"
            accept=".woff2,.woff,.ttf,.otf,font/woff2,font/woff,font/ttf,font/otf"
            onFiles={library.upload}
          />
          <span className="admin-upload-hint">
            WOFF2 / WOFF / TTF / OTF
            <small>
              {library.limits ? (
                <UiText
                  text="支持多选 · 单文件 {max} MiB 内"
                  values={{ max: library.limits.font_mb }}
                />
              ) : (
                <UiText text="支持多选" />
              )}
            </small>
          </span>
        </div>
      </div>
      <UploadQueueView
        items={library.uploads}
        queue={library.queue}
        onSelect={onSelect}
      />
      <div className={styles.previewBar}>
        <label htmlFor={sampleId}>
          <UiText text="预览文字" />
        </label>
        <TextField
          id={sampleId}
          value={sample}
          maxLength={240}
          onChange={(e) => setSample(e.target.value)}
        />
        <span>
          {library.total} <UiText text="款上传字体" />
        </span>
      </div>
      {!onSelect && <RegisteredFonts search={library.query} sample={sample} />}
      <LibraryFeedback
        error={library.error}
        onRetry={library.refresh}
        role="alert"
      />
      {!onSelect && (
        <h2 className={styles.sectionTitle}>
          <UiText text="已上传字体" />
        </h2>
      )}
      <div className={styles.grid} aria-busy={library.loading}>
        {library.items.map((font) => (
          <article className={styles.card} key={font.id}>
            <div className={styles.cardHeading}>
              <div>
                <strong>{font.info.family}</strong>
                <small>{font.label}</small>
              </div>
              <span>{font.info.format.toUpperCase()}</span>
            </div>
            <UploadedFontSample font={font} sample={sample} />
            <footer>
              <span>
                {font.info.style === "italic" ? (
                  <UiText text="斜体" />
                ) : (
                  <UiText text="常规" />
                )}{" "}
                ·{" "}
                {font.info.weight_min === font.info.weight_max
                  ? font.info.weight_min
                  : `${font.info.weight_min}–${font.info.weight_max}`}{" "}
                · {formatBytes(font.size)}
              </span>
              <Button
                className="admin-button"
                aria-label={
                  onSelect
                    ? `使用 ${font.info.family} ${font.info.format}`
                    : `查看 ${font.info.family} 资料`
                }
                onClick={() => (onSelect ? onSelect(font) : setSelected(font))}
              >
                <Icon name={onSelect ? "check" : "settings"} />
                {onSelect ? <UiText text="使用字体" /> : <UiText text="资料" />}
              </Button>
            </footer>
          </article>
        ))}
      </div>
      {!library.loading && !library.error && !library.items.length && (
        <div className={styles.empty}>
          <Icon name="type" />
          <strong>
            {library.query ? (
              <UiText text="没有找到字体" />
            ) : (
              <UiText text="还没有上传字体" />
            )}
          </strong>
          <span>
            <UiText text="上传后可在编辑器中选择。" />
          </span>
        </div>
      )}
      <LibraryPagination library={library} />
      {selected && (
        <MediaDetailsDialog
          item={{ ...selected, kind: "file" }}
          onClose={() => {
            setSelected(null);
            library.refresh();
          }}
          onChanged={library.refresh}
          onRemoved={() => {
            setSelected(null);
            library.refresh();
          }}
          onNavigate={() => setSelected(null)}
        />
      )}
    </FileDropZone>
  );
}

function UploadedFontSample({
  font,
  sample,
}: {
  font: FontAsset;
  sample: string;
}) {
  const preview = useFontPreview(font);
  if (preview.error)
    return (
      <FontPreviewFeedback error={preview.error} onRetry={preview.retry} />
    );
  return (
    <div
      className={styles.sample}
      aria-busy={!preview.ready}
      style={
        preview.ready
          ? { fontFamily: `"${font.css_family}", sans-serif` }
          : undefined
      }
    >
      {preview.ready ? (
        sample || <UiText text="Aa 字体预览" />
      ) : (
        <UiText text="正在加载字体…" />
      )}
    </div>
  );
}
