import type { ReactNode } from "react";
import { UiText } from "@/core/i18n/provider";
import { Button } from "../../components/ui/primitives";
import { RouteLink } from "../../components/ui/route-link";
import { LoadingRing } from "../../components/ui/loading-ring";
import { Icon } from "../../components/icon";
import { AdminStatusBrand } from "./status-brand";

/** Full-page notices share the same bounded surface within the admin shell. */
export function AdminStatusPanel({
  title,
  description,
  actions,
  loading = false,
  alert = false,
  heading: Heading = "h1",
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  loading?: boolean;
  alert?: boolean;
  heading?: "h1" | "h2";
}) {
  return (
    <section
      className="admin-route-state"
      data-error={alert || undefined}
      role={alert ? "alert" : undefined}
      aria-live={loading ? "polite" : undefined}
    >
      <AdminStatusBrand />
      <Heading>
        <UiText text={title} />
      </Heading>
      {loading && (
        <span
          className="admin-status-indicator admin-route-state-progress"
          aria-hidden="true"
        >
          <LoadingRing size={18} />
        </span>
      )}
      {description &&
        (typeof description === "string" ? (
          <UiText as="p" text={description} />
        ) : (
          <p>{description}</p>
        ))}
      {actions && <div className="admin-route-state-actions">{actions}</div>}
    </section>
  );
}

export function AdminAccessDenied({
  parentOrigin,
}: {
  parentOrigin?: string | null;
}) {
  return (
    <AdminStatusPanel
      title="没有访问此页面的权限"
      description="请联系管理员调整授权，或返回账号中心。"
      actions={
        <RouteLink
          href={parentOrigin ? parentOrigin + "/account" : "/account"}
          target={parentOrigin ? "_blank" : undefined}
          rel={parentOrigin ? "noopener noreferrer" : undefined}
          className="admin-button"
        >
          <UiText text="账号中心" />
        </RouteLink>
      }
    />
  );
}

export function AdminRouteState({
  error = false,
  onRetry,
  notFound = false,
}: {
  error?: boolean;
  onRetry?: () => void;
  notFound?: boolean;
}) {
  return (
    <AdminStatusPanel
      title={
        notFound
          ? "地址未找到"
          : error
            ? "无法完成此页面请求"
            : "正在加载工作区内容"
      }
      description={
        notFound
          ? "请检查后台地址，或返回工作台。"
          : error
            ? "服务暂时没有返回可用结果。已有数据不会被覆盖，可以重新检查连接。"
            : "正在准备页面数据和显示状态，完成后会自动继续。"
      }
      alert={error}
      loading={!error && !notFound}
      actions={
        <>
          {error && onRetry && (
            <Button
              className="admin-button admin-button-primary"
              onClick={onRetry}
            >
              <Icon name="refresh" />
              <UiText text="重新检查" />
            </Button>
          )}
          <RouteLink href="/admin" className="admin-button">
            <Icon name="grid" />
            <UiText text="返回工作台" />
          </RouteLink>
        </>
      }
    />
  );
}
