import { Check, Printer } from 'lucide-react';
import { useIsPhone } from '../lib/device.ts';
import { buttonClass } from './ui.ts';

/**
 * Selection for printing (2026-12-09, after the "one door" review) – no checkboxes. A long press on a
 * card / row, or this button, starts "מצב בחירה"; then a tap adds or removes. On a computer the
 * button says what it is for ("בחירה להדפסת כרטיסים"); on a phone it is short ("הדפסה" / "הדפסת ברקודים") – it is there
 * for screen readers, which cannot long-press.
 */
export function SelectionModeButton({ on, onChange, purpose, className = 'min-h-11' }: { on: boolean; onChange: (on: boolean) => void; purpose: 'labels' | 'barcodes'; className?: string }) {
  const phone = useIsPhone();
  const long = purpose === 'labels' ? 'בחירה להדפסת כרטיסים' : 'בחירה להדפסת ברקודים';
  // A phone (2026-12-22): what it prints, short – "הדפסת ברקודים" / "הדפסה" (was "בחירה").
  const short = purpose === 'labels' ? 'הדפסה' : 'הדפסת ברקודים';
  return (
    <button
      type="button"
      aria-pressed={on}
      data-selection-mode={on ? 'on' : 'off'}
      onClick={() => onChange(!on)}
      className={buttonClass('secondary', `${className} ${on ? 'border-teal-600 bg-teal-50 text-teal-900' : ''}`)}
    >
      {/* A printer – the button is for printing (2026-12-22, was a check box). */}
      <Printer aria-hidden="true" className="size-5 shrink-0" />
      {on ? 'סיום הבחירה' : phone ? short : long}
    </button>
  );
}

/** The small ✓ of a card / row in "מצב בחירה" (an empty ring while not chosen). */
export function SelectedMark({ selected }: { selected: boolean }) {
  return (
    <span
      aria-hidden="true"
      data-selected-mark={selected ? 'on' : 'off'}
      className={`flex size-6 shrink-0 items-center justify-center rounded-full border-2 ${selected ? 'border-teal-700 bg-teal-700 text-white' : 'border-navy-300 bg-white'}`}
    >
      {selected ? <Check className="size-4" /> : null}
    </span>
  );
}

