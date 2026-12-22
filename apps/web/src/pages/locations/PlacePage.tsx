import { placeInkOnWhite, placeTextColor } from '@galgalook/shared';
import { ChevronLeft, Pencil, Power, UserPlus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { useWheelchairList } from '../../api/hooks.ts';
import { usePlaces } from '../../api/patients.ts';
import { useCan } from '../../auth/useCan.ts';
import { ActionMenu } from '../../components/ActionMenu.tsx';
import { ChairTitle } from '../../components/ChairTitle.tsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.tsx';
import { StatusBadge } from '../../components/StatusBadge.tsx';
import { cardClass } from '../../components/ui.ts';
import { DepartmentBoard } from '../assignments/DepartmentBoard.tsx';
import { PatientDialog } from '../patients/PatientDialog.tsx';
import { MyDepartmentStarButton } from './MyDepartmentStar.tsx';
import { PlaceDialog, useSetPlaceActive, type PlaceEditing, type PlaceKind } from './PlaceDialog.tsx';

interface PlaceHeader {
  name: string;
  floor: string | null;
  color: string;
  active: boolean;
  locationId: string;
}

interface BannerAction {
  label: string;
  icon: typeof UserPlus;
  onClick: () => void;
}

/**
 * The banner in the place color (after the 4R review, computer and phone alike): on the right the
 * name and under it "קומה 1 · 4 מטופלים · 4 כיסאות" (each part never broken); on the left, at the
 * same height, the main button – white, its text and icon in the place color (darkened when the
 * color is too light to read on white). Text on the banner is white on a dark color and dark on a
 * light one (`placeTextColor`). Phones show the button as an icon only.
 */
function PlaceBanner({ place, facts, action, menu, star }: { place: PlaceHeader; facts: string[]; action?: BannerAction | null; menu?: ReactNode; star?: ReactNode }) {
  const parts = [...(place.floor ? [`קומה ${place.floor}`] : []), ...facts, ...(place.active ? [] : ['מושבת/ת'])];
  const Icon = action?.icon;
  return (
    <div
      className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl px-4 py-3 shadow-sm sm:px-5 sm:py-4"
      style={{ backgroundColor: place.color, color: placeTextColor(place.color) }}
      data-place-color={place.color}
    >
      <div className="min-w-[9rem] flex-1 max-lg:order-1">
        <h1 className="text-2xl font-bold sm:text-3xl">{place.name}</h1>
        <p data-place-facts className="mt-0.5">
          {parts.map((part, i) => (
            <span key={part} className="whitespace-nowrap">
              {i > 0 ? ' · ' : null}
              {part}
            </span>
          ))}
        </p>
      </div>
      {/* A phone: ⋮ stays by the name, the other buttons go to one row under it; a computer: one row. */}
      <div className="flex items-center gap-2 max-lg:order-3 max-lg:basis-full lg:ms-auto">
        {/* "המחלקה שלי" (2026-12-22: marked here, no longer on the rows of "מחלקות"). */}
        {star}
        {action && Icon ? (
          <button
            type="button"
            onClick={action.onClick}
            data-banner-action
            className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-white px-3 text-sm font-semibold whitespace-nowrap shadow hover:bg-white/90"
            style={{ color: placeInkOnWhite(place.color) }}
          >
            <Icon aria-hidden="true" className="size-5" />
            {/* "מטופל/ת" on screen (2026-12-22), the full name for screen readers. */}
            <span>
              <span className="sr-only">{action.label.replace(/\S+$/, '')}</span>
              {action.label.split(' ').at(-1)}
            </span>
          </button>
        ) : null}
      </div>
      {/* Editing the place (2026-12-22: moved here from the ⋮ of its card on "מחלקות"). */}
      {menu ? (
        <div data-place-menu className="shrink-0 rounded-lg bg-white text-navy-900 shadow max-lg:order-2">
          {menu}
        </div>
      ) : null}
    </div>
  );
}

const chairsLabel = (n: number) => (n === 1 ? 'כיסא אחד' : `${n} כיסאות`);
const patientsLabel = (n: number) => (n === 1 ? 'מטופל/ת אחד/ת' : `${n} מטופלים`);

/** A storage room: the chairs kept there (unassigned, also in repair). */
function StorageChairs({ locationId }: { locationId: string }) {
  const chairs = useWheelchairList({ locationId, pageSize: 100 });
  return (
    <section className={cardClass} aria-labelledby="place-chairs">
      <h2 id="place-chairs" className="border-b border-navy-100 px-4 py-3 text-lg font-bold text-navy-950">
        הכיסאות במחסן
      </h2>
      {chairs.isPending ? (
        <LoadingState label="טוען כיסאות…" />
      ) : chairs.isError ? (
        <ErrorState onRetry={() => void chairs.refetch()} />
      ) : chairs.data.items.length === 0 ? (
        <EmptyState title="אין כיסאות במחסן" />
      ) : (
        <ul className="divide-y divide-navy-100">
          {chairs.data.items.map((c) => (
            <li key={c.id}>
              <Link to={`/wheelchairs/${c.id}`} className="flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-navy-50">
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-navy-950">
                    <ChairTitle chair={c} />
                  </span>
                  <span className="flex flex-wrap items-center gap-2 text-navy-700">
                    {c.modelName} · <span className="ltr-nums">{c.seatSizeLabel}</span>
                    <StatusBadge status={c.status} />
                  </span>
                </span>
                <ChevronLeft aria-hidden="true" className="size-5 shrink-0 text-navy-400" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * The page of a department or a storage room (from a card on "מחלקות"): the colored
 * title; a department: "הוספת מטופל/ת" and its patients with their chairs (the
 * assignment board on computers); a storage room: its chairs. Phones too. No statistics
 * here (2026-12-02: per-model charts are on the dashboard only).
 */
export function PlacePage() {
  const { kind, id } = useParams();
  const places = usePlaces();
  const canAddPatient = useCan('patients.edit');
  const canEditPlace = useCan('catalogs.edit');
  const setActive = useSetPlaceActive();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<PlaceEditing | null>(null);
  /** "עריכת שם, קומה וצבע" and "השבתה" / "הפעלה מחדש" (places are never deleted), only with catalogs.edit. */
  const placeMenu = (placeKind: PlaceKind, place: { id: string; name: string; floor: string | null; color: string; active: boolean }) =>
    canEditPlace ? (
      <ActionMenu
        label={`פעולות עבור ${place.name}`}
        items={[
          { label: 'עריכת שם, קומה וצבע', icon: Pencil, onSelect: () => setEditing({ kind: placeKind, ...place }) },
          place.active
            ? { label: 'השבתה', icon: Power, danger: true, onSelect: () => void setActive(placeKind, place.id, place.name, false) }
            : { label: 'הפעלה מחדש', icon: Power, onSelect: () => void setActive(placeKind, place.id, place.name, true) },
        ]}
      />
    ) : null;
  const editDialog = editing ? (
    <PlaceDialog
      editing={editing}
      usedColors={(editing.kind === 'departments' ? places.data?.departments : places.data?.storageRooms)?.map((p) => p.color) ?? []}
      onClose={() => setEditing(null)}
    />
  ) : null;
  if (places.isPending) return <><LoadingState /></>;
  if (places.isError) return <><ErrorState onRetry={() => void places.refetch()} /></>;

  if (kind === 'department') {
    const d = places.data.departments.find((x) => x.id === id);
    if (!d) return <><EmptyState title="המחלקה לא נמצאה" /></>;
    return (
      <>
        <PlaceBanner
          place={d}
          facts={[patientsLabel(d.activePatients), chairsLabel(d.chairs)]}
          action={canAddPatient && d.active ? { label: 'הוספת מטופל/ת', icon: UserPlus, onClick: () => setAdding(true) } : null}
          menu={placeMenu('departments', d)}
          star={<MyDepartmentStarButton departmentId={d.id} name={d.name} />}
        />
        <DepartmentBoard departmentId={d.id} />
        {adding ? <PatientDialog patient={null} fixedDepartmentId={d.id} onClose={() => setAdding(false)} /> : null}
        {editDialog}
      </>
    );
  }
  const s = kind === 'storage' ? places.data.storageRooms.find((x) => x.id === id) : undefined;
  if (!s) return <><EmptyState title="המקום לא נמצא" /></>;
  return (
    <>
      <PlaceBanner place={{ ...s, locationId: s.id }} facts={[chairsLabel(s.chairs)]} menu={placeMenu('storage', s)} />
      <StorageChairs locationId={s.id} />
      {editDialog}
    </>
  );
}
