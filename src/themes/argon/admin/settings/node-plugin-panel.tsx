"use client";
import { useEffect, useRef } from "react";
import type { NodePluginField } from "@/core/contracts/settings";
export type PluginValues = Record<string, string | boolean>;

/** The opaque frame only edits declared fields. Saving requires a host-owned action. */
export function IsolatedSettingsPanel({
  html,
  fields,
  values,
  onChange,
}: {
  html: string;
  fields: NodePluginField[];
  values: PluginValues;
  onChange: (v: PluginValues) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null),
    port = useRef<MessagePort | null>(null);
  const current = useRef({ values, fields, onChange });
  useEffect(() => {
    current.current = { values, fields, onChange };
    port.current?.postMessage({ type: "settings", values });
  }, [values, fields, onChange]);
  useEffect(() => () => port.current?.close(), []);
  function connect() {
    port.current?.close();
    const channel = new MessageChannel();
    channel.port1.onmessage = ({ data }) => {
      if (data?.type !== "change" || typeof data.key !== "string") return;
      const field = current.current.fields.find((f) => f.key === data.key);
      if (
        !field ||
        (field.kind === "switch"
          ? typeof data.value !== "boolean"
          : typeof data.value !== "string" || data.value.length > 8192)
      )
        return;
      if (current.current.values[data.key] === data.value) return;
      current.current.onChange({
        ...current.current.values,
        [data.key]: data.value,
      });
    };
    port.current = channel.port1;
    frame.current?.contentWindow?.postMessage(
      { type: "everunfold.plugin-settings", fields, values },
      "*",
      [channel.port2],
    );
  }
  const policy =
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'";
  return (
    <iframe
      title="插件设置面板"
      ref={frame}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      onLoad={connect}
      style={{ width: "100%", minHeight: 240, border: 0 }}
      srcDoc={
        '<meta http-equiv="Content-Security-Policy" content="' +
        policy +
        '">' +
        html
      }
    />
  );
}
