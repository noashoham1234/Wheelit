import { PATIENT_SORT_LABELS, PATIENT_SORTS, type PatientListItem, type PatientSort } from '@galgalook/shared';
import { useId } from 'react';
import { useIsPhone } from '../lib/device.ts';
import { formatDate } from '../lib/format.ts';
import { inputClass } from './ui.ts';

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

const COMPACT_SORT_LABELS: Record<PatientSort, string> = { name: 'א"ב', newest: 'חדשים קודם' };

/** "מיון": by name (default) or the newest first. */
export function PatientSortSelect({
  value,
  onChange,
  className = '',
  compact = false,
}: {
  value: PatientSort;
  onChange: (sort: PatientSort) => void;
  className?: string;
  /** Small, its title only for screen readers (the department page toolbar, 2026-12-22). */
  compact?: boolean;
}) {
  const id = useId();
  const phone = useIsPhone();
  // The toolbar's short words (2026-12-22, as in the mockup): a phone "א"ב", a computer "מיון: א"ב".
  const label = (sort: PatientSort) => (!compact ? PATIENT_SORT_LABELS[sort] : `${phone ? '' : 'מיון: '}${COMPACT_SORT_LABELS[sort]}`);
  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className={compact ? 'sr-only' : 'font-medium text-navy-900'}>
        מיון
      </label>
      {/* A plain list (user, 2026-12-10): the side-by-side buttons broke words on a phone. */}
      <select id={id} className={compact ? `${inputClass} min-h-10! ps-2 pe-7 text-sm!` : inputClass} value={value} onChange={(e) => onChange(e.target.value as PatientSort)} data-patient-sort>
        {PATIENT_SORTS.map((s) => (
          <option key={s} value={s}>
            {label(s)}
          </option>
        ))}
      </select>
    </div>
  );
}
