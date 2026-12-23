import { formatSeatSize, type WheelchairQuery, type WheelchairStatus } from '@galgalook/shared';
import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Catalogs } from '../../api/types.ts';
import { statusLabels } from '../../i18n/he.ts';

type Update = (patch: Partial<WheelchairQuery>) => void;

/** The only status filters of the chair list (2026-12-02). */
export const LIST_STATUSES = ['available', 'assigned'] as const satisfies readonly WheelchairStatus[];

function toggle<T>(list: T[] | undefined, value: T): T[] | undefined {
  const current = list ?? [];
  const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
  return next.length ? next : undefined;
}

/** A pill-shaped checkbox, used for the status and seat-size choices. */
function ToggleChip({ checked, onChange, children }: { checked: boolean; onChange: () => void; children: ReactNode }) {
  return (
    <label
      className={`relative flex min-h-10 cursor-pointer items-center gap-2 rounded-full border px-3 text-sm whitespace-nowrap has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-teal-500 ${
        checked ? 'border-teal-600 bg-teal-50 font-semibold text-teal-900' : 'border-navy-200 bg-white text-navy-800'
      }`}
    >
      {/* 2026-12-22: no visible square (a pill like the mockup) – the checkbox stays for the keyboard and screen readers;
          chosen = teal, bold and a ✓. */}
      <input type="checkbox" className="absolute inset-0 size-full cursor-pointer opacity-0" checked={checked} onChange={onChange} />
      {checked ? <Check aria-hidden="true" className="size-4 shrink-0" /> : null}
      {children}
    </label>
  );
}

/**
 * The chair-list filters (2026-12-02): "זמין / משויך" and the seat sizes – nothing else.
 * Without a status choice the list shows every chair except retired ones.
 */
export function ChairListFilters({
  query,
  catalogs,
  onChange,
  showSizes = true,
}: {
  query: WheelchairQuery;
  catalogs: Catalogs | undefined;
  onChange: Update;
  /** Phones show only "זמין / משויך" (after the 4R review). */
  showSizes?: boolean;
}) {
  return (
    // One row (2026-12-22): no visible titles – "סטטוס" / "מידה" stay for screen readers.
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <fieldset>
        <legend className="sr-only">סטטוס</legend>
        <div className="flex flex-wrap gap-2">
          {LIST_STATUSES.map((status) => (
            <ToggleChip key={status} checked={query.statuses?.includes(status) ?? false} onChange={() => onChange({ statuses: toggle(query.statuses, status) })}>
              {statusLabels[status]}
            </ToggleChip>
          ))}
        </div>
      </fieldset>
      {showSizes ? (
        <fieldset>
          <legend className="sr-only">מידה</legend>
        <div className="flex flex-wrap gap-2">
          {catalogs?.seatSizes.map((size) => (
            <ToggleChip
              key={size.id}
              checked={query.seatSizeIds?.includes(size.id) ?? false}
              onChange={() => onChange({ seatSizeIds: toggle(query.seatSizeIds, size.id) })}
            >
              <span className="ltr-nums">{formatSeatSize(size)}</span>
            </ToggleChip>
          ))}
        </div>
        </fieldset>
      ) : null}
    </div>
  );
}
