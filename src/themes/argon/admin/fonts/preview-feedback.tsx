"use client";
import styles from "./fonts.module.css";
import {
  useFontPreview,
  type FontPreviewFailure,
  type PreviewFont,
} from "@/core/fonts/preview";
import { UiText } from "@/core/i18n/provider";
import {
  LoadingSkeleton,
  SkeletonShape,
} from "../../components/ui/loading-skeleton";
import { Button } from "../../components/ui/primitives";

export function FontPreviewFeedback({
  error,
  onRetry,
}: {
  error: FontPreviewFailure;
  onRetry: () => void;
}) {
  const reasons = {
    offline: "浏览器当前离线，联网后可以重试。",
    network: "浏览器未能读取响应，请检查网络连接和资源域名的跨域设置。",
    html: "资源地址返回了网页，请检查字体地址或代理规则。",
    decode: "下载已完成，但浏览器无法解析字体文件。",
    unsupported: "当前浏览器不支持字体预览。",
  };
  return (
    <div className="admin-settings-message is-error" role="status">
      <strong>
        <UiText text="字体预览失败" />
      </strong>{" "}
      <span>
        {error.reason === "http" ? (
          <UiText
            text={
              error.status === 404
                ? "字体文件不存在（HTTP {status}）。"
                : error.status === 401 || error.status === 403
                  ? "字体服务器拒绝访问（HTTP {status}）。请检查资源权限。"
                  : "字体服务器返回 HTTP {status}。"
            }
            values={{ status: error.status }}
          />
        ) : (
          <UiText text={reasons[error.reason]} />
        )}
      </span>
      {error.reason !== "unsupported" && (
        <Button type="button" className="admin-button" onClick={onRetry}>
          <UiText text="重试" />
        </Button>
      )}
    </div>
  );
}

const defaultSample = "山川与日常，记录在这里。 Aa 0123";

export function FontSpecimenShapes({
  sample = defaultSample,
}: {
  sample?: string;
}) {
  return (sample || "Aa").split("\n").map((line, index) => (
    <div className={styles.specimenLine} key={index}>
      <span>{line || "\u00a0"}</span>
      <SkeletonShape kind="block" className={styles.specimenInk} />
    </div>
  ));
}

export function UploadedFontSample({
  font,
  sample = defaultSample,
}: {
  font: PreviewFont;
  sample?: string;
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
          ? {
              fontFamily: `"${font.css_family}", sans-serif`,
              fontStyle: font.info?.style,
            }
          : undefined
      }
    >
      {preview.ready ? (
        sample || <UiText text="Aa 字体预览" />
      ) : (
        <LoadingSkeleton label="正在加载字体…">
          <FontSpecimenShapes sample={sample} />
        </LoadingSkeleton>
      )}
    </div>
  );
}
