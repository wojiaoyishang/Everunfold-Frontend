import type { PluginActivationContext } from "@/sdk";
import type { ComponentType } from "react";

type BrowserComponents = Record<string, ComponentType<Record<string, unknown>>>;

/** Each activation owns its registrations, including when the module is cached or frozen. */
export function activateBrowserComponents(
  plugin: { id: string; components: readonly string[] },
  entry: {
    default?: BrowserComponents;
    activate?: (context: PluginActivationContext) => void;
  },
) {
  const components = { ...entry.default };
  const cleanup: (() => void)[] = [];
  const dispose = () => {
    for (const callback of cleanup.splice(0)) {
      try {
        callback();
      } catch {
        // Continue unloading the remaining registrations.
      }
    }
  };
  try {
    if (typeof entry.activate === "function")
      entry.activate({
        components: {
          register(name, component) {
            if (!plugin.components.includes(name))
              throw new Error(`${plugin.id}: 插件组件未在清单中声明 (${name})`);
            components[name] = component;
          },
        },
        onDispose: (callback) => cleanup.push(callback),
      });
  } catch (error) {
    dispose();
    throw error;
  }
  return { components, dispose };
}
