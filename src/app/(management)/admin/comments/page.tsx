import { listPage } from "@/core/navigation/list-query";
import { CommentsPage } from "@/themes/argon/admin/comments/page";
import { CommentReviewPage } from "@/themes/argon/admin/comments/review";

export default async function Page({
  searchParams,
}: PageProps<"/admin/comments">) {
  const { comment, action, status, search, page } = await searchParams;
  if (comment === undefined) {
    const query = {
      status: typeof status === "string" ? status : "",
      search: typeof search === "string" ? search.trim().slice(0, 200) : "",
      page: listPage(page),
    };
    return <CommentsPage key={JSON.stringify(query)} {...query} />;
  }
  const id =
    typeof comment === "string" &&
    /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(comment)
      ? comment.toLowerCase()
      : null;
  return (
    <CommentReviewPage
      key={JSON.stringify([id, action])}
      id={id}
      intent={action === "approve" || action === "reject" ? action : undefined}
    />
  );
}
