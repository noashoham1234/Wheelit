import type { WheelchairQuery } from '@galgalook/shared';
import { ChevronLeft, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useCatalogs, useWheelchairList } from '../../api/hooks.ts';
import { useCan } from '../../auth/useCan.ts';
import { useIsPhone } from '../../lib/device.ts';
import type { WheelchairListItem } from '../../api/types.ts';
import { HeaderAction, PageHeader } from '../../components/PageHeader.tsx';
import { Pagination } from '../../components/Pagination.tsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.tsx';
import { StatusBadge } from '../../components/StatusBadge.tsx';
import { buttonClass, cardClass } from '../../components/ui.ts';
import { ChairTitle } from '../../components/ChairTitle.tsx';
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

/**
 * Selected chair ids. Kept while paging or filtering, so chairs can be picked
 * from several pages; reset when leaving the screen.
 */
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

/** "בחירת כל הכיסאות בעמוד" (computers, in "מצב בחירה"): all chosen → un-choose them all. */
function SelectPageButton({ items, selection }: { items: WheelchairListItem[]; selection: Selection }) {
  const all = items.length > 0 && items.every((i) => selection.selected.has(i.id));
  return (
    <button type="button" className={buttonClass('ghost', 'min-h-11')} onClick={() => selection.setMany(items.map((i) => i.id), !all)}>
      {all ? 'ביטול הבחירה בעמוד' : 'בחירת כל הכיסאות בעמוד'}
    </button>
  );
}

// ---------- Results ----------

/**
 * One list layout for desktop and phone: a large title
 * ("WC-5 – patient – department") and one line of details below it.
 * Optional details (manufacturer, age, armrests, accessories, serial number)
 * appear only on the chair page.
 */
function ResultsList({
  items,
  selection,
  selectable,
  selecting,
  onStart,
}: {
  items: WheelchairListItem[];
  selection: Selection;
  selectable: boolean;
  /** "מצב בחירה": a tap adds / removes the chair instead of opening it. */
  selecting: boolean;
  onStart: (id: string) => void;
}) {
  return (
    <ul className="divide-y divide-navy-100" aria-label="רשימת כיסאות גלגלים">
      {items.map((item) => (
        <ResultRow key={item.id} item={item} selection={selection} selectable={selectable} selecting={selecting} onStart={onStart} />
      ))}
    </ul>
  );
}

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
  selecting: boolean;
  onStart: (id: string) => void;
}) {
  // A long press starts "מצב בחירה" with this chair (no checkboxes, 2026-12-09).
  const longPress = useLongPress(() => onStart(item.id), selectable && !selecting);
  const on = selection.selected.has(item.id);
  const rowClass = "flex min-w-0 flex-1 items-center gap-3 px-3 py-4 text-start hover:bg-navy-50/60 active:bg-navy-50";
  const content = (
    <>
      {selecting ? <SelectedMark selected={on} /> : null}
            <div className="min-w-0 flex-1 space-y-1.5">
              <p className="text-lg font-bold text-navy-950 sm:text-xl">
                <ChairTitle chair={item} />
              </p>
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-navy-700">
                <span>
                  <span className="sr-only">דגם: </span>
                  {item.modelName}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  מידה <span className="ltr-nums">{item.seatSizeLabel}</span>
                </span>
                <span aria-hidden="true">·</span>
                <StatusBadge status={item.status} />
                <span aria-hidden="true">·</span>
                <span>
                  {item.location
                    ? item.location.type === 'department'
                      ? `מחלקה ${item.location.name}`
                      : item.location.name /* storage names already start with "מחסן" */
                    : 'ללא מיקום'}
                </span>
              </p>
            </div>
      {selecting ? null : <ChevronLeft aria-hidden="true" className="size-5 shrink-0 text-navy-400" />}
    </>
  );
  return (
    <li {...longPress} data-selected={selecting ? (on ? 'on' : 'off') : undefined} className={`flex items-stretch [-webkit-touch-callout:none] ${selecting && on ? `${selectedFrame} bg-teal-50/70` : ''}`}>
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
  // Selecting chairs is for printing barcode labels: a checkbox by every chair (after the 4R
  // review, computer and phone); the print bar appears once something is chosen.
  const phone = useIsPhone();
  const selectable = useCan('labels.print');
  const canAddChairs = useCan('chairs.add');
  const [selecting, setSelecting] = useState(false);
  const stopSelecting = () => {
    setSelecting(false);
    selection.clear();
  };

  const catalogs = useCatalogs();
  // Always the newest chair first (no sort choice), without retired chairs (found by their code).
  const list = useWheelchairList({
    ...query,
    sortBy: undefined,
    sortDir: 'desc',
    // "הוצאו משימוש" on the dashboard asks for retired chairs explicitly.
    hideRetired: !query.statuses?.includes('retired'),
  });

  // Built from the LATEST address (not this render's copy): two quick changes in a row
  // (e.g. "ניקוי הכול" and then a location) must not bring back an old filter.
  const update = (patch: Partial<WheelchairQuery>, resetPage = true) => {
    setSearchParams(
      (current) => {
        const next: WheelchairQuery = { ...parseWheelchairQuery(current), ...patch };
        if (resetPage && !('page' in patch)) delete next.page;
        return toSearchParams(next);
      },
      { replace: true },
    );
  };

  const chips = buildFilterChips(query, catalogs.data);
  const clearAll = () => update(CLEAR_ALL_FILTERS);

  return (
    <>
      <PageHeader
        title={SCREENS.wheelchairs.label}
        mainAction={canAddChairs ? <HeaderAction label={SCREENS.addChairs.label} to={SCREENS.addChairs.path} /> : null}
      />

      <section className={`${cardClass} mb-4 space-y-4 p-4`} aria-label="חיפוש וסינון">
        <SearchField
          id="wheelchair-search"
          label="חיפוש"
          placeholder="קוד, שם מטופל/ת או דגם"
          value={query.q}
          onChange={(q) => update({ q })}
        />
        <ChairListFilters query={query} catalogs={catalogs.data} onChange={update} showSizes={!phone} />
      </section>

      {chips.length > 0 ? (
        <section aria-label="סינונים פעילים" className="mb-4 flex flex-wrap items-center gap-2">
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
        {list.isPending ? (
          <LoadingState label="טוען כיסאות…" />
        ) : list.isError ? (
          <ErrorState onRetry={() => void list.refetch()} />
        ) : list.data.total === 0 ? (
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
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-navy-100 px-4 py-1">
              {selectable ? (
                <div className="flex flex-wrap items-center gap-2 py-1">
                  <SelectionModeButton on={selecting} onChange={(on) => (on ? setSelecting(true) : stopSelecting())} purpose="barcodes" />
                  {selecting && !phone ? <SelectPageButton items={list.data.items} selection={selection} /> : null}
                </div>
              ) : (
                <span />
              )}
              <p className="text-sm text-navy-600" aria-live="polite">
                {selection.selected.size > 0 ? chairsChosenLabel(selection.selected.size) : list.data.total === 1 ? 'כיסא אחד' : `${list.data.total} כיסאות`}
              </p>
            </div>
            <ResultsList
              items={list.data.items}
              selection={selection}
              selectable={selectable}
              selecting={selecting}
              onStart={(id) => {
                setSelecting(true);
                selection.setMany([id], true);
              }}
            />
            <div className="border-t border-navy-100 px-4 pb-4">
              <Pagination
                page={list.data.page}
                pageSize={list.data.pageSize}
                total={list.data.total}
                onPageChange={(page) => {
                  update({ page }, false);
                  window.scrollTo({ top: 0 });
                }}
              />
            </div>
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
