import { useRef, useState, type MouseEvent, type PointerEvent } from 'react';

/** How far (px) a row must be pulled sideways to count as a swipe. */
export const SWIPE_DISTANCE = 80;
const MAX_PULL = 140;
/**
 * How far the row itself moves (after the 4R review: the card stays readable). The pointer still has
 * to travel SWIPE_DISTANCE; the row follows at a slower pace, up to this.
 */
export const SWIPE_SHOW = 76;
/**
 * The outer strip of the screen (px) where a swipe never starts: the phone's own "back" gesture lives
 * there (Android: both edges; iPhone: the left edge) – a swipe that starts there belongs to the phone.
 */
export const SWIPE_EDGE = 24;
/**
 * Parts of a row that never start a swipe: fields, and what is dragged on a computer (a chair chip –
 * marked `data-no-swipe`). Buttons and links DO start one (2026-12-22): on a phone the patient card is
 * almost all name button, chair band and main button, so excluding them made swiping impossible.
 * A tap stays a tap: a swipe needs a sideways move, and the click after a swipe is swallowed.
 */
const NO_SWIPE = 'input, select, textarea, [data-no-swipe]';

export type SwipeDirection = 'right' | 'left';

/**
 * Swipe a row sideways. The patient card uses only LEFT = print the name label (user decision
 * 2026-12-22; assigning stays a tap on the patient). Works with a finger and with a mouse. A mostly
 * vertical move is left to the page (scrolling). The row follows the pointer; letting go after
 * SWIPE_DISTANCE calls that side's action. A side without an action does not move. Spread `handlers`
 * on the row; the patient window stays the accessible alternative (keyboard, screen readers).
 */
export function useSwipe(actions: { right?: () => void; left?: () => void }) {
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const decided = useRef<'swipe' | 'scroll' | null>(null);
  /** A swipe just ended: the click the browser may send next is not a tap. */
  const swiped = useRef(false);
  const [dx, setDx] = useState(0);
  const enabled = Boolean(actions.right || actions.left);

  const reset = () => {
    start.current = null;
    decided.current = null;
    setDx(0);
  };
  const clamp = (moveX: number) => {
    const min = actions.left ? -MAX_PULL : 0;
    const max = actions.right ? MAX_PULL : 0;
    return Math.min(max, Math.max(min, moveX));
  };

  const handlers = enabled
    ? {
        onPointerDown: (e: PointerEvent<HTMLElement>) => {
          swiped.current = false;
          if (e.button !== 0 || (e.target as HTMLElement).closest(NO_SWIPE)) return;
          if (e.clientX < SWIPE_EDGE || e.clientX > window.innerWidth - SWIPE_EDGE) return;
          start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
          decided.current = null;
        },
        onPointerMove: (e: PointerEvent<HTMLElement>) => {
          const s = start.current;
          if (!s || s.id !== e.pointerId) return;
          const moveX = e.clientX - s.x;
          const moveY = e.clientY - s.y;
          if (!decided.current) {
            if (Math.abs(moveX) < 8 && Math.abs(moveY) < 8) return;
            const sideways = Math.abs(moveX) > Math.abs(moveY) && clamp(moveX) !== 0;
            decided.current = sideways ? 'swipe' : 'scroll';
            if (decided.current === 'swipe') {
              // The pointer may already be gone (a quick flick): the swipe still works without capture.
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                /* nothing to capture */
              }
            }
          }
          if (decided.current === 'swipe') setDx(clamp(moveX));
        },
        onPointerUp: () => {
          if (decided.current === 'swipe') swiped.current = true;
          const action = decided.current === 'swipe' ? (dx >= SWIPE_DISTANCE ? actions.right : dx <= -SWIPE_DISTANCE ? actions.left : undefined) : undefined;
          reset();
          action?.();
        },
        onPointerCancel: reset,
        // The browser took the pointer away from the ROW (e.g. it started scrolling): never leave it half-moved.
        // Only the row's own capture counts (2026-12-22): on a touch screen the browser first captures the
        // finger on the element it started on (the name, the chair band…); moving the capture to the row makes
        // THAT element lose it, and the event bubbles up here – it used to cancel every touch swipe.
        onLostPointerCapture: (e: PointerEvent<HTMLElement>) => {
          if (e.target === e.currentTarget && start.current) reset();
        },
        // A swipe that started on the name / the chair band / a button is not a tap on it.
        onClickCapture: (e: MouseEvent<HTMLElement>) => {
          if (!swiped.current) return;
          swiped.current = false;
          e.preventDefault();
          e.stopPropagation();
        },
      }
    : {};

  const shown = Math.sign(dx) * Math.min(SWIPE_SHOW, Math.abs(dx) * 0.6);
  return {
    handlers,
    /** Which side is being pulled now (null = none). */
    direction: (dx > 0 ? 'right' : dx < 0 ? 'left' : null) as SwipeDirection | null,
    /** 0 … 1: how far towards a swipe (for the hint behind the row). */
    progress: Math.min(1, Math.abs(dx) / SWIPE_DISTANCE),
    style: dx ? { transform: `translateX(${shown}px)` } : undefined,
    swiping: dx !== 0,
  };
}
