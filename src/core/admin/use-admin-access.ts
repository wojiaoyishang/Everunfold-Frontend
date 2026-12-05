"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  clearRecovery,
  noServerRecovery,
  recoverySnapshot,
  recoveryForPage,
  subscribeRecovery,
} from "@/core/collaboration/recovery";
import { usePathname } from "next/navigation";
import { useDocumentAwareRouter } from "@/core/navigation/document-mode";
import { useSession } from "@/core/auth/use-session";
import { authFailureMessage, checkedSession } from "@/core/auth/session";
import { clearAdminEntryTab } from "./entry-preference";
import { workspacePath } from "./workspace-path";
import { loginReturnPath } from "@/core/auth/routes";
import { RequestError } from "@/core/http/request";
import { logout } from "@/core/contracts/auth";
import { clearRecentTaskIds } from "@/core/tasks/recent-task";
import { announceSessionChange } from "@/core/auth/session-events";

/** One authenticated session owner for the persistent private workspace. */
export function useAdminAccess(baseUrl: string, delegated = false) {
  const router = useDocumentAwareRouter();
  const pathname = usePathname();
  const { state, check, fail } = useSession(baseUrl, true);
  const cachedRecovery = useSyncExternalStore(
    subscribeRecovery,
    recoverySnapshot,
    noServerRecovery,
  );
  const recovery =
    state.phase === "failed"
      ? recoveryForPage(cachedRecovery, pathname, state.previous?.user?.id)
      : null;
  const [leaving, setLeaving] = useState(false);
  const [message, setMessage] = useState("");
  const action = useRef<AbortController | null>(null);
  useEffect(() => () => action.current?.abort(), []);
  useEffect(() => {
    if (
      !leaving &&
      !delegated &&
      state.phase === "failed" &&
      state.error instanceof RequestError &&
      state.error.code === 40363
    )
      router.replace("/account");
  }, [delegated, leaving, state, router]);
  const signedOut =
    state.phase === "failed" &&
    state.error instanceof RequestError &&
    state.error.status === 401;
  useEffect(() => {
    if (!signedOut || recovery || delegated || leaving) return;
    clearRecentTaskIds(baseUrl);
    const destination =
      loginReturnPath(
        workspacePath(
          `${pathname}${window.location.search}${window.location.hash}`,
        ) ?? undefined,
      ) ?? "/admin";
    router.replace(`/login?next=${encodeURIComponent(destination)}`);
  }, [signedOut, pathname, router, recovery, baseUrl, delegated, leaving]);
  const previousPath = useRef(pathname);
  useEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    if (cachedRecovery?.path !== pathname) clearRecovery();
    void check(true);
  }, [pathname, check, cachedRecovery?.path]);

  async function signOut() {
    if (action.current || state.phase !== "ready") return;
    const controller = new AbortController();
    action.current = controller;
    setLeaving(true);
    try {
      const response = await logout(baseUrl, state.session.csrf_token, {
        signal: controller.signal,
      });
      const session = checkedSession(response.data);
      if (session.authenticated || session.user !== null)
        throw new RequestError("invalid");
      clearRecovery();
      if (!delegated) clearAdminEntryTab();
      clearRecentTaskIds(baseUrl, state.session.user?.id);
      if (!controller.signal.aborted) {
        announceSessionChange(baseUrl, true);
        router.replace("/login");
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        fail(error);
        setMessage(authFailureMessage(error, "logout"));
        setLeaving(false);
      }
    } finally {
      if (action.current === controller) action.current = null;
    }
  }
  // A lost delegation can be renewed by the parent while the editor stays mounted.
  // Revoking the underlying account, role or pairing always drops the confirmed view.
  const expiredDelegation =
    delegated &&
    state.phase === "failed" &&
    state.error instanceof RequestError &&
    state.error.code === 40128;
  const session =
    state.phase === "ready"
      ? state.session
      : expiredDelegation
        ? state.previous
        : null;
  return {
    recheck: check,
    unavailable: state.phase === "failed",
    recovery,
    csrfToken: session?.csrf_token ?? "",
    user: !leaving ? (session?.user ?? null) : null,
    error:
      !signedOut && state.phase === "failed"
        ? message || authFailureMessage(state.error, "session")
        : "",
    status: leaving
      ? "正在退出登录"
      : signedOut
        ? delegated
          ? "请重新连接工作区"
          : "正在前往登录"
        : "正在确认登录状态",
    retry: () => {
      setMessage("");
      void check();
    },
    signOut,
  };
}
