import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { buttonClass, type ButtonVariant } from './ui.ts';

/** Open dialogs, newest last: only the top one handles Escape and Tab (a dialog may open another one). */
const openStack: object[] = [];

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * Accessible modal: traps Tab focus, closes on Escape, restores focus on close.
 * Every dialog (after the "one door" review, 2026-12-09): on a phone a sheet that rises from the
 * bottom (a grab line on top, ONE title, the buttons fixed at the bottom); on a computer a window in
 * the middle of the screen. `placement="side"` = the phone's side menu. `placement="panel"` = the same
 * as center, a little wider (the assignment flow).
 */
export function Modal({
  open,
  onClose,
  title,
  children,
  role = 'dialog',
  placement = 'center',
  size = 'md',
  fixedHeight = false,
  titleAttributes,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  role?: 'dialog' | 'alertdialog';
  placement?: 'center' | 'side' | 'panel';
  /** 'lg' for dialogs with lists or choices side by side (computers); phones always use the full width. */
  size?: 'md' | 'lg';
  /**
   * The same height whatever the list inside shows (search results come and go): a picker
   * dialog must not jump (after the 4R review). Never taller than the screen.
   */
  fixedHeight?: boolean;
  /** Extra `data-*` attributes on the title (tests). */
  titleAttributes?: Record<`data-${string}`, string>;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  // The latest onClose, so a parent re-render (new function) does not re-run the focus effect.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const token = {};
    openStack.push(token);
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    const first = panel?.querySelector<HTMLElement>('[data-autofocus]') ?? panel?.querySelector<HTMLElement>(FOCUSABLE);
    first?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (openStack[openStack.length - 1] !== token) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab' || !panel) return;
      const focusables = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (focusables.length === 0) return;
      const firstEl = focusables[0]!;
      const lastEl = focusables[focusables.length - 1]!;
      if (event.shiftKey && document.activeElement === firstEl) {
        event.preventDefault();
        lastEl.focus();
      } else if (!event.shiftKey && document.activeElement === lastEl) {
        event.preventDefault();
        firstEl.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    return () => {
      openStack.splice(openStack.indexOf(token), 1);
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = overflow;
      previouslyFocused?.focus();
    };
  }, [open]);

  if (!open) return null;

  const width = placement === 'panel' ? 'lg:max-w-2xl' : size === 'lg' ? 'lg:max-w-3xl' : 'lg:max-w-md';
  const panelClass =
    placement === 'side'
      ? // The side menu: from the right (RTL start), navy for its full height, scrolls inside.
        'fixed inset-y-0 start-0 flex w-80 max-w-[85vw] flex-col bg-navy-900 shadow-xl'
      : // Phone: a sheet from the bottom. Computer: in the middle. Never taller than the screen; the title
        // and the ModalFooter buttons stay in view, only the ModalBody in between scrolls.
        `fixed inset-x-0 bottom-0 flex max-h-[92dvh] w-full flex-col rounded-t-2xl bg-white shadow-2xl ${fixedHeight ? 'h-[92dvh]' : ''} lg:relative lg:inset-auto lg:max-h-[calc(100dvh-2rem)] lg:rounded-xl lg:shadow-xl ${fixedHeight ? 'lg:h-[min(44rem,calc(100dvh-2rem))]' : ''} ${width}`;
  const sheet = placement !== 'side';

  return createPortal(
    <div className={`fixed inset-0 z-50 ${sheet ? 'lg:flex lg:items-center lg:justify-center lg:p-4' : ''}`}>
      <div aria-hidden="true" className="fixed inset-0 bg-navy-950/50" onClick={onClose} />
      <div
        ref={panelRef}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        className={panelClass}
      >
        {sheet ? <div aria-hidden="true" data-grab-line className="mx-auto mt-2.5 h-1.5 w-12 shrink-0 rounded-full bg-navy-200 lg:hidden" /> : null}
        <h2 id={titleId} {...titleAttributes} className={placement === 'side' ? 'sr-only' : 'shrink-0 px-6 pt-3 pb-2 text-xl font-bold text-navy-950 lg:pt-6'}>
          {title}
        </h2>
        {placement === 'side' ? (
          // The side menu scrolls inside (scroll bar on the right, like the page's).
          <ScrollArea className="min-h-0 flex-1" innerClassName="flex min-h-full flex-col">
            {children}
          </ScrollArea>
        ) : (
          // A dialog without ModalBody still scrolls here as a whole (never cut off).
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-6 pb-6">{children}</div>
        )}
      </div>
    </div>,
    document.body,
  );
}

/**
 * A scrolling box whose scroll bar is on the RIGHT, like the page's (decided
 * 2026-11-29). In a right-to-left page the browser draws an inner scroll bar on
 * the left, so the box itself is left-to-right and its content right-to-left again.
 */
export function ScrollArea({ children, className = '', innerClassName = '' }: { children: ReactNode; className?: string; innerClassName?: string }) {
  return (
    <div dir="ltr" className={`overflow-y-auto overscroll-contain ${className}`}>
      <div dir="rtl" className={innerClassName}>
        {children}
      </div>
    </div>
  );
}

/** The part of a dialog that scrolls when it does not fit (lists, long forms); scroll bar on the right. */
export function ModalBody({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <ScrollArea className="-mx-6 min-h-0 flex-1 px-6 py-1" innerClassName={className}>
      {children}
    </ScrollArea>
  );
}

/** The dialog buttons: always visible at the bottom of the window. */
export function ModalFooter({ children }: { children: ReactNode }) {
  return (
    // Every dialog (2026-12-22): the buttons share the width equally, each on ONE line; first (right) = ביטול / חזרה / סגירה,
    // last (left) = the action.
    <div className="-mx-6 mt-3 flex shrink-0 gap-2 border-t border-navy-100 px-6 pt-4 pb-[env(safe-area-inset-bottom)] [&>*]:min-w-0 [&>*]:flex-1 [&>*]:whitespace-nowrap max-sm:[&>*]:px-2" data-modal-footer>
      {children}
    </div>
  );
}

/** A form that holds a ModalBody and a ModalFooter (so the footer stays at the bottom). */
export const modalFormClass = 'flex min-h-0 flex-1 flex-col';

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel = 'ביטול',
  confirmVariant = 'primary',
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  confirmVariant?: ButtonVariant;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal open={open} onClose={onCancel} title={title} role="alertdialog">
      <ModalBody>
        <div className="text-navy-700">{message}</div>
      </ModalBody>
      <ModalFooter>
        <button type="button" data-autofocus className={buttonClass('secondary')} onClick={onCancel}>
          {cancelLabel}
        </button>
        <button type="button" className={buttonClass(confirmVariant)} onClick={onConfirm}>
          {confirmLabel}
        </button>
      </ModalFooter>
    </Modal>
  );
}
