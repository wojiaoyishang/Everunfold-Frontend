import { isContentQueueStatus } from "@/core/workspace/registry";
import { listPage } from "@/core/navigation/list-query";
import { ContentQueue } from "@/themes/argon/admin/workspace/queues";
import type { Metadata } from "next";
import { AdminContent } from "@/themes/argon/admin/pages/content";
export const metadata: Metadata = { title: "内容" };
export default async function ContentPage({
  searchParams,
}: PageProps<"/admin/content">) {
  const { status, page } = await searchParams;
  if (isContentQueueStatus(status)) {
    const current = listPage(page);
    return (
      <ContentQueue
        key={status + "/" + current}
        status={status}
        page={current}
      />
    );
  }
  return <AdminContent />;
}
