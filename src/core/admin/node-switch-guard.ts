"use client";
import { useEffect } from "react";

type Guard = { dirty: boolean; busy: boolean };
const eventName = "everunfold:before-node-switch";
export function useNodeSwitchGuard(dirty: boolean, busy = false) {
  useEffect(() => {
    if (!dirty && !busy) return;
    const listener = (event: Event) => {
      const state = (event as CustomEvent<Guard>).detail;
      state.dirty ||= dirty;
      state.busy ||= busy;
    };
    window.addEventListener(eventName, listener);
    window.dispatchEvent(new Event("everunfold:guard-changed"));
    return () => {
      window.removeEventListener(eventName, listener);
      window.dispatchEvent(new Event("everunfold:guard-changed"));
    };
  }, [dirty, busy]);
}

export function nodeSwitchGuard(): Guard {
  const state = { dirty: false, busy: false };
  window.dispatchEvent(new CustomEvent(eventName, { detail: state }));
  return state;
}
