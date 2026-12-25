import { PenLine, QrCode, UserRound } from 'lucide-react';
import { sortPatients, type PatientListItem, type PatientSort } from '@galgalook/shared';
import { useState, type ReactNode } from 'react';
import { PatientSortToggle } from '../../components/PatientFacts.tsx';
import { useIsPhone } from '../../lib/device.ts';
import { useCatalogs, useWheelchairList } from '../../api/hooks.ts';
import { usePatients } from '../../api/patients.ts';
import { SearchField } from '../../components/SearchField.tsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.tsx';
import { buttonClass, cardClass } from '../../components/ui.ts';
import { ManualLabelDialog } from './ManualLabelDialog.tsx';
import type { ManualLabel } from '../../labels/manualLabels.ts';
import { PrintSelectionBar } from '../../components/PrintSelectionBar.tsx';
import { formatDate } from '../../lib/format.ts';
import { chairWhereText } from '../../lib/chairWhere.ts';

type ManualAdd = (label: Omit<ManualLabel, 'key'>, patientIds: string[]) => void;

const checkbox = 'size-5 shrink-0 accent-teal-700';
/** The small tool buttons of this screen (the same size as "מיון"). */
const smallTool = 'min-h-10! px-3! text-sm! shrink-0 whitespace-nowrap';
/** One compact row of the lists (2026-12-23): chosen = light turquoise. */
const rowClass = (on: boolean) =>
  `flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2 text-navy-900 ${on ? 'bg-teal-50' : 'hover:bg-navy-50/60'}`;
/** Line 2 of a row – small and grey. */
const line2 = 'block text-sm text-navy-600';

function toggle(set: ReadonlySet<string>, id: string, on: boolean): Set<string> {
  const next = new Set(set);
  if (on) next.add(id);
  else next.delete(id);
  return next;
}

/** Names that appear more than once in the list – only those rows show "נוסף/ה ב-…" (2026-12-23). */
function repeatedNames(list: readonly PatientListItem[]): Set<string> {
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const p of list) {
    if (seen.has(p.displayName)) twice.add(p.displayName);
    seen.add(p.displayName);
  }
  return twice;
}

/**
 * "כרטיסי שם" (screens group 6, 2026-12-23): one toolbar – the search (no visible title), "מיון" and a small
 * "כרטיס ידני" ("ידני" on a phone); the departments as buttons (a phone: one row that scrolls sideways); compact rows –
 * "[name] · [department]" and under it the chair or "אין כיסא" ("נוסף/ה ב-…" only when the same name is in the list
 * twice); a chosen row is light turquoise. The print bar appears at the bottom once someone is chosen.
 */
function PickPatients({ onDone, onManual }: { onDone: (ids: string[]) => void; onManual: ManualAdd }) {
  // "כרטיס ידני" opens right here (2026-12-08): "ביטול" stays on this list with the choice kept; adding
  // a label goes to printing together with the patients chosen so far.
  const [manualOpen, setManualOpen] = useState(false);
  const phone = useIsPhone();
  const catalogs = useCatalogs();
  const [departmentId, setDepartmentId] = useState('');
  const [q, setQ] = useState<string | undefined>(undefined);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const patients = usePatients({ q, departmentId: departmentId || undefined, status: 'active' });
  const [sort, setSort] = useState<PatientSort>('name');
  const list = sortPatients(patients.data ?? [], sort);
  const twice = repeatedNames(list);
  const allOn = list.length > 0 && list.every((p) => selected.has(p.id));
  const departments = catalogs.data?.departments ?? [];
  const chip = (id: string, name: string) => (
    <button
      key={id || 'all'}
      type="button"
      aria-pressed={departmentId === id}
      onClick={() => setDepartmentId(id)}
      className={`min-h-10 shrink-0 rounded-full border px-4 whitespace-nowrap ${departmentId === id ? 'border-teal-600 bg-teal-50 font-semibold text-teal-900' : 'border-navy-200 bg-white text-navy-800 hover:bg-navy-50'}`}
    >
      {name}
    </button>
  );
  return (
    <>
      {manualOpen ? <ManualLabelDialog onAdd={(label) => onManual(label, [...selected])} onClose={() => setManualOpen(false)} /> : null}
      <section className="space-y-3" aria-label="בחירת מטופלים">
        <div className="flex items-center gap-2" data-labels-tools>
          <SearchField
            label="חיפוש מטופל/ת לפי שם"
            hideLabel
            // A phone: the field shares its row with two buttons – the short text fits (the name stays whole).
            placeholder={phone ? 'חיפוש שם' : 'חיפוש מטופל/ת לפי שם'}
            value={q}
            onChange={setQ}
            className="flex min-w-0 flex-1 flex-col lg:max-w-md"
          />
          <PatientSortToggle value={sort} onChange={setSort} />
          <button
            type="button"
            className={buttonClass('secondary', `${smallTool} gap-1.5! font-semibold`)}
            aria-label="כרטיס ידני"
            onClick={() => setManualOpen(true)}
            data-manual-start
          >
            <PenLine aria-hidden="true" className="size-4 text-navy-600" />
            {phone ? 'ידני' : 'כרטיס ידני'}
          </button>
        </div>
        {/* A phone: one row that scrolls sideways (never several rows of departments). */}
        <div role="group" aria-label="מחלקה" data-labels-departments className={`flex gap-2 ${phone ? '-mx-1 flex-nowrap overflow-x-auto px-1 pb-1' : 'flex-wrap'}`}>
          {chip('', 'כל המחלקות')}
          {departments.map((d) => chip(d.id, d.name))}
        </div>
        {patients.isPending ? (
          <LoadingState label="טוען מטופלים…" />
        ) : patients.isError ? (
          <ErrorState onRetry={() => void patients.refetch()} />
        ) : list.length === 0 ? (
          <EmptyState title={q ? 'לא נמצאו מטופלים' : 'אין מטופלים במחלקה'} />
        ) : (
          <>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 px-1 font-medium text-navy-900">
              <input
                type="checkbox"
                className={checkbox}
                checked={allOn}
                onChange={(e) => setSelected((s) => list.reduce((acc, p) => toggle(acc, p.id, e.target.checked), new Set(s)))}
                data-labels-select-all
              />
              {departmentId ? 'בחירת כל המטופלים במחלקה' : 'בחירת כל המטופלים ברשימה'} <span className="ltr-nums">({list.length})</span>
            </label>
            <ul className={`${cardClass} divide-y divide-navy-100 overflow-hidden`} aria-label="מטופלים">
              {list.map((p) => {
                const on = selected.has(p.id);
                const chair = p.currentChair;
                return (
                  <li key={p.id}>
                    <label className={rowClass(on)} data-label-patient={p.displayName} data-selected={on ? 'on' : 'off'}>
                      <input type="checkbox" className={checkbox} aria-label={`${p.displayName} · ${p.departmentName}`} checked={on} onChange={(e) => setSelected((s) => toggle(s, p.id, e.target.checked))} />
                      <span className="min-w-0 flex-1 leading-snug">
                        <span className="block" data-patient-line>
                          <span className="font-bold">{p.displayName}</span> · {p.departmentName}
                        </span>
                        <span className={line2} data-patient-facts>
                          {chair ? (
                            <>
                              <span className="ltr-nums">{chair.assetCode}</span> · {chair.modelName} ·{' '}
                              <span className="ltr-nums whitespace-nowrap">{chair.seatSizeLabel}</span>
                            </>
                          ) : (
                            'אין כיסא'
                          )}
                          {twice.has(p.displayName) ? (
                            <span className="whitespace-nowrap" data-patient-added>
                              {' '}
                              · נוסף/ה ב-<span className="ltr-nums">{formatDate(p.createdAt)}</span>
                            </span>
                          ) : null}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>
      {selected.size > 0 ? (
        <PrintSelectionBar
          countLabel={selected.size === 1 ? 'נבחר/ה מטופל/ת אחד/ת' : `נבחרו ${selected.size} מטופלים`}
          printLabel="הדפסת שם"
          onPrint={() => onDone([...selected])}
          onClear={() => setSelected(new Set())}
        />
      ) : null}
    </>
  );
}

/**
 * "ברקודים לכיסאות": search and choose chairs (several together; the choice stays while searching). The same compact rows
 * as the chair list (2026-12-23): "WC-1 · כס״ג רגיל · 45X45" (the code bold), under it the storage room or the patient.
 */
function PickChairs({ onDone }: { onDone: (ids: string[]) => void }) {
  const [q, setQ] = useState<string | undefined>(undefined);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const chairs = useWheelchairList({ q, sortDir: 'desc', hideRetired: true, pageSize: 30 });
  return (
    <>
      <section className="space-y-3" aria-label="בחירת כיסאות">
        <div className="flex items-center gap-2" data-labels-tools>
          <SearchField label="חיפוש כיסא" hideLabel placeholder="חיפוש קוד, שם מטופל/ת או דגם" value={q} onChange={setQ} className="flex min-w-0 flex-1 flex-col lg:max-w-md" />
        </div>
        {chairs.isPending ? (
          <LoadingState label="טוען כיסאות…" />
        ) : chairs.isError ? (
          <ErrorState onRetry={() => void chairs.refetch()} />
        ) : chairs.data.items.length === 0 ? (
          <EmptyState title="לא נמצאו כיסאות" />
        ) : (
          <ul className={`${cardClass} divide-y divide-navy-100 overflow-hidden`} aria-label="כיסאות">
            {chairs.data.items.map((c) => {
              const on = selected.has(c.id);
              return (
                <li key={c.id}>
                  <label className={rowClass(on)} data-selected={on ? 'on' : 'off'}>
                    <input
                      type="checkbox"
                      className={checkbox}
                      aria-label={`בחירת ${c.assetCode}`}
                      checked={on}
                      onChange={(e) => setSelected((s) => toggle(s, c.id, e.target.checked))}
                    />
                    {/* Only to choose – the barcode label itself has no patient details. */}
                    <span className="min-w-0 flex-1 leading-snug" data-label-chair={c.assetCode}>
                      <span className="block" data-chair-line>
                        <span className="ltr-nums font-bold">{c.assetCode}</span> · {c.modelName} ·{' '}
                        <span className="ltr-nums whitespace-nowrap">{c.seatSizeLabel}</span>
                      </span>
                      <span className={line2} data-chair-place>
                        {chairWhereText(c)}
                      </span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      {selected.size > 0 ? (
        <PrintSelectionBar
          countLabel={selected.size === 1 ? 'נבחר כיסא אחד' : `נבחרו ${selected.size} כיסאות`}
          printLabel="הדפסת ברקוד"
          onPrint={() => onDone([...selected])}
          onClear={() => setSelected(new Set())}
        />
      ) : null}
    </>
  );
}

/**
 * One of the two start buttons; the chosen one stays marked (`aria-pressed`). A phone (2026-12-23): smaller, without the
 * explanation line, so the list starts higher.
 */
function StartButton({ icon, title, hint, chosen, onClick }: { icon: ReactNode; title: string; hint: string; chosen: boolean; onClick: () => void }) {
  const phone = useIsPhone();
  return (
    <button
      type="button"
      aria-pressed={chosen}
      onClick={onClick}
      data-start-kind={title}
      className={`${cardClass} flex items-center text-start hover:shadow-md ${phone ? 'min-h-14 gap-2 p-2.5' : 'min-h-28 gap-4 p-5'} ${chosen ? 'bg-teal-50/60 ring-2 ring-teal-600' : ''}`}
    >
      {icon}
      <span className="min-w-0">
        <span className={`block font-bold leading-tight text-navy-950 ${phone ? 'text-base' : 'text-xl'}`}>{title}</span>
        {phone ? null : <span className="block text-navy-700">{hint}</span>}
      </span>
    </button>
  );
}

/**
 * The start of "הדפסה" (4R-f; screens group 6, 2026-12-23 – one layout on every device): the two buttons "כרטיסי שם"
 * (patients) and "ברקודים לכיסאות" (chairs) stay on top; the chosen one is marked and its list opens right under them; the
 * other one switches the list. "הדפסת שם" / "הדפסת ברקוד" puts the choice in the address (?patients=… / ?chairs=…) and the
 * print screen takes over.
 */
export function LabelsStart({
  onPatients,
  onChairs,
  onManual,
}: {
  onPatients: (ids: string[]) => void;
  onChairs: (ids: string[]) => void;
  /** "כרטיס ידני": a label typed by hand, printed with the patients chosen so far. */
  onManual: ManualAdd;
}) {
  const phone = useIsPhone();
  const [mode, setMode] = useState<'names' | 'chairs' | null>(null);
  const icon = phone ? 'size-7' : 'size-9';
  return (
    <div className={phone ? 'space-y-3' : 'space-y-4'}>
      <div className={`grid grid-cols-2 ${phone ? 'gap-2' : 'gap-4'}`} data-labels-start>
        <StartButton
          icon={<UserRound aria-hidden="true" className={`${icon} shrink-0 text-teal-700`} />}
          title="כרטיסי שם"
          hint="בוחרים מחלקה ומטופלים"
          chosen={mode === 'names'}
          onClick={() => setMode('names')}
        />
        <StartButton
          icon={<QrCode aria-hidden="true" className={`${icon} shrink-0 text-teal-700`} />}
          title="ברקודים לכיסאות"
          hint="בוחרים כיסאות"
          chosen={mode === 'chairs'}
          onClick={() => setMode('chairs')}
        />
      </div>
      {/* key: switching resets the other list's choice. */}
      {mode === 'names' ? (
        <PickPatients key="names" onDone={onPatients} onManual={onManual} />
      ) : mode === 'chairs' ? (
        <PickChairs key="chairs" onDone={onChairs} />
      ) : null}
    </div>
  );
}
