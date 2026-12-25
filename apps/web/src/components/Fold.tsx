import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { cardClass } from './ui.ts';

/** "(3)" / "(אין)" after a fold's title; nothing while the number is not known yet. */
function foldCount(count: number | null | undefined): string {
  if (count == null) return '';
  return count === 0 ? '(אין)' : `(${count})`;
}

/**
 * A closed card that opens with an arrow pointing down (2026-12-22; shared since 2026-12-23): the chair page's
 * "פרטים נוספים" / "היסטוריה" and the patient page's histories. `count` adds "(N)" / "(אין)" after the title.
 * `testId` is a data attribute put on the <details> (e.g. "data-chair-history-section").
 */
export function Fold({
  title,
  count,
  icon,
  note,
  testId,
  onToggle,
  children,
}: {
  title: string;
  count?: number | null;
  icon?: ReactNode;
  /** A short summary after the title on the closed line, after "·" (e.g. "פניות לפיזיותרפיה" – the quarter in short). */
  note?: string | null;
  testId?: string;
  onToggle?: (open: boolean) => void;
  children: ReactNode;
}) {
  const countText = count === undefined ? '' : foldCount(count);
  return (
    <details
      className={`${cardClass} group px-4 py-1 sm:px-5`}
      {...(testId ? { [testId]: '' } : {})}
      onToggle={onToggle ? (e) => onToggle(e.currentTarget.open) : undefined}
    >
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 py-2 text-lg font-bold text-navy-950 [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-2">
          {icon}
          <span>
            {title}
            {countText ? (
              <span className="ms-1.5 text-base font-normal text-navy-600" data-fold-count>
                {countText}
              </span>
            ) : null}
            {note ? (
              <span className="ms-1.5 text-base font-normal text-navy-600" data-fold-note>
                · {note}
              </span>
            ) : null}
          </span>
        </span>
        <ChevronDown aria-hidden="true" className="size-5 shrink-0 text-navy-500 transition-transform group-open:rotate-180" />
      </summary>
      <div className="pt-2 pb-4">{children}</div>
    </details>
  );
}
