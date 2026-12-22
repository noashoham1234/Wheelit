import { ChevronLeft, Plus, Star } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ApiError } from '../../api/http.ts';
import { usePlaces } from '../../api/patients.ts';
import { setMyDepartments } from '../../auth/session.ts';
import { useCan } from '../../auth/useCan.ts';
import { PageHeader } from '../../components/PageHeader.tsx';
import { MyDepartmentsToggle } from '../../components/MyDepartmentsToggle.tsx';
import { useMyDepartments } from '../../lib/myDepartments.ts';
import { ErrorState, LoadingState } from '../../components/States.tsx';
import { SearchField } from '../../components/SearchField.tsx';
import { PatientSearchResults } from './PatientSearchResults.tsx';
import { useToast } from '../../components/toast-context.ts';
import { buttonClass } from '../../components/ui.ts';
import { SCREENS } from '../../app/screens.ts';
import { PlaceDialog, PLACE_KIND_WORDS, type PlaceEditing, type PlaceKind } from './PlaceDialog.tsx';

/**
 * One place as a compact row (2026-12-22, approved mockup): a thin stripe in the place color on the
 * start side, the name, and under it the counts (+ the orange "X בלי כיסא" mark). The whole row opens
 * the place page; editing and deactivating are there (no ⋮ here). The link is named by the place name
 * only – the counts are its description.
 */
function PlaceRow({
  href,
  name,
  floor,
  color,
  active,
  facts,
  warning,
  star,
}: {
  href: string;
  name: string;
  floor: string | null;
  color: string;
  active: boolean;
  facts: string[];
  warning?: string;
  /** The star of "המחלקות שלי" (physiotherapists, departments only). */
  star?: ReactNode;
}) {
  const id = `place-${href.split('/').pop()}`;
  const parts = [...(floor ? [`קומה ${floor}`] : []), ...facts];
  return (
    <li className="relative" data-place-row={name}>
      <Link
        to={href}
        aria-labelledby={`${id}-name`}
        aria-describedby={`${id}-facts`}
        className={`relative flex min-h-16 items-center gap-3 overflow-hidden rounded-xl border border-navy-100 py-2.5 ps-5 shadow-sm hover:border-navy-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-teal-600 ${star ? 'pe-20' : 'pe-10'} ${active ? 'bg-white' : 'bg-navy-50'}`}
      >
        <span aria-hidden="true" data-place-color={color} className="absolute inset-y-0 start-0 w-2" style={{ backgroundColor: color }} />
        <span className="min-w-0 flex-1">
          <span id={`${id}-name`} className="block text-lg leading-tight font-bold text-navy-950">
            {name}
          </span>
          <span id={`${id}-facts`} data-place-facts className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-navy-700">
            <span>
              {parts.map((part, i) => (
                <span key={part} className="whitespace-nowrap">
                  {i > 0 ? ' · ' : null}
                  {part}
                </span>
              ))}
            </span>
            {warning ? (
              <span data-without-chair className="rounded-full bg-orange-50 px-2 py-0.5 text-xs font-bold whitespace-nowrap text-orange-800 ring-1 ring-orange-200 ring-inset">
                {warning}
              </span>
            ) : null}
            {active ? null : (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs whitespace-nowrap text-slate-700 ring-1 ring-slate-200 ring-inset">מושבת/ת</span>
            )}
          </span>
        </span>
        {/* The arrow always at the far edge; a star (physiotherapists) sits between it and the text. */}
        <ChevronLeft aria-hidden="true" className="absolute end-3 top-1/2 size-5 -translate-y-1/2 text-navy-400" />
      </Link>
      {star ? <div className="absolute end-8 top-1/2 -translate-y-1/2">{star}</div> : null}
    </li>
  );
}

/**
 * The star of "המחלקות שלי" on a department card (physiotherapists, 2026-12-02): marks or
 * unmarks the department for this user only. Starred departments come first and, with
 * "המחלקות שלי" on, are the only ones shown (with the storage rooms).
 */
function StarButton({ name, starred, onToggle }: { name: string; starred: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={starred}
      aria-label={starred ? `הסרת ${name} מהמחלקות שלי` : `סימון ${name} כמחלקה שלי`}
      title={starred ? 'מהמחלקות שלי – לחיצה להסרה' : 'סימון כמחלקה שלי'}
      onClick={onToggle}
      data-star={starred ? 'on' : 'off'}
      className="flex size-11 shrink-0 items-center justify-center rounded-lg text-amber-500 hover:bg-navy-50"
    >
      <Star aria-hidden="true" className="size-6" fill={starred ? 'currentColor' : 'none'} strokeWidth={starred ? 1.5 : 2} />
    </button>
  );
}

const chairsWord = (n: number) => (n === 1 ? 'כיסא אחד' : `${n} כיסאות`);
const patientsWord = (n: number) => (n === 1 ? 'מטופל/ת אחד/ת' : `${n} מטופלים`);
const freeWord = (n: number) => (n === 0 ? 'אין כיסאות פנויים' : n === 1 ? 'כיסא פנוי אחד' : `${n} כיסאות פנויים`);

/**
 * "מחלקות" – the main screen (2026-12-02; compact rows since 2026-12-22): the departments (a physiotherapist's
 * starred ones first) and the storage rooms; a row opens its page with the patients and their chairs (editing a
 * place is there too). A patient search across all departments replaces the old patients screen.
 */
export function LocationsPage() {
  const places = usePlaces();
  const canEdit = useCan('catalogs.edit');
  const toast = useToast();
  const [adding, setAdding] = useState<PlaceEditing | null>(null);
  const [patientQ, setPatientQ] = useState<string | undefined>(undefined);
  const myDepartments = useMyDepartments('locations');
  const starred = new Set(myDepartments.starred);

  const toggleStar = async (id: string, name: string) => {
    const next = starred.has(id) ? myDepartments.starred.filter((d) => d !== id) : [...myDepartments.starred, id];
    try {
      await setMyDepartments(next);
      toast.show(starred.has(id) ? `${name} הוסרה מהמחלקות שלך.` : `${name} נוספה למחלקות שלך.`, 'success');
    } catch (error) {
      toast.show(error instanceof ApiError ? error.message : 'השמירה נכשלה. נסו שוב.', 'error');
    }
  };

  // By width (2026-12-22): one column on a phone, 2 on a tablet / an ordinary laptop, 3 on a wide screen – a row is
  // never narrower than 20rem, so its counts stay on one line.
  const grid = 'grid gap-3 grid-cols-[repeat(auto-fill,minmax(min(20rem,100%),1fr))]';
  /** The section bar: the title ("מחסנים" only – "מחלקות" is already the page title, so it is for screen readers) and the small dark add button. */
  const sectionBar = (kind: PlaceKind, title: string, visibleTitle: boolean) => (
    <div className="mb-4 flex min-h-10 flex-wrap items-center justify-between gap-2">
      <h2 id={`${kind}-title`} className={visibleTitle ? 'text-lg font-bold text-navy-700' : 'sr-only'}>
        {title}
      </h2>
      {canEdit ? (
        <button type="button" data-add-place={kind} className={buttonClass('primary', 'ms-auto min-h-10! px-3! text-sm!')} onClick={() => setAdding({ kind })}>
          <Plus aria-hidden="true" className="size-4" />
          {PLACE_KIND_WORDS[kind].add}
        </button>
      ) : null}
    </div>
  );

  // Starred first (stable: the catalog order otherwise); with "המחלקות שלי" on, only those.
  const departments = (places.data?.departments ?? [])
    .filter((d) => !myDepartments.departmentIds || myDepartments.departmentIds.includes(d.id))
    .sort((a, b) => Number(starred.has(b.id)) - Number(starred.has(a.id)));

  return (
    <>
      <PageHeader title={SCREENS.locations.label} />
      <SearchField
        id="patient-search"
        label="חיפוש מטופל/ת לפי שם"
        hideLabel
        placeholder="חיפוש מטופל/ת לפי שם"
        value={patientQ}
        onChange={setPatientQ}
        className="mb-6 flex flex-col sm:max-w-md"
      />
      {patientQ ? (
        <PatientSearchResults q={patientQ} />
      ) : places.isPending ? (
        <LoadingState />
      ) : places.isError ? (
        <ErrorState onRetry={() => void places.refetch()} />
      ) : (
        <div className="space-y-8">
          <section aria-labelledby="departments-title">
            {sectionBar('departments', 'מחלקות', false)}
            {myDepartments.available ? (
              <div className="mb-3">
                <MyDepartmentsToggle state={myDepartments} />
              </div>
            ) : null}
            <ul className={grid}>
              {departments.map((d) => (
                <PlaceRow
                  key={d.id}
                  href={`/locations/department/${d.id}`}
                  name={d.name}
                  floor={d.floor}
                  color={d.color}
                  active={d.active}
                  facts={[patientsWord(d.activePatients), chairsWord(d.chairs)]}
                  warning={d.withoutChair > 0 ? `${d.withoutChair} בלי כיסא` : undefined}
                  star={myDepartments.canStar ? <StarButton name={d.name} starred={starred.has(d.id)} onToggle={() => void toggleStar(d.id, d.name)} /> : null}
                />
              ))}
            </ul>
          </section>

          <section aria-labelledby="storage-title">
            {sectionBar('storage', 'מחסנים', true)}
            <ul className={grid}>
              {places.data.storageRooms.map((s) => (
                <PlaceRow
                  key={s.id}
                  href={`/locations/storage/${s.id}`}
                  name={s.name}
                  floor={s.floor}
                  color={s.color}
                  active={s.active}
                  facts={[freeWord(s.available), ...(s.inRepair > 0 ? [`${s.inRepair} בתיקון`] : [])]}
                />
              ))}
            </ul>
          </section>
        </div>
      )}
      {adding ? (
        <PlaceDialog
          editing={adding}
          usedColors={(adding.kind === 'departments' ? places.data?.departments : places.data?.storageRooms)?.map((p) => p.color) ?? []}
          onClose={() => setAdding(null)}
        />
      ) : null}
    </>
  );
}
