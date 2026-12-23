import type { WheelchairQuery, WheelchairStatus } from '@galgalook/shared';
import { ChevronLeft, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useCatalogs, useWheelchairListMore } from '../../api/hooks.ts';
import { useCan } from '../../auth/useCan.ts';
import { useIsPhone } from '../../lib/device.ts';
import type { WheelchairListItem } from '../../api/types.ts';
import { AddChairIcon, HeaderAction, PageHeader } from '../../components/PageHeader.tsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.tsx';
import { StatusBadge } from '../../components/StatusBadge.tsx';
import { PrivateTag } from '../../components/ChairTitle.tsx';
import { buttonClass, cardClass } from '../../components/ui.ts';
import { SearchField } from '../../components/SearchField.tsx';
import { buildFilterChips } from '../../lib/activeFilters.ts';
import { CLEAR_ALL_FILTERS, parseWheelchairQuery, toSearchParams } from '../../lib/wheelchairQueryParams.ts';
import { ChairListFilters } from './WheelchairFilters.tsx';
import { PrintSelectionBar } from '../../components/PrintSelectionBar.tsx';
import { SelectedMark, SelectionModeButton } from '../../components/Selection.tsx';
import { chairsChosenLabel, selectedFrame } from '../../lib/selection.ts';
import { useLongPress } from '../../lib/useLongPress.ts';
import { SCREENS } from '../../app/screens.ts';

// ---------- Selection (for printing QR labels) ----------

interface Selection {
  selected: ReadonlySet<string>;
  toggle: (id: string) => void;
  setMany: (ids: string[], on: boolean) => void;
  clear: () => void;
}

/** Selected chair ids. Kept while filtering or showing more; reset when leaving the screen. */
function useSelection(): Selection {
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  return {
    selected,
    toggle: (id) =>
      setSelected((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    setMany: (ids, on) =>
      setSelected((prev) => {
        const next = new Set(prev);
        for (const id of ids) {
          if (on) next.add(id);
          else next.delete(id);
        }
        return next;
      }),
    clear: () => setSelected(new Set()),
  };
}

/** "בחירת כל הכיסאות המוצגים" (computers, in "מצב בחירה"): all chosen → un-choose them all. */
function SelectShownButton({ items, selection }: { items: WheelchairListItem[]; selection: Selection }) {
  const all = items.length > 0 && items.every((i) => selection.selected.has(i.id));
  return (
    <button type="button" className={buttonClass('ghost', 'min-h-10! text-sm!')} onClick={() => selection.setMany(items.map((i) => i.id), !all)}>
      {all ? 'ביטול הבחירה של המוצגים' : 'בחירת כל הכיסאות המוצגים'}
    </button>
  );
}

// ---------- Results ----------

/** The state tags of a row: one tag; an assigned chair in repair shows both "משויך" and "בתיקון". */
function rowStatuses(item: WheelchairListItem): WheelchairStatus[] {
  return item.status === 'in_repair' && item.patient ? ['assigned', 'in_repair'] : [item.status];
}

/** Where the chair is: the storage room, or "[patient] · [department]" (2026-12-22). */
function whereText(item: WheelchairListItem): string {
  if (item.patient) return `${item.patient.displayName} · ${item.patient.departmentName}`;
  if (item.location) return item.location.name;
  return 'אין מיקום';
}

/**
 * One compact row on every device (2026-12-22, like the rest of the app): line 1 "WC-41 · ריקליינר · 45X40" (the code
 * bold), line 2 small and grey – where the chair is; the state as a tag at the end. Optional details (manufacturer, age,
 * armrests, serial number) only on the chair page.
 */
function ResultRow({
  item,
  selection,
  selectable,
  selecting,
  onStart,
}: {
  item: WheelchairListItem;
  selection: Selection;
  selectable: boolean;
  /** "מצב בחירה": a tap adds / removes the chair instead of opening it. */
  selecting: boolean;
  onStart: (id: string) => void;
}) {
  // A long press starts "מצב בחירה" with this chair (no checkboxes, 2026-12-09).
  const longPress = useLongPress(() => onStart(item.id), selectable && !selecting);
  const on = selection.selected.has(item.id);
  const rowClass = 'flex min-h-14 min-w-0 flex-1 items-center gap-3 px-3 py-2 text-start hover:bg-navy-50/60 active:bg-navy-50';
  const content = (
    <>
      {selecting ? <SelectedMark selected={on} /> : null}
      <span className="min-w-0 flex-1 leading-snug">
        <span className="block text-navy-950 [overflow-wrap:normal]" data-chair-line>
          <span className="ltr-nums font-bold">{item.assetCode}</span> · {item.modelName} ·{' '}
          <span className="ltr-nums whitespace-nowrap">{item.seatSizeLabel}</span>
        </span>
        <span className="block text-sm text-navy-600" data-chair-place>
          {whereText(item)}
        </span>
      </span>
      <span className="flex shrink-0 flex-wrap items-center justify-end gap-1" data-chair-tags>
        {item.ownership === 'private' ? <PrivateTag /> : null}
        {rowStatuses(item).map((s) => (
          <StatusBadge key={s} status={s} />
        ))}
      </span>
      {selecting ? null : <ChevronLeft aria-hidden="true" className="size-5 shrink-0 text-navy-400" />}
    </>
  );
  return (
    <li
      {...longPress}
      data-chair-row={item.assetCode}
      data-selected={selecting ? (on ? 'on' : 'off') : undefined}
      className={`flex items-stretch [-webkit-touch-callout:none] ${selecting && on ? `${selectedFrame} bg-teal-50/70` : ''}`}
    >
      {selecting ? (
        <button type="button" aria-pressed={on} aria-label={`בחירת ${item.assetCode}`} onClick={() => selection.toggle(item.id)} className={rowClass}>
          {content}
        </button>
      ) : (
        <Link to={`/wheelchairs/${item.id}`} className={rowClass}>
          {content}
        </Link>
      )}
    </li>
  );
}

// ---------- Page ----------

export function WheelchairListPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const query = useMemo(() => parseWheelchairQuery(searchParams), [searchParams]);
  const selection = useSelection();
  const navigate = useNavigate();
  const phone = useIsPhone();
  const selectable = useCan('labels.print');
  const canAddChairs = useCan('chairs.add');
  const [selecting, setSelecting] = useState(false);
  const stopSelecting = () => {
    setSelecting(false);
    selection.clear();
  };

  const catalogs = useCatalogs();
  // Always the newest chair first (no sort choice), without retired chairs (found by their code); "הצגת עוד" instead
  // of pages (2026-12-22).
  const list = useWheelchairListMore({
    ...query,
    page: undefined,
    pageSize: undefined,
    sortBy: undefined,
    sortDir: 'desc',
    // "הוצאו משימוש" on the dashboard asks for retired chairs explicitly.
    hideRetired: !query.statuses?.includes('retired'),
  });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const total = list.data?.pages[0]?.total ?? 0;

  // Built from the LATEST address (not this render's copy): two quick changes in a row
  // (e.g. "ניקוי הכול" and then a location) must not bring back an old filter.
  const update = (patch: Partial<WheelchairQuery>) => {
    setSearchParams(
      (current) => {
        const next: WheelchairQuery = { ...parseWheelchairQuery(current), ...patch };
        delete next.page;
        return toSearchParams(next);
      },
      { replace: true },
    );
  };

  const chips = buildFilterChips(query, catalogs.data);
  const clearAll = () => update(CLEAR_ALL_FILTERS);
  const countText = total === 1 ? 'כיסא אחד' : `${total} כיסאות`;

  return (
    <>
      <PageHeader
        title={SCREENS.wheelchairs.label}
        mainAction={canAddChairs ? <HeaderAction label={SCREENS.addChairs.label} to={SCREENS.addChairs.path} icon={<AddChairIcon />} /> : null}
      />

      {/* The tools (2026-12-22): no titles (the words are in the field, the names for screen readers). Row 1 the search and,
          on a computer, the printing button; row 2 "זמין / משויך", the sizes (computer) and the count at the end. */}
      <section className="mb-3 space-y-2" aria-label="חיפוש וסינון" data-chair-tools>
        <div className="flex flex-wrap items-center gap-2">
          <SearchField
            id="wheelchair-search"
            label="חיפוש"
            hideLabel
            placeholder={phone ? 'חיפוש קוד, מטופל/ת או דגם' : 'חיפוש קוד, שם מטופל/ת או דגם'}
            value={query.q}
            onChange={(q) => update({ q })}
            className="flex min-w-0 flex-1 basis-60 flex-col"
          />
          {selectable && !phone ? (
            <SelectionModeButton on={selecting} onChange={(on) => (on ? setSelecting(true) : stopSelecting())} purpose="barcodes" className="min-h-10! text-sm!" />
          ) : null}
          {selecting && !phone ? <SelectShownButton items={items} selection={selection} /> : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ChairListFilters query={query} catalogs={catalogs.data} onChange={update} showSizes={!phone} />
          {selectable && phone ? (
            <span className="ms-auto">
              <SelectionModeButton on={selecting} onChange={(on) => (on ? setSelecting(true) : stopSelecting())} purpose="barcodes" className="min-h-10! text-sm!" />
            </span>
          ) : null}
          {phone ? null : (
            <p className="ms-auto text-sm whitespace-nowrap text-navy-600" aria-live="polite" data-chair-count>
              {selection.selected.size > 0 ? chairsChosenLabel(selection.selected.size) : list.data ? countText : ''}
            </p>
          )}
        </div>
      </section>

      {chips.length > 0 ? (
        <section aria-label="סינונים פעילים" className="mb-3 flex flex-wrap items-center gap-2">
          {chips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-teal-300 bg-teal-50 px-3 text-sm font-medium text-teal-900 hover:bg-teal-100"
              aria-label={`הסרת סינון: ${chip.label}`}
              onClick={() => update(chip.remove)}
            >
              {chip.label}
              <X aria-hidden="true" className="size-4" />
            </button>
          ))}
          <button type="button" className={buttonClass('ghost', 'min-h-9 text-sm')} onClick={clearAll}>
            ניקוי הכול
          </button>
        </section>
      ) : null}

      <section className={cardClass} aria-label="תוצאות" aria-busy={list.isFetching}>
        {phone ? (
          <p className="sr-only" aria-live="polite">
            {list.data ? countText : ''}
          </p>
        ) : null}
        {list.isPending ? (
          <LoadingState label="טוען כיסאות…" />
        ) : list.isError ? (
          <ErrorState onRetry={() => void list.refetch()} />
        ) : total === 0 ? (
          <EmptyState
            title="לא נמצאו כיסאות"
            description="נסו לשנות את החיפוש או להסיר חלק מהסינונים."
            action={
              <button type="button" className={buttonClass('secondary')} onClick={clearAll}>
                ניקוי הכול
              </button>
            }
          />
        ) : (
          <div className={list.isPlaceholderData ? 'opacity-60 transition-opacity' : ''}>
            <ul className="divide-y divide-navy-100" aria-label="רשימת כיסאות גלגלים">
              {items.map((item) => (
                <ResultRow
                  key={item.id}
                  item={item}
                  selection={selection}
                  selectable={selectable}
                  selecting={selecting}
                  onStart={(id) => {
                    setSelecting(true);
                    selection.setMany([id], true);
                  }}
                />
              ))}
            </ul>
            {/* "הצגת עוד (N)" instead of "הקודם / הבא" (2026-12-22). */}
            {list.hasNextPage ? (
              <div className="flex justify-center border-t border-navy-100 p-3">
                <button
                  type="button"
                  className={buttonClass('secondary', 'min-h-10! text-sm!')}
                  disabled={list.isFetchingNextPage}
                  onClick={() => void list.fetchNextPage()}
                  data-show-more
                >
                  {list.isFetchingNextPage ? 'טוען…' : `הצגת עוד (${total - items.length})`}
                </button>
              </div>
            ) : null}
          </div>
        )}
      </section>

      {selectable && selection.selected.size > 0 ? (
        <PrintSelectionBar
          countLabel={chairsChosenLabel(selection.selected.size)}
          printLabel="הדפסת ברקוד"
          onPrint={() => navigate(`/labels?chairs=${[...selection.selected].join(',')}`)}
          onClear={stopSelecting}
        />
      ) : null}
    </>
  );
}
