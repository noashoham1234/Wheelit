import type { Condition } from '@galgalook/shared';
import { CheckCircle2, Wrench } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { useCatalogs } from '../../api/hooks.ts';
import { PlaceDot } from '../../components/PlaceColor.tsx';
import { inputClass } from '../../components/ui.ts';

/**
 * Big radio "cards" – easy to tap on a phone. One per row (full width) until the
 * window is wide enough for all of them side by side; the text never wraps.
 */
function ChoiceGroup<T extends string>({
  legend,
  name,
  value,
  onChange,
  options,
  error,
  columns,
}: {
  legend: string;
  name: string;
  value: T | null;
  onChange: (value: T) => void;
  options: Array<{ value: T; label: ReactNode; icon?: ReactNode }>;
  error?: string | null;
  /** Tailwind grid columns from the width where the cards fit side by side. */
  columns: string;
}) {
  const errorId = useId();
  return (
    <fieldset aria-describedby={error ? errorId : undefined} data-invalid={error ? 'true' : undefined}>
      <legend className="mb-2 font-medium text-navy-900">
        {legend} <span className="text-red-700" aria-hidden="true">*</span>
      </legend>
      <div className={`grid grid-cols-1 gap-2 ${columns}`}>
        {options.map((o) => (
          <label
            key={o.value}
            data-choice
            className={`flex min-h-12 cursor-pointer items-center gap-2 rounded-lg border-2 px-3 py-2 font-medium whitespace-nowrap ${
              value === o.value ? 'border-teal-700 bg-teal-50 text-navy-950' : 'border-navy-200 bg-white text-navy-800 hover:bg-navy-50'
            }`}
          >
            <input type="radio" name={name} className="size-5 shrink-0 accent-teal-700" checked={value === o.value} onChange={() => onChange(o.value)} />
            {o.icon}
            <span>{o.label}</span>
          </label>
        ))}
      </div>
      {error ? (
        <p id={errorId} className="mt-1.5 text-sm font-medium text-red-700">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

/** "לאיזה מחסן?" – the 3 storage rooms (active storage locations from the catalog). */
export function StorageChoice({
  value,
  onChange,
  error,
  legend = 'לאיזה מחסן הכיסא חוזר?',
}: {
  value: string | null;
  onChange: (id: string) => void;
  error?: string | null;
  legend?: string;
}) {
  const catalogs = useCatalogs();
  const rooms = (catalogs.data?.locations ?? []).filter((l) => l.type === 'storage' && l.active);
  return (
    <ChoiceGroup
      legend={legend}
      name="return-storage"
      value={value}
      onChange={onChange}
      error={error}
      // Three side by side only in a wide window (the "lg" dialog on a computer).
      columns=""
      options={rooms.map((r) => ({ value: r.id, label: r.name, icon: <PlaceDot color={r.color} /> }))}
    />
  );
}

/**
 * The storage rooms as small choices in one row (2026-12-22): the replacement's "החזרה למחסן" / "שליחה לתיקון" and
 * "לאיזה מחסן?" of "הוספת כיסאות". A radio group; the legend is visible or only for screen readers.
 */
export function StorageChips({
  value,
  onChange,
  legend,
  showLegend = false,
  required = false,
  error,
  className = '',
}: {
  value: string | null;
  onChange: (id: string) => void;
  legend: string;
  showLegend?: boolean;
  required?: boolean;
  error?: string | null;
  className?: string;
}) {
  const catalogs = useCatalogs();
  const rooms = (catalogs.data?.locations ?? []).filter((l) => l.type === 'storage' && l.active);
  const errorId = useId();
  return (
    <fieldset className={className} data-invalid={error ? 'true' : undefined} aria-describedby={error ? errorId : undefined}>
      <legend className={showLegend ? 'mb-2 font-medium text-navy-900' : 'sr-only'}>
        {legend}
        {required ? (
          <span className="text-red-700" aria-hidden="true">
            {' '}
            *
          </span>
        ) : null}
      </legend>
      <div role="radiogroup" aria-label={legend} className="flex flex-wrap gap-1.5" data-storage-chips>
        {rooms.map((r) => (
          <button
            key={r.id}
            type="button"
            role="radio"
            aria-checked={value === r.id}
            onClick={() => onChange(r.id)}
            className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3 text-sm font-medium whitespace-nowrap max-sm:px-2.5 ${
              value === r.id ? 'border-navy-900 bg-navy-900 text-white' : 'border-navy-200 bg-white text-navy-900 hover:bg-navy-50'
            }`}
          >
            <PlaceDot color={r.color} className="size-3 max-sm:hidden" />
            {/* A phone: without the repeated word "מחסן" (the question says it), so the three fit in one row; the full name
                stays for screen readers. */}
            {r.name.startsWith('מחסן ') ? (
              <span>
                <span className="max-sm:sr-only">מחסן </span>
                {r.name.slice(5)}
              </span>
            ) : (
              r.name
            )}
          </button>
        ))}
      </div>
      {error ? (
        <p id={errorId} className="mt-1 text-sm font-medium text-red-700">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

/** "מה מצב הכיסא?" – fine (→ available) or needs repair (→ in repair, in that storage room). */
export function ConditionChoice({ value, onChange, error }: { value: Condition | null; onChange: (c: Condition) => void; error?: string | null }) {
  return (
    <ChoiceGroup
      legend="מה מצב הכיסא?"
      name="return-condition"
      value={value}
      onChange={onChange}
      error={error}
      columns="sm:grid-cols-2"
      options={[
        { value: 'ready', label: 'הכיסא תקין', icon: <CheckCircle2 aria-hidden="true" className="size-5 shrink-0 text-teal-700" /> },
        { value: 'in_repair', label: 'צריך תיקון', icon: <Wrench aria-hidden="true" className="size-5 shrink-0 text-amber-700" /> },
      ]}
    />
  );
}

/** Optional note, kept in the chair's and the patient's history. */
export function NoteField({ label, value, onChange, hint }: { label: string; value: string; onChange: (v: string) => void; hint?: string }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-medium text-navy-900">
        {label} <span className="text-sm font-normal text-navy-600">(רשות)</span>
      </label>
      <textarea id={id} rows={2} maxLength={500} className={`${inputClass} py-2`} value={value} onChange={(e) => onChange(e.target.value)} />
      {hint ? <p className="text-sm text-navy-600">{hint}</p> : null}
    </div>
  );
}

/** A server refusal (e.g. someone else took the chair a moment ago), shown in the dialog. */
export function DialogAlert({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" data-invalid="true" tabIndex={-1} className="rounded-lg border border-red-300 bg-red-50 p-3 text-red-900">
      {message}
    </p>
  );
}
