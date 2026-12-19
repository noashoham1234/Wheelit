import { zodResolver } from '@hookform/resolvers/zod';
import { createPlaceSchema, defaultPlaceColor, placeTextColor, type CreatePlaceInput } from '@galgalook/shared';
import { Building2, Pencil, Plus, Power, Star, Warehouse } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { ApiError } from '../../api/http.ts';
import { useAddPlace, usePlaces, useUpdatePlace } from '../../api/patients.ts';
import { setMyDepartments } from '../../auth/session.ts';
import { useCan } from '../../auth/useCan.ts';
import { ActionMenu } from '../../components/ActionMenu.tsx';
import { Field } from '../../components/Field.tsx';
import { Modal, ModalBody, ModalFooter, modalFormClass } from '../../components/Modal.tsx';
import { PlaceColorPicker } from '../../components/PlaceColor.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { MyDepartmentsToggle } from '../../components/MyDepartmentsToggle.tsx';
import { useMyDepartments } from '../../lib/myDepartments.ts';
import { ErrorState, LoadingState } from '../../components/States.tsx';
import { SearchField } from '../../components/SearchField.tsx';
import { PatientSearchResults } from './PatientSearchResults.tsx';
import { useToast } from '../../components/toast-context.ts';
import { buttonClass, cardClass, inputClass } from '../../components/ui.ts';
import { useFocusFirstError } from '../../lib/focusError.ts';
import { SCREENS } from '../../app/screens.ts';

type Kind = 'departments' | 'storage';
type Editing = { kind: Kind; id?: string; name?: string; floor?: string | null; color?: string } | null;

const KIND_WORDS = {
  departments: { one: 'מחלקה', add: 'הוספת מחלקה' },
  storage: { one: 'מחסן', add: 'הוספת מחסן' },
} as const;

/** Add (no id) or edit (id) a department / storage room: name, floor and color. */
function PlaceDialog({ editing, usedColors, onClose }: { editing: NonNullable<Editing>; usedColors: string[]; onClose: () => void }) {
  const colorKind = editing.kind === 'departments' ? 'department' : 'storage';
  const [color, setColor] = useState(editing.color ?? defaultPlaceColor(colorKind, usedColors));
  const add = useAddPlace();
  const update = useUpdatePlace();
  const toast = useToast();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, submitCount },
  } = useForm<CreatePlaceInput>({
    shouldFocusError: false,
    resolver: zodResolver(createPlaceSchema),
    defaultValues: { name: editing.name ?? '', floor: editing.floor ?? '' },
  });
  const word = KIND_WORDS[editing.kind].one;

  useFocusFirstError(submitCount);

  const onSubmit = handleSubmit(async (values) => {
    const input = { name: values.name, floor: values.floor ?? null, color };
    try {
      if (editing.id) await update.mutateAsync({ kind: editing.kind, id: editing.id, input });
      else await add.mutateAsync({ kind: editing.kind, input });
      toast.show(editing.id ? 'נשמר.' : `${word} "${values.name}" נוספ${editing.kind === 'departments' ? 'ה' : ''}.`, 'success');
      onClose();
    } catch (error) {
      setError('name', { message: error instanceof ApiError ? error.message : 'השמירה נכשלה. נסו שוב.' });
    }
  });

  return (
    <Modal open onClose={onClose} title={editing.id ? `עריכת ${editing.name}` : KIND_WORDS[editing.kind].add}>
      <form onSubmit={onSubmit} noValidate className={modalFormClass}>
        <ModalBody className="space-y-4 pt-2">
        <Field label={`שם ה${word}`} required error={errors.name?.message}>
          {(p) => <input {...p} {...register('name')} className={inputClass} autoComplete="off" data-autofocus />}
        </Field>
        <Field label="קומה" hint='רשות. למשל "2", "קרקע" או "מינוס 1".' error={errors.floor?.message}>
          {(p) => <input {...p} {...register('floor')} className={inputClass} autoComplete="off" />}
        </Field>
        <PlaceColorPicker kind={colorKind} value={color} onChange={setColor} />
        {editing.kind === 'departments' && !editing.id ? (
          <p className="text-sm text-navy-600">כל מחלקה היא גם מיקום: כיסאות של מטופלי המחלקה יוצגו במיקום הזה.</p>
        ) : null}
        </ModalBody>
        <ModalFooter>
          <button type="button" className={buttonClass('secondary')} onClick={onClose}>
            ביטול
          </button>
          <button type="submit" className={buttonClass('primary')} disabled={isSubmitting}>
            {isSubmitting ? 'שומרים…' : 'שמירה'}
          </button>
        </ModalFooter>
      </form>
    </Modal>
  );
}

function PlaceCard({
  name,
  floor,
  color,
  active,
  facts,
  chairs,
  star,
  actions,
  href,
}: {
  /** The place page (the whole card opens it; the links and the menu inside keep working). */
  href: string;
  name: string;
  floor: string | null;
  color: string;
  active: boolean;
  facts?: string;
  chairs: string;
  /** The star of "המחלקות שלי" (physiotherapists, departments only). */
  star?: ReactNode;
  actions: ReactNode;
}) {
  return (
    <li className={`${active ? cardClass : cardClass.replace('bg-white', 'bg-navy-50')} relative flex flex-col overflow-hidden hover:shadow-md`} data-place-color={color}>
      {/* Colored top strip: the text color is chosen for contrast (white or dark). */}
      <div className="flex items-start gap-2 px-4 py-3" style={{ backgroundColor: color, color: placeTextColor(color) }}>
        <div className="min-w-0 flex-1">
          <h3 className="text-xl font-bold">
            {/* Stretched link: covers the whole card. */}
            <Link to={href} className="after:absolute after:inset-0 hover:underline focus-visible:outline-none focus-visible:after:rounded-xl focus-visible:after:ring-4 focus-visible:after:ring-teal-600">
              {name}
            </Link>
          </h3>
          {floor ? <p>קומה {floor}</p> : null}
        </div>
        {star}
        {actions ? <div className="relative z-10 rounded-lg bg-white/90 text-navy-900">{actions}</div> : null}
      </div>
      {active ? null : (
        <span className="mx-4 mt-3 inline-block self-start rounded-full bg-slate-100 px-2.5 py-0.5 text-sm text-slate-700 ring-1 ring-slate-200 ring-inset">
          מושבת/ת
        </span>
      )}
      {/* Statistics per model are on the dashboard only (2026-12-02). */}
      <p className="mt-3 px-4 pb-4 text-navy-800">
        {facts ? <span className="whitespace-nowrap">{facts} · </span> : null}
        <span className="whitespace-nowrap">{chairs}</span>
      </p>
    </li>
  );
}

const chairsLabel = (n: number) => (n === 1 ? 'כיסא אחד' : `${n} כיסאות`);
const patientsLabel = (n: number) => (n === 1 ? 'מטופל/ת אחד/ת' : `${n} מטופלים`);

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
      className="relative z-10 flex size-11 shrink-0 items-center justify-center rounded-lg bg-white/90 text-amber-500 hover:bg-white"
    >
      <Star aria-hidden="true" className="size-6" fill={starred ? 'currentColor' : 'none'} strokeWidth={starred ? 1.5 : 2} />
    </button>
  );
}

/**
 * "מחלקות" – the main screen (2026-12-02): the departments (a physiotherapist's starred
 * ones first) and the storage rooms as cards; a card opens its page with the patients
 * and their chairs. A patient search across all departments replaces the old patients
 * screen. Statistics per model are on the dashboard only.
 */
export function LocationsPage() {
  const places = usePlaces();
  const canEdit = useCan('catalogs.edit');
  const update = useUpdatePlace();
  const toast = useToast();
  const [editing, setEditing] = useState<Editing>(null);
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

  const setActive = async (kind: Kind, id: string, name: string, active: boolean) => {
    try {
      await update.mutateAsync({ kind, id, input: { active } });
      toast.show(active ? `"${name}" הופעל/ה.` : `"${name}" הושבת/ה.`, 'success');
    } catch (error) {
      toast.show(error instanceof ApiError ? error.message : 'הפעולה נכשלה. נסו שוב.', 'error');
    }
  };

  const actions = (kind: Kind, place: { id: string; name: string; floor: string | null; color: string; active: boolean }) =>
    canEdit ? (
      <ActionMenu
        label={`פעולות עבור ${place.name}`}
        items={[
          { label: 'עריכת שם, קומה וצבע', icon: Pencil, onSelect: () => setEditing({ kind, ...place }) },
          place.active
            ? { label: 'השבתה', icon: Power, danger: true, onSelect: () => void setActive(kind, place.id, place.name, false) }
            : { label: 'הפעלה מחדש', icon: Power, onSelect: () => void setActive(kind, place.id, place.name, true) },
        ]}
      />
    ) : null;

  const grid = 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4';
  const heading = (title: string, icon: ReactNode, kind: Kind) => (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 id={`${kind}-title`} className="flex items-center gap-2 text-xl font-bold text-navy-950">
        {icon}
        {title}
      </h2>
      {/* "הוספת מחלקה" above the departments, "הוספת מחסן" above the storage rooms (after the 4R review). */}
      {canEdit ? (
        <button type="button" className={buttonClass('secondary')} onClick={() => setEditing({ kind })}>
          <Plus aria-hidden="true" className="size-5" />
          {KIND_WORDS[kind].add}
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
        label="חיפוש מטופל/ת"
        placeholder="חיפוש לפי שם"
        value={patientQ}
        onChange={setPatientQ}
        className="mb-6 flex flex-col gap-1.5 sm:max-w-md"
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
            {heading('מחלקות', <Building2 aria-hidden="true" className="size-6 text-teal-700" />, 'departments')}
            {myDepartments.available ? (
              <div className="mb-3">
                <MyDepartmentsToggle state={myDepartments} />
              </div>
            ) : null}
            <ul className={grid}>
              {departments.map((d) => (
                <PlaceCard
                  key={d.id}
                  href={`/locations/department/${d.id}`}
                  name={d.name}
                  floor={d.floor}
                  color={d.color}
                  active={d.active}
                  facts={patientsLabel(d.activePatients)}
                  chairs={chairsLabel(d.chairs)}
                  star={myDepartments.canStar ? <StarButton name={d.name} starred={starred.has(d.id)} onToggle={() => void toggleStar(d.id, d.name)} /> : null}
                  actions={actions('departments', d)}
                />
              ))}
            </ul>
          </section>

          <section aria-labelledby="storage-title">
            {heading('מחסנים', <Warehouse aria-hidden="true" className="size-6 text-teal-700" />, 'storage')}
            <ul className={grid}>
              {places.data.storageRooms.map((s) => (
                <PlaceCard
                  key={s.id}
                  href={`/locations/storage/${s.id}`}
                  name={s.name}
                  floor={s.floor}
                  color={s.color}
                  active={s.active}
                  chairs={chairsLabel(s.chairs)}
                  actions={actions('storage', s)}
                />
              ))}
            </ul>
          </section>
        </div>
      )}
      {editing ? (
        <PlaceDialog
          editing={editing}
          usedColors={(editing.kind === 'departments' ? places.data?.departments : places.data?.storageRooms)?.map((p) => p.color) ?? []}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </>
  );
}
