import type { DraftDetail } from "@/core/contracts/content-admin";
import { adminDateTime } from "@/core/date-time";
import { UiText } from "@/core/i18n/provider";
import { RouteLink } from "../../components/ui/route-link";
import { can } from "@/core/accounts/permissions";
import { useAdminAccount } from "@/core/admin/account-context";

export function ContentEditorStatus({
  detail,
}: {
  detail: DraftDetail | null;
}) {
  const actor = useAdminAccount();
  return (
    <div className="admin-settings-hint" role="status">
      {detail ? (
        <>
          <UiText text="最近保存" />{" "}
          <time dateTime={detail.updated_at}>
            {adminDateTime(detail.updated_at)}
          </time>
          {" · "}
          <UiText text={detail.published_revision ? "已发布" : "尚未发布"} />
          {detail.published_revision && can(actor, "settings:read") ? (
            <>
              {" · "}
              <RouteLink href="/admin/settings/nodes">
                <UiText text="查看前端节点状态" />
              </RouteLink>
            </>
          ) : null}
        </>
      ) : (
        <UiText text="尚未创建草稿" />
      )}
    </div>
  );
}
