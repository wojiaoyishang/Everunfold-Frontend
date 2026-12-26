import type {
  DraftDetail,
  PublicationReceipt,
} from "@/core/contracts/content-admin";

type PublishedItem = Pick<DraftDetail, "id" | "type_id" | "published_revision">;

export function receiptTargets(items: readonly PublishedItem[]) {
  return items.flatMap(({ id, type_id, published_revision }) =>
    published_revision && (type_id === "article" || type_id === "shuoshuo")
      ? [{ id, published_revision }]
      : [],
  );
}

export function currentReceipt(
  item: PublishedItem,
  receipts?: readonly PublicationReceipt[],
) {
  return receipts?.find(
    ({ id, published_revision }) =>
      id === item.id && published_revision === item.published_revision,
  );
}

export function receiptStatus(
  receipt: PublicationReceipt | undefined,
  loading: boolean,
) {
  if (!receipt) return loading ? "checking" : "unknown";
  if (!receipt.published) return "private";
  if (!receipt.total) return "empty";
  if (receipt.failed) return "failed";
  if (receipt.not_configured) return "unconfigured";
  if (receipt.applied === receipt.total) return "synced";
  return receipt.pending ? "pending" : "unqueued";
}
