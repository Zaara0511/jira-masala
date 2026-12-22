import { useSyncExternalStore } from "react";

/**
 * Whether the AI assistant panel is open. Shared between the launcher in the
 * page header and the panel, which are mounted in different places.
 */
let open = false;
const listeners = new Set<() => void>();

export function setAIAssistantOpen(value: boolean) {
  open = value;
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useAIAssistantOpen = () => useSyncExternalStore(subscribe, () => open, () => false);
