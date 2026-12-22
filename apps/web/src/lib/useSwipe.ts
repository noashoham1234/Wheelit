import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';

/**
 * How far (px) a row must be pulled sideways for the swipe to happen on release (2026-12-22: the card
 * follows the finger 1:1; past this point the hint says "לשחרר להדפסה").
 */
export const SWIPE_DISTANCE = 120;
/** The furthest the row moves – room for the whole hint (icon + text) behind it. */
export const SWIPE_MAX = 160;
/** How long (ms) the row slides home after letting go – the only time it is animated. */
export const SWIPE_SETTLE_MS = 200;
/** A short buzz when the threshold is crossed (phones that support it). */
const ARMED_VIBRATION_MS = 15;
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
 * vertical move is left to the page (scrolling). The row follows the pointer 1:1 (up to SWIPE_MAX);
 * NOTHING happens while the pointer is down – letting go past SWIPE_DISTANCE calls that side's action,
 * letting go before it (or after pulling back) only lets the row slide home. Crossing the threshold
 * makes `armed` true (the hint changes) and buzzes once. A side without an action does not move.
 * Spread `handlers` on the row; the patient window stays the accessible alternative.
 */
export function useSwipe(actions: { right?: () => void; left?: () => void }) {
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const decided = useRef<'swipe' | 'scroll' | null>(null);
  /** A swipe just ended: the click the browser may send next is not a tap. */
  const swiped = useRef(false);
  /** Was the row past the threshold at the last move (for the one buzz when crossing it). */
  const wasArmed = useRef(false);
  const [dx, setDx] = useState(0);
  /**
   * Sliding home after letting go. The row is animated ONLY then – never while it follows the pointer
   * (WebKit applied a leftover transition to the first moves, so the row lagged behind the finger).
   */
  const [settling, setSettling] = useState(false);
  const enabled = Boolean(actions.right || actions.left);
  useEffect(() => {
    if (!settling) return;
    const timer = setTimeout(() => setSettling(false), SWIPE_SETTLE_MS + 50);
    return () => clearTimeout(timer);
  }, [settling]);

  const reset = () => {
    start.current = null;
    decided.current = null;
    wasArmed.current = false;
    if (dx !== 0) setSettling(true);
    setDx(0);
  };
  const clamp = (moveX: number) => {
    const min = actions.left ? -SWIPE_MAX : 0;
    const max = actions.right ? SWIPE_MAX : 0;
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
          wasArmed.current = false;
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
          if (decided.current !== 'swipe') return;
          if (settling) setSettling(false);
          const next = clamp(moveX);
          const armed = Math.abs(next) >= SWIPE_DISTANCE;
          if (armed && !wasArmed.current) navigator.vibrate?.(ARMED_VIBRATION_MS);
          wasArmed.current = armed;
          setDx(next);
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

  return {
    handlers,
    /** Which side is being pulled now (null = none). */
    direction: (dx > 0 ? 'right' : dx < 0 ? 'left' : null) as SwipeDirection | null,
    /** 0 … 1: how far towards the threshold (for the hint behind the row). */
    progress: Math.min(1, Math.abs(dx) / SWIPE_DISTANCE),
    /** Past the threshold: letting go now does it. */
    armed: Math.abs(dx) >= SWIPE_DISTANCE,
    /** The row moves exactly with the pointer (1:1). */
    style: dx ? { transform: `translateX(${dx}px)` } : undefined,
    swiping: dx !== 0,
    /** Sliding home now: give the row a short transition (SWIPE_SETTLE_MS). */
    settling,
  };
}
