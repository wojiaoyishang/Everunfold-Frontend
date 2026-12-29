import { useSyncExternalStore } from "react";
import type { WorkflowQuery } from "@/core/contracts/content-admin";

// A write response commits the content, but the workflow may still be running.
const pending = new Set<string>();
const subscriptions = new Set<() => void>();
function subscribe(listener: () => void) {
  subscriptions.add(listener);
  return () => {
    subscriptions.delete(listener);
  };
}
export function setPublicationPending(key: string, value: boolean) {
  if (pending.has(key) === value) return;
  if (value) pending.add(key);
  else pending.delete(key);
  for (const notify of subscriptions) notify();
}
export function usePublicationPending(id?: string | null) {
  return useSyncExternalStore(
    subscribe,
    () => !!id && pending.has("publication:" + id),
    () => false,
  );
}

export type PublicationEvent = {
  id: string;
  title: string;
  action: string;
  state: "writing" | "committed" | "uncertain" | "inspect";
  query?: WorkflowQuery;
};
const listeners = new Set<(event: PublicationEvent) => void>();
export function observePublications(
  listener: (event: PublicationEvent) => void,
) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function emit(event: PublicationEvent) {
  for (const listener of listeners) listener(event);
}
export function inspectPublication(query: WorkflowQuery, title: string) {
  emit({
    id: "publication:" + query.id,
    title,
    action: "发布记录",
    state: "inspect",
    query,
  });
}
export function startPublication(
  id: string,
  title: string,
  kind: string,
  action: string,
) {
  const key = "publication:" + id;
  const event = { id: key, title, action };
  emit({ ...event, state: "writing" });
  return (result?: { id: string; workflow_id?: string | null }) => {
    if (!result) {
      emit({ ...event, state: "uncertain" });
      return;
    }
    emit({
      ...event,
      state: "committed",
      query: result.workflow_id
        ? {
            id: result.id,
            kind: kind as WorkflowQuery["kind"],
            workflow_id: result.workflow_id,
          }
        : undefined,
    });
  };
}
export async function trackPublication<
  T extends { data: { id: string; workflow_id?: string | null } },
>(
  id: string,
  title: string,
  kind: string,
  action: string,
  send: () => Promise<T>,
) {
  const finish = startPublication(id, title, kind, action);
  try {
    const result = await send();
    finish(result.data);
    return result;
  } catch (e) {
    finish();
    throw e;
  }
}
