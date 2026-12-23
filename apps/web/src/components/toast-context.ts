/**
 * A button inside a message (review 2026-12-09): "button" = dark, "secondary" = light with a border
 * (e.g. "ביטול"), "link" = a small link. The icon says what happens: print, open (a new tab), undo,
 * or none.
 */
export interface ToastAction {
  label: string;
  onClick: () => void;
  variant?: 'link' | 'button' | 'secondary';
  icon?: 'print' | 'open' | 'undo';
}

import { createContext, useContext } from 'react';

export type ToastKind = 'success' | 'error' | 'info';

export interface ToastOptions {
  /** A second line in the same message (e.g. the name-label reminder after "הכיסא שויך"). */
  details?: string;
  /** One action inside the message: a small link ("הכרטיס אבד?") or a button ("הדפסת כרטיס שם"). */
  action?: ToastAction;
  /** How long a success / info message stays (default 5 s). Errors stay until closed. */
  durationMs?: number;
}

export interface ToastApi {
  show: (message: string, kind?: ToastKind, options?: ToastOptions) => void;
}

export const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}
