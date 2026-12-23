import { Printer } from 'lucide-react';
import { buttonClass } from './ui.ts';

/**
 * The bar at the bottom once something is chosen for printing (the chair list, "הדפסה", a
 * department page). After the "one door" review (2026-12-09): plain white (no blur); line 1 how many
 * are chosen; line 2 "ביטול הבחירה" (light, right) and the print button (dark, left), the same
 * height. It sticks above the phone's bottom bar; being the last thing on the page, the last card can
 * always be scrolled above it.
 */
export function PrintSelectionBar({
  countLabel,
  printLabel,
  onPrint,
  onClear,
}: {
  countLabel: string;
  printLabel: string;
  onPrint: () => void;
  onClear: () => void;
}) {
  return (
    <div data-print-bar className="sticky bottom-20 z-10 mt-4 space-y-2 rounded-xl border border-navy-200 bg-white p-3 shadow-lg lg:bottom-4">
      <p className="font-semibold text-navy-950" aria-live="polite" data-print-count>
        {countLabel}
      </p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={buttonClass('secondary', 'min-h-12 w-full')} onClick={onClear}>
          ביטול הבחירה
        </button>
        <button type="button" className={buttonClass('primary', 'min-h-12 w-full')} onClick={onPrint}>
          <Printer aria-hidden="true" className="size-5" />
          {printLabel}
        </button>
      </div>
    </div>
  );
}

