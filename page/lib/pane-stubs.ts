// Bundle-local stubs for host pane-context hooks.

export function useIsTabActive(): boolean {
  return true;
}

export function usePaneId(): string | null {
  return null;
}

export function useTabId(): string | null {
  return null;
}

export interface TabProjectContext {
  id: string;
  name: string;
  folderPath: string;
}

export function useTabProject(): TabProjectContext | undefined {
  return undefined;
}

interface PaneActions {
  splitPane: (...args: unknown[]) => void;
  closeTab: (...args: unknown[]) => void;
  closePane: (...args: unknown[]) => void;
  updateTabMeta: (...args: unknown[]) => void;
}

export function usePaneActions(): PaneActions {
  return {
    splitPane: () => {},
    closeTab: () => {},
    closePane: () => {},
    updateTabMeta: () => {},
  };
}
