import { daysSince, daysText, urgencyLabel } from '@galgalook/shared';
import { useId } from 'react';
import { useWaitingRequests } from '../../api/chairRequests.ts';

/**
 * "לאיזו בקשה הכיסא?" (2026-12-17): while adding chairs, the waiting requests of exactly this model +
 * size. A marked request becomes "התקבל" when the chairs are saved and its requester hears about it;
 * nothing is marked by itself. At most one request per chair (`max`). Nothing is shown when nobody
 * waits for such a chair.
 */
export function RequestChoice({
  modelId,
  seatSizeId,
  max,
  value,
  onChange,
  taken = [],
  what,
  error,
}: {
  modelId: string;
  seatSizeId: string;
  /** How many chairs of this model + size are added. */
  max: number;
  value: string[];
  onChange: (ids: string[]) => void;
  /** Requests chosen elsewhere in the same form (another line of the same model + size). */
  taken?: string[];
  /** "TIS · 45X40" – when the choice stands on its own (import from a file). */
  what?: string;
  error?: string;
}) {
  const id = useId();
  const waiting = useWaitingRequests(Boolean(modelId && seatSizeId));
  const items = (waiting.data ?? []).filter((r) => r.modelId === modelId && r.seatSizeId === seatSizeId && !taken.includes(r.id));
  if (items.length === 0) return null;
  const title = `${max > 1 ? 'לאילו בקשות הכיסאות?' : 'לאיזו בקשה הכיסא?'}${what ? ` (${what})` : ''}`;
  return (
    <fieldset className="rounded-lg bg-teal-50 p-3 ring-1 ring-teal-200 ring-inset" data-request-choice aria-describedby={`${id}-hint`} data-invalid={error ? 'true' : undefined}>
      <legend className="sr-only">{title}</legend>
      <p aria-hidden="true" className="font-semibold text-navy-950">
        {title}
      </p>
      <p id={`${id}-hint`} className="text-sm text-navy-700">
        בקשה מסומנת עוברת ל&quot;התקבל&quot;, והודעה נשלחת למי שביקש את הכיסא. אפשר גם בלי לסמן.
      </p>
      <ul className="mt-1 divide-y divide-teal-200">
        {items.map((r) => {
          const checked = value.includes(r.id);
          const full = !checked && value.length >= max;
          return (
            <li key={r.id}>
              <label className={`flex min-h-12 items-start gap-3 py-2 ${full ? 'text-navy-600' : 'cursor-pointer text-navy-900'}`}>
                <input
                  type="checkbox"
                  className="mt-1 size-5 shrink-0 accent-teal-700"
                  checked={checked}
                  disabled={full}
                  onChange={() => onChange(checked ? value.filter((v) => v !== r.id) : [...value, r.id])}
                />
                <span className="min-w-0 font-medium">
                  {r.patientName} · מחלקת {r.departmentName}
                  <span className="block text-sm font-normal text-navy-700">
                    מחכה {daysText(daysSince(r.createdAt))} · דחיפות: {urgencyLabel(r.urgency)}
                    {r.note ? ` · ${r.note}` : ''}
                  </span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      {error ? <p className="text-sm font-medium text-red-700">{error}</p> : null}
    </fieldset>
  );
}
