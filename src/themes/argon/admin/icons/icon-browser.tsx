"use client";
import {
  LibraryFeedback,
  LibraryPagination,
} from "../components/asset-library-controls";
import {
  LoadingSkeleton,
  SkeletonShape,
} from "../../components/ui/loading-skeleton";
import { FileDropZone } from "../../components/ui/file-drop-zone";
import { UiText, useT } from "@/core/i18n/provider";

import { useState } from "react";
import { useIconLibrary } from "@/core/media/icon-library";
import { builtinIconNames, Icon } from "../../components/icon";
import { iconCatalog, iconCategories } from "./icon-catalog";
import { Select } from "../../components/ui/select";
import { LibraryIcon } from "../../components/library-icon";
import { Button, TextField } from "../../components/ui/primitives";
import { UploadQueueView } from "../../components/ui/upload-queue";
import { FilePicker } from "../../components/ui/file-picker";
import { useAdminAccount } from "@/core/admin/account-context";
import { can } from "@/core/accounts/permissions";
export interface IconChoice {
  id: string;
  label: string;
  url?: string;
}
/** Identical browsing and upload experience in the library route and menu picker. */
export function IconBrowser({
  value,
  onSelect,
}: {
  value?: string;
  onSelect?: (icon: IconChoice) => void;
}) {
  const t = useT();
  const user = useAdminAccount();
  const [source, setSource] = useState<"builtin" | "uploaded">("builtin");
  const library = useIconLibrary(source === "uploaded");
  const [builtinQuery, setBuiltinQuery] = useState("");
  const [category, setCategory] = useState("");
  const query = source === "builtin" ? builtinQuery : library.query;
  const [selected, setSelected] = useState<IconChoice | null>(null);
  const builtin = builtinIconNames
    .filter((id) => !category || iconCatalog[id][1] === category)
    .map((id) => ({ id, label: t(iconCatalog[id][0]) }))
    .filter(({ id, label }) =>
      `${id} ${iconCatalog[id][0]} ${label}`
        .toLowerCase()
        .includes(builtinQuery.trim().toLowerCase()),
    );
  const items: IconChoice[] = source === "builtin" ? builtin : library.items;
  const choose = (icon: IconChoice) => {
    setSelected(icon);
    onSelect?.(icon);
  };
  return (
    <FileDropZone
      className="admin-icon-browser"
      onFiles={(files) => {
        setSource("uploaded");
        library.upload(files);
      }}
      disabled={!can(user, "media:upload")}
    >
      <div className="admin-library-toolbar">
        <TextField
          type="search"
          aria-label="搜索图标"
          placeholder="搜索名称或标识…"
          value={query}
          onChange={(event) =>
            (source === "builtin" ? setBuiltinQuery : library.setQuery)(
              event.target.value,
            )
          }
        />
        {source === "builtin" && (
          <Select
            label="图标分类"
            name="icon-category"
            value={category}
            onValueChange={setCategory}
            options={[
              { value: "", label: t("全部分类") },
              ...iconCategories.map((value) => ({ value, label: t(value) })),
            ]}
          />
        )}
        <div className="admin-upload-actions">
          <FilePicker
            disabled={!can(user, "media:upload")}
            label="上传图标"
            onFiles={(files) => {
              setSource("uploaded");
              library.upload(files);
            }}
          />
          <span className="admin-upload-hint">
            SVG / PNG / WebP
            <small>
              {library.limits ? (
                <UiText
                  text="支持多选 · 单文件 {max} MiB 内"
                  values={{ max: library.limits.icon_mb }}
                />
              ) : (
                <UiText text="支持多选" />
              )}
            </small>
          </span>
        </div>
      </div>
      <div className="admin-library-tabs" aria-label="图标来源">
        {(
          [
            ["builtin", "内置图标"],
            ["uploaded", "我的上传"],
          ] as const
        ).map(([key, label]) => (
          <Button
            key={key}
            aria-pressed={source === key}
            onClick={() => setSource(key)}
          >
            <UiText text={label} />
            {key === "builtin" ? (
              <span>{builtinIconNames.length}</span>
            ) : source === "uploaded" && !library.loading && !library.error ? (
              <span>{library.total}</span>
            ) : null}
          </Button>
        ))}
      </div>
      {source === "uploaded" && (
        <LibraryFeedback error={library.error} onRetry={library.refresh} />
      )}
      <UploadQueueView
        items={library.uploads}
        queue={library.queue}
        onSelect={onSelect ? choose : undefined}
      />

      {source === "uploaded" &&
      library.loading &&
      !library.error &&
      !items.length ? (
        <LoadingSkeleton
          label="正在读取图标…"
          variant="list"
          className="admin-icon-grid"
        >
          {Array.from({ length: 8 }, (_, index) => (
            <div className="admin-icon-tile" key={index}>
              <SkeletonShape kind="block" style={{ width: 25, height: 25 }} />
              <span style={{ width: "55%" }}>
                <SkeletonShape
                  kind="line"
                  style={{
                    display: "inline-block",
                    width: "100%",
                    verticalAlign: "middle",
                  }}
                />
              </span>
            </div>
          ))}
        </LoadingSkeleton>
      ) : (
        <div
          className="admin-icon-grid"
          aria-busy={source === "uploaded" && library.loading}
        >
          {items.map((icon) => (
            <Button
              key={icon.id}
              className="admin-icon-tile"
              title={icon.label}
              aria-label={t("选择图标 {name}", { name: icon.label })}
              aria-pressed={(value ?? selected?.id) === icon.id}
              onClick={() => choose(icon)}
            >
              <LibraryIcon name={icon.id} url={icon.url} />
              <span>{icon.label}</span>
              {source === "builtin" && <small>{icon.id}</small>}
              {(value ?? selected?.id) === icon.id && (
                <Icon name="check" className="admin-icon-selected" />
              )}
            </Button>
          ))}
        </div>
      )}
      {items.length === 0 &&
        (source === "builtin" || (!library.error && !library.loading)) && (
          <p className="admin-library-empty">
            <UiText
              text={
                query || (source === "builtin" && category)
                  ? "没有匹配的图标"
                  : "上传一个图标，即可在菜单中使用"
              }
            />
          </p>
        )}
      {source === "uploaded" && <LibraryPagination library={library} />}
    </FileDropZone>
  );
}
