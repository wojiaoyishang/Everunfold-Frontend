"use client";

import { useId, useMemo, useState } from "react";
import type { DraftBlock, MediaURL } from "@/core/contracts/content-admin";
import type { MediaItem } from "@/core/contracts/settings";
import { UiText, useT } from "@/core/i18n/provider";
import {
  parseSiteMediaReference,
  siteMediaReference,
} from "@/core/media/references";
import { renderContent } from "@/core/rendering/content";
import { defaultPdfLabels } from "@/core/shortcodes/configuration";
import {
  compilePdfShortcode,
  maxPdfMargin,
  minPdfWidth,
  normalizePdfEmbed,
  parsePdfGap,
  parsePdfPageRange,
  pdfAlignments,
  pdfLinkPositions,
  type PdfEmbed,
} from "@/core/pdf/shortcode";
import { ContentMarkupView } from "../../components/content-markup-view";
import { Icon } from "../../components/icon";
import { ColorPicker } from "../../components/ui/color-picker";
import { FormField } from "../../components/ui/form-field";
import { Modal } from "../../components/ui/modal";
import { Button, TextField } from "../../components/ui/primitives";
import { RangeField } from "../../components/ui/range-field";
import { Select } from "../../components/ui/select";
import { MediaPickerDialog } from "../media/media-picker-dialog";
import dialog from "../shortcodes/shortcodes.module.css";
import styles from "./pdf-editor.module.css";

const alignmentOptions = [
  { value: "left", label: "左对齐" },
  { value: "center", label: "居中" },
  { value: "right", label: "右对齐" },
];

const sourceLinkOptions = [
  { value: "top", label: "区块顶部" },
  { value: "bottom", label: "区块底部" },
  { value: "hidden", label: "仅加载失败时显示" },
];

export function PdfBlockPreview({
  block: { id, content, type },
  pdf,
  media,
}: {
  block: DraftBlock;
  pdf: PdfEmbed;
  media?: Record<string, MediaURL>;
}) {
  const t = useT();
  const mediaId = parseSiteMediaReference(pdf.src);
  const original = mediaId ? media?.[mediaId]?.original : undefined;
  const open = t(defaultPdfLabels.open);
  const missing = t(defaultPdfLabels.missing);
  const loading = t(defaultPdfLabels.loading);
  const rendered = useMemo(
    () =>
      renderContent(
        {
          id,
          content: [{ id, content, type: type ?? "markdown" }],
          media_urls: mediaId && original ? { [mediaId]: { original } } : {},
        },
        { definitions: [], pdfLabels: { open, missing, loading } },
        { shortcodePreview: true, disableShortcodeScripts: true },
      ),
    [id, content, type, mediaId, original, open, missing, loading],
  );
  return (
    <ContentMarkupView
      className={`article-content ${styles.preview}`}
      role="region"
      aria-label={
        pdf.title
          ? t("PDF 预览 · {title}", { title: pdf.title })
          : t("PDF 预览")
      }
      tabIndex={original ? 0 : undefined}
      html={rendered.html}
      features={rendered.features}
      preview
      codeTools={false}
    />
  );
}

export function PdfEditorDialog({
  initial,
  onMedia,
  onConfirm,
  onClose,
}: {
  initial?: PdfEmbed;
  onMedia: (item: MediaItem) => void;
  onConfirm: (source: string) => void;
  onClose: () => void;
}) {
  const id = useId();
  const t = useT();
  const [draft, setDraft] = useState<PdfEmbed>(initial ?? { src: "" });
  const [gap, setGap] = useState(initial?.gap?.toString() ?? "");
  const [name, setName] = useState("");
  const [picking, setPicking] = useState(false);
  const [closing, setClosing] = useState(false);
  const [result, setResult] = useState("");
  const embed = normalizePdfEmbed({
    ...draft,
    margin: draft.margin?.toString(),
    width: draft.width?.toString(),
    gap,
  });
  const invalidRange = Boolean(
    draft.pages?.trim() && !parsePdfPageRange(draft.pages),
  );
  const pageHint = id + "-pages-hint";
  const marginId = id + "-margin";
  const marginHint = id + "-margin-hint";
  const backgroundHint = id + "-background-hint";
  const gapId = id + "-gap";
  const gapError = id + "-gap-error";
  const widthId = id + "-width";
  const widthHint = id + "-width-hint";
  const alignmentId = id + "-alignment";
  const linkId = id + "-link";
  const margin = draft.margin ?? 0;
  const width = draft.width ?? 100;
  const invalidGap = Boolean(gap.trim() && parsePdfGap(gap) === null);
  return (
    <Modal
      title={initial ? "设置 PDF 区块" : "添加 PDF 区块"}
      closeLabel="关闭 PDF 区块设置"
      className={dialog.pickerDialog}
      closing={closing}
      onClose={() => setClosing(true)}
      onExited={() => {
        if (result) onConfirm(result);
        onClose();
      }}
    >
      <div className={dialog.picker} inert={closing}>
        <div className={styles.file}>
          <div className={styles.summary}>
            <Icon name="file" />
            <div className={styles.summaryText}>
              <strong>
                {name || (draft.src ? draft.title : "") || (
                  <UiText
                    text={draft.src ? "已选择 PDF 文件" : "尚未选择文件"}
                  />
                )}
              </strong>
            </div>
          </div>
          <Button className="admin-button" onClick={() => setPicking(true)}>
            <UiText text={draft.src ? "更换 PDF" : "选择或上传 PDF"} />
          </Button>
        </div>
        <FormField id={id + "-title"} label="标题（可选）">
          <TextField
            id={id + "-title"}
            value={draft.title ?? ""}
            maxLength={200}
            onChange={(event) =>
              setDraft({ ...draft, title: event.target.value })
            }
          />
        </FormField>
        <FormField id={id + "-pages"} label="嵌入页码" invalid={invalidRange}>
          <TextField
            id={id + "-pages"}
            value={draft.pages ?? ""}
            maxLength={34}
            placeholder={t("例如 2 或 2-4")}
            aria-invalid={invalidRange || undefined}
            aria-describedby={pageHint}
            onChange={(event) =>
              setDraft({ ...draft, pages: event.target.value })
            }
          />
          <small
            id={pageHint}
            className={invalidRange ? "form-error" : styles.hint}
          >
            <UiText
              text={
                invalidRange
                  ? "请输入单个页码，或用短横线指定连续页码。"
                  : "留空时嵌入全部页。"
              }
            />
          </small>
        </FormField>
        <div className={styles.layoutFields}>
          <FormField id={gapId} label="页间距（px）" invalid={invalidGap}>
            <TextField
              id={gapId}
              inputMode="numeric"
              value={gap}
              placeholder={t("跟随主题")}
              aria-invalid={invalidGap || undefined}
              aria-describedby={invalidGap ? gapError : undefined}
              onChange={(event) => setGap(event.target.value)}
            />
            {invalidGap && (
              <small id={gapError} className="form-error">
                <UiText text="请输入 0 到 48 之间的整数。" />
              </small>
            )}
          </FormField>
          <FormField id={linkId} label="原件链接位置">
            <Select
              id={linkId}
              name="link"
              label="原件链接位置"
              programOptions
              options={sourceLinkOptions}
              value={draft.link ?? "bottom"}
              onValueChange={(position) =>
                setDraft((current) => ({
                  ...current,
                  link: pdfLinkPositions.find((value) => value === position),
                }))
              }
            />
          </FormField>
          <FormField id={widthId} label="桌面宽度">
            <div className={styles.layoutControl}>
              <RangeField
                id={widthId}
                min={minPdfWidth}
                max={100}
                step={1}
                value={width}
                aria-valuetext={`${width}%`}
                aria-describedby={widthHint}
                onChange={(event) => {
                  const width = event.currentTarget.valueAsNumber;
                  setDraft((current) => ({ ...current, width }));
                }}
              />
              <span className={styles.rangeValue} aria-hidden="true">
                {width}%
              </span>
            </div>
            <small id={widthHint} className={styles.hint}>
              <UiText text="手机端沿用正文宽度。" />
            </small>
          </FormField>
          <FormField id={alignmentId} label="桌面对齐">
            <Select
              id={alignmentId}
              name="align"
              label="桌面对齐"
              programOptions
              options={alignmentOptions}
              value={draft.align ?? "center"}
              disabled={width === 100}
              onValueChange={(alignment) =>
                setDraft((current) => ({
                  ...current,
                  align: pdfAlignments.find((value) => value === alignment),
                }))
              }
            />
          </FormField>
          <FormField id={marginId} label="页边距裁切">
            <div className={styles.layoutControl}>
              <RangeField
                id={marginId}
                min={0}
                max={maxPdfMargin}
                step={1}
                value={margin}
                aria-valuetext={`${margin}%`}
                aria-describedby={marginHint}
                onChange={(event) => {
                  const margin = event.currentTarget.valueAsNumber;
                  setDraft((current) => ({ ...current, margin }));
                }}
              />
              <span className={styles.rangeValue} aria-hidden="true">
                {margin}%
              </span>
            </div>
            <small id={marginHint} className={styles.hint}>
              <UiText text="四边各裁去对应页宽或页高的百分比，裁切前请留意页码和正文。" />
            </small>
          </FormField>
          <fieldset
            className={styles.backgroundField}
            aria-describedby={backgroundHint}
          >
            <legend>
              <UiText text="PDF 背景" />
            </legend>
            <div className={styles.backgroundControl}>
              <ColorPicker
                value={draft.background ?? "#FFFFFF"}
                label={t("选择 PDF 背景颜色")}
                compact
                onChange={(background) =>
                  setDraft((current) => ({
                    ...current,
                    background: background.toUpperCase(),
                  }))
                }
              />
              <span>{draft.background ?? <UiText text="跟随文章背景" />}</span>
              {draft.background && (
                <Button
                  className="admin-button"
                  onClick={() =>
                    setDraft((current) => ({
                      ...current,
                      background: undefined,
                    }))
                  }
                >
                  <UiText text="恢复默认" />
                </Button>
              )}
            </div>
            <small id={backgroundHint} className={styles.hint}>
              <UiText text="颜色仅填充 PDF 的透明区域，原件自带的底色保持原样。" />
            </small>
          </fieldset>
        </div>
      </div>
      <footer className={dialog.pickerActions} inert={closing}>
        <Button className="admin-button" onClick={() => setClosing(true)}>
          <UiText text="取消" />
        </Button>
        <Button
          className="admin-button admin-button-primary"
          disabled={!embed || closing}
          onClick={() => {
            if (!embed) return;
            setResult(compilePdfShortcode(embed));
            setClosing(true);
          }}
        >
          <UiText text={initial ? "应用" : "插入"} />
        </Button>
      </footer>
      {picking && (
        <MediaPickerDialog
          title="选择 PDF 文件"
          kind="pdf"
          confirmLabel="使用此 PDF"
          value={draft.src}
          onPick={(item) => {
            onMedia(item);
            const src = siteMediaReference(item.id);
            const filename = item.title || item.label;
            setName(filename);
            setDraft((current) => ({
              ...current,
              src,
              title:
                current.title || filename.replace(/\.pdf$/i, "").slice(0, 200),
              pages: current.src === src ? current.pages : "",
            }));
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </Modal>
  );
}
