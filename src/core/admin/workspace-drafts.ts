import { openLocalDocument } from "@/core/collaboration/local-store";
import {
  deleteLocalBranch,
  listLocalBranches,
  writeLocalBranch,
} from "@/core/collaboration/branches";

export function workspaceDraftBroker(identity: string) {
  const namespace = ":workspace:" + identity;
  const ports = new Set<MessagePort>();
  const documents = new Map<string, ReturnType<typeof openLocalDocument>>();
  function connect(port: MessagePort) {
    ports.add(port);
    port.onmessage = async ({ data }) => {
      if (
        !data ||
        !Number.isSafeInteger(data.id) ||
        typeof data.key !== "string" ||
        data.key.length > 2048
      )
        return;
      const { id, op, key, value } = data;
      try {
        let result: unknown;
        if (op === "media-uploads" && (key === "editor" || key === "admin")) {
          // The opaque workspace cannot access the entry tab's sessionStorage.
          // Expose just its own upload checkpoints, never arbitrary storage keys.
          const bucket = "everunfold.media-uploads" + namespace + ":" + key;
          if (value === undefined) result = sessionStorage.getItem(bucket);
          else if (typeof value === "string" && value.length <= 256 * 1024) {
            if (value) sessionStorage.setItem(bucket, value);
            else sessionStorage.removeItem(bucket);
          } else throw new Error();
        } else if (op === "branch-list")
          result = await listLocalBranches(key, namespace);
        else if (
          op === "branch-write" &&
          value?.scope === key &&
          typeof value.id === "string"
        )
          await writeLocalBranch(value, namespace);
        else if (op === "branch-delete" && typeof value === "string")
          await deleteLocalBranch(key, value, namespace);
        else if (["read", "write", "clear"].includes(op)) {
          let pending = documents.get(key);
          if (!pending) {
            if (documents.size >= 128) throw new Error();
            pending = openLocalDocument(key, namespace);
            documents.set(key, pending);
            void pending.then(
              (doc) =>
                doc.watch(() => {
                  for (const p of ports) p.postMessage({ changed: key });
                }),
              () => documents.delete(key),
            );
          }
          const doc = await pending;
          if (op === "read") result = await doc.read();
          else if (op === "clear") await doc.clear();
          else await doc.write(value);
        } else throw new Error();
        port.postMessage({ id, result });
      } catch {
        port.postMessage({ id, error: true });
      }
    };
  }
  return {
    connect,
    disconnect: (port: MessagePort) => {
      ports.delete(port);
      port.close();
    },
    close: () => {
      for (const p of ports) p.close();
      ports.clear();
      for (const doc of documents.values())
        void doc.then(
          (d) => d.close(),
          () => {},
        );
      documents.clear();
    },
  };
}
