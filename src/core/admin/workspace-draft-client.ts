export type WorkspaceStorage = {
  request: (op: string, key: string, value?: unknown) => Promise<unknown>;
  watch: (key: string, listener: () => void) => () => void;
};
export function workspaceStorage(): WorkspaceStorage | undefined {
  return typeof window === "undefined"
    ? undefined
    : (window as Window & { __ewDrafts?: WorkspaceStorage }).__ewDrafts;
}
