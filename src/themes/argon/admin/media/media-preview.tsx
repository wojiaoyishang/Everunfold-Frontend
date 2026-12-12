"use client";
import { UiText } from "@/core/i18n/provider";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "../../components/ui/primitives";
import { Icon } from "../../components/icon";
/** Shared thumbnail/player. Media originals are never injected as HTML. */
interface MediaPreviewProps {
  url: string;
  kind: "image" | "video" | "file";
  deleted?: boolean;
  label: string;
  playable?: boolean;
  fallback?: ReactNode;
}

export function MediaPreview(props: MediaPreviewProps) {
  return <Preview key={props.url} {...props} />;
}

function Preview({
  url,
  kind,
  label,
  playable = false,
  deleted = false,
  fallback,
}: MediaPreviewProps) {
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!failed) return;
    const retry = () => setFailed(false);
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [failed]);
  const safe = /^https?:\/\//i.test(url) || /^\/(?!\/)/.test(url);
  return (
    <div className={`admin-media-preview admin-media-preview-${kind}`}>
      {deleted || kind === "file" ? (
        <span className="admin-media-file-placeholder">
          <Icon name={deleted ? "archive" : "book"} />
          <span>
            {deleted ? (
              <UiText text="已放入回收站" />
            ) : (
              label.split(".").pop()?.toUpperCase().slice(0, 12) || "FILE"
            )}
          </span>
        </span>
      ) : safe && !failed ? (
        kind === "image" ? (
          // eslint-disable-next-line @next/next/no-img-element -- User-selected media and remote Base URL.
          <img
            src={url}
            alt={label}
            loading="lazy"
            onError={() => setFailed(true)}
          />
        ) : playable ? (
          <video
            ref={video}
            src={url}
            muted
            loop
            playsInline
            preload="metadata"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onError={() => {
              setPlaying(false);
              setFailed(true);
            }}
          />
        ) : (
          <Icon name="play" />
        )
      ) : (
        (fallback ?? (
          <span className="admin-media-preview-missing">
            <Icon name="image" />
            <UiText text={safe ? "预览加载失败" : "暂无预览地址"} />
            {safe && playable && (
              <Button className="admin-button" onClick={() => setFailed(false)}>
                <UiText text="重新加载" />
              </Button>
            )}
          </span>
        ))
      )}
      {kind === "video" && playable && safe && !failed && !deleted && (
        <Button
          className="admin-media-play"
          aria-label={playing ? "暂停视频预览" : "播放视频预览"}
          onClick={() => {
            if (playing) video.current?.pause();
            else void video.current?.play().catch(() => setFailed(true));
          }}
        >
          <Icon name={playing ? "pause" : "play"} />
          <span>
            {playing ? <UiText text="暂停" /> : <UiText text="静音预览" />}
          </span>
        </Button>
      )}
    </div>
  );
}
