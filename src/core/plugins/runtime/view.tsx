"use client";
import { Component, createElement, useEffect, type ReactNode } from "react";
import { usePluginRuntime } from "./context";
import { publicPluginAvailable } from "./catalog-scope";
import { ExtensionPlaceholder } from "@/themes/argon/components/extension-placeholder";
export class RuntimeBoundary extends Component<
  {
    name: string;
    generation: string;
    children: ReactNode;
    inherited?: ReactNode;
    onReady?: unknown;
  },
  { failed: boolean; generation: string }
> {
  state = { failed: false, generation: "" };
  static getDerivedStateFromProps(
    props: { generation: string },
    state: { generation: string },
  ) {
    // Retry only on a new complete build, keeping compatible component identity during normal updates.
    return props.generation !== state.generation
      ? { generation: props.generation, failed: false }
      : null;
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <>
        <ExtensionPlaceholder name={this.props.name} />
        {this.props.inherited}
        <Ready callback={this.props.onReady} />
      </>
    ) : (
      this.props.children
    );
  }
}
function Ready({ callback }: { callback: unknown }) {
  useEffect(() => {
    if (typeof callback === "function") callback();
  }, [callback]);
  return null;
}
export function RuntimeComponent({
  name,
  ...props
}: { name: string } & Record<string, unknown>) {
  const { catalog, components, loading } = usePluginRuntime();
  const owner = catalog?.plugins.find(
    (plugin) =>
      plugin.components.includes(name) &&
      publicPluginAvailable(catalog, plugin.id),
  );
  const implementation = owner ? components.get(owner.id)?.[name] : undefined;
  const waiting = Boolean(owner && loading && !implementation);
  const callback = props.notifyReady === false ? undefined : props.onReady;
  return (
    <RuntimeBoundary
      key={`${owner?.id ?? "missing"}:${name}`}
      name={name}
      generation={owner?.build ?? "missing"}
      inherited={props.children as ReactNode}
      onReady={props.onReady}
    >
      {implementation ? (
        <>
          {createElement(implementation, props)}
          <Ready callback={callback} />
        </>
      ) : (
        <>
          <ExtensionPlaceholder name={name} loading={waiting} />
          {!waiting && (props.children as ReactNode)}
          {!loading && <Ready callback={props.onReady} />}
        </>
      )}
    </RuntimeBoundary>
  );
}
