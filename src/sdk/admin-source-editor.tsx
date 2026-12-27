"use client";

import dynamic from "next/dynamic";
import { AdminLoadingState } from "@/themes/argon/admin/components/loading-state";
import type { BlockEditorProps } from "@/themes/argon/admin/content/plugins/source-block-editor";

const loading = () => <AdminLoadingState label="正在载入源码编辑器…" />;

export const AdminSourceEditor = dynamic(
  () => import("@/themes/argon/admin/components/source-editor"),
  { ssr: false, loading },
);

const LazyHtmlSourceEditor = dynamic(
  () => import("@/themes/argon/admin/content/plugins/html-source"),
  { ssr: false, loading },
);

export function HtmlSourceEditor(props: BlockEditorProps) {
  return <LazyHtmlSourceEditor {...props} />;
}
