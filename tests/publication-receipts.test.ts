import assert from "node:assert/strict";
import test from "node:test";
import type { PublicationReceipt } from "../src/core/contracts/content-admin";
import {
  currentReceipt,
  receiptStatus,
  receiptTargets,
} from "../src/core/content-management/publication-receipts";

const saved = { id: "item", type_id: "article", published_revision: 5 };
const accepted: PublicationReceipt = {
  id: saved.id,
  published_revision: 5,
  published: true,
  total: 2,
  applied: 2,
  failed: 0,
  pending: 0,
  not_configured: 0,
};

test("publication checks follow the public revision, never another item or a stale success", () => {
  assert.deepEqual(
    receiptTargets([
      saved,
      { id: "note", type_id: "shuoshuo", published_revision: 2 },
      { id: "draft", type_id: "article", published_revision: null },
    ]),
    [
      { id: "item", published_revision: 5 },
      { id: "note", published_revision: 2 },
    ],
  );
  const updated = { ...saved, published_revision: 6 };
  const stale = currentReceipt(updated, [
    accepted,
    { ...accepted, id: "other", published_revision: 6 },
  ]);
  assert.equal(receiptStatus(stale, true), "checking");
  assert.equal(receiptStatus(stale, false), "unknown");
  assert.equal(
    receiptStatus(currentReceipt(saved, [accepted]), false),
    "synced",
  );
});

test("no receivers, failed delivery and partial progress remain distinct", () => {
  assert.equal(
    receiptStatus({ ...accepted, total: 0, applied: 0 }, false),
    "empty",
  );
  const delayed = { ...accepted, applied: 1 };
  assert.equal(receiptStatus({ ...delayed, pending: 1 }, false), "pending");
  assert.equal(receiptStatus({ ...delayed, failed: 1 }, false), "failed");
  assert.equal(
    receiptStatus({ ...delayed, not_configured: 1 }, false),
    "unconfigured",
  );
  assert.equal(
    receiptStatus({ ...delayed, published: false }, false),
    "private",
  );
});
