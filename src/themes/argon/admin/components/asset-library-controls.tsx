"use client";

import { UiText } from "@/core/i18n/provider";
import { Button } from "../../components/ui/primitives";
import { AdminPagination } from "./admin-pagination";

export function LibraryFeedback({
  error,
  onRetry,
  role = "status",
}: {
  error: string;
  onRetry: () => void;
  role?: "alert" | "status";
}) {
  if (!error) return null;
  return (
    <div className="admin-library-feedback" role={role}>
      <UiText text={error} />
      <Button className="admin-button" onClick={onRetry}>
        <UiText text="重试" />
      </Button>
    </div>
  );
}

export function LibraryPagination({
  library,
}: {
  library: {
    page: number;
    pages: number;
    loading: boolean;
    setPage: (page: number) => void;
  };
}) {
  if (library.pages <= 1) return null;
  return (
    <AdminPagination
      className="admin-library-pagination"
      page={library.page}
      pages={library.pages}
      disabled={library.loading}
      onChange={library.setPage}
    />
  );
}
