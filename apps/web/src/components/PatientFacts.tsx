import type { PatientListItem, PatientSort } from '@galgalook/shared';
import { ArrowUpDown } from 'lucide-react';
import { useId } from 'react';
import { formatDate } from '../lib/format.ts';

/**
 * A small line that tells two patients with the same name apart (2026-12-07 – the same name may
 * appear twice, even in one department): the current chair ("WC-3 · TIS · 45X40" or "ללא כיסא")
 * and "נוסף/ה ב-DD/MM/YYYY". Used wherever a patient is chosen (search, assign, request, labels).
 */
export function PatientFacts({ patient, className = '' }: { patient: Pick<PatientListItem, 'currentChair' | 'createdAt'>; className?: string }) {
  const chair = patient.currentChair;
  return (
    <span data-patient-facts className={`block text-sm text-navy-600 ${className}`}>
      {chair ? (
        <span className="whitespace-nowrap">
          <span className="ltr-nums">{chair.assetCode}</span> · {chair.modelName} · <span className="ltr-nums">{chair.seatSizeLabel}</span>
        </span>
      ) : (
        <span>ללא כיסא</span>
      )}{' '}
      <span className="whitespace-nowrap">
        · נוסף/ה ב-<span className="ltr-nums">{formatDate(patient.createdAt)}</span>
      </span>
    </span>
  );
}

/** The short words on the sort button. */
const SORT_WORDS: Record<PatientSort, string> = { name: 'א"ב', newest: 'חדשים קודם' };
/** The name for screen readers – it holds the visible word (WCAG 2.5.3). */
const SORT_NAMES: Record<PatientSort, string> = { name: 'לפי א"ב', newest: 'חדשים קודם' };
const OTHER_SORT: Record<PatientSort, PatientSort> = { name: 'newest', newest: 'name' };

/**
 * "מיון" (2026-12-22: one small button instead of a list, everywhere a patient list is sorted): the arrows ↕ and the
 * current order – "א"ב" / "חדשים קודם"; a click switches to the other one. Screen readers: "מיון: לפי א"ב" and what a
 * click does. The choice lives in the screen's state, as before.
 */
export function PatientSortToggle({ value, onChange, className = '' }: { value: PatientSort; onChange: (sort: PatientSort) => void; className?: string }) {
  const hintId = useId();
  const next = OTHER_SORT[value];
  return (
    <>
    <button
      type="button"
      onClick={() => onChange(next)}
      aria-label={`מיון: ${SORT_NAMES[value]}`}
      aria-describedby={hintId}
      data-patient-sort={value}
      className={`inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-navy-200 bg-white px-3 text-sm font-semibold whitespace-nowrap text-navy-900 hover:bg-navy-50 ${className}`}
    >
      <ArrowUpDown aria-hidden="true" className="size-4 text-navy-600" />
      {SORT_WORDS[value]}
    </button>
    {/* What a click does – for screen readers (outside the button, so it never takes room in it). */}
    <span id={hintId} className="sr-only">
      לחיצה: מיון {SORT_NAMES[next]}
    </span>
    </>
  );
}
