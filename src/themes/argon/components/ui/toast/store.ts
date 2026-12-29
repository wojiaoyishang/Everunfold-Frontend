import type { ComponentType, ReactNode } from "react";

export type ToastTone = "loading" | "success" | "error" | "info";
export interface ToastAction {
  label: string;
  onClick: () => void;
}
export type ToastIcon = ComponentType<{
  tone: ToastTone;
  progress?: number | null;
}>;
export interface ToastMessage {
  category?: string;
  icon?: ReactNode;
  id: string;
  title: string;
  description?: string;
  details?: ReactNode;
  expandable?: boolean;
  onDismiss?: () => void;
  tone?: ToastTone;
  /** Undefined means no progress track; null means indeterminate. */
  progress?: number | null;
  duration?: number;
  dismissible?: boolean;
  placement?: "top-center";
  countdown?: boolean;
  actions?: ToastAction[];
}
export interface ToastEntry extends ToastMessage {
  closing: boolean;
  version: number;
}
/** One in-memory theme scope; stable IDs update existing notifications rather than stacking duplicates. */
export class ToastStore {
  private entries: ToastEntry[] = [];
  private listeners = new Set<() => void>();
  private icons = new Map<string, Map<symbol, ToastIcon>>();
  /** Scope registrations to this provider. The latest mounted renderer wins. */
  registerIcon = (category: string, icon: ToastIcon) => {
    const key = Symbol(category);
    const stack = this.icons.get(category) ?? new Map<symbol, ToastIcon>();
    this.icons.set(category, stack);
    stack.set(key, icon);
    const refresh = () => {
      if (
        this.entries.some(
          (entry) => (entry.category ?? entry.tone ?? "info") === category,
        )
      ) {
        this.entries = [...this.entries];
        this.emit();
      }
    };
    refresh();
    return () => {
      if (!stack.delete(key)) return;
      if (!stack.size) this.icons.delete(category);
      refresh();
    };
  };
  iconFor(category: string) {
    const stack = this.icons.get(category);
    return stack && [...stack.values()].at(-1);
  }
  snapshot = () => this.entries;
  subscribe = (callback: () => void) => {
    this.listeners.add(callback);
    return () => {
      this.listeners.delete(callback);
    };
  };
  private emit() {
    this.listeners.forEach((callback) => callback());
  }
  show = (message: ToastMessage) => {
    const existing = this.entries.find((item) => item.id === message.id);
    const entry = {
      ...message,
      closing: false,
      version: (existing?.version ?? 0) + 1,
    };
    this.entries = existing
      ? this.entries.map((item) => (item.id === message.id ? entry : item))
      : [...this.entries, entry];
    this.emit();
  };
  dismiss = (id: string) => {
    this.entries.find((item) => item.id === id && !item.closing)?.onDismiss?.();
    this.entries = this.entries.map((item) =>
      item.id === id ? { ...item, closing: true } : item,
    );
    this.emit();
  };
  remove = (id: string) => {
    this.entries = this.entries.filter((item) => item.id !== id);
    this.emit();
  };
}
