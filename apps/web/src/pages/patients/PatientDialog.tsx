import { zodResolver } from '@hookform/resolvers/zod';
import {
  formatSeatSize,
  DUPLICATE_PATIENT_NAME,
  NO_AUTO_NAMES,
  PATIENT_PRESENCES,
  patientFormSchema,
  PRESENCE_LABELS,
  type NameAuto,
  type NamePart,
  type PatientFormInput,
  type PatientFormValues,
  type PatientListItem,
  transliterateEnglishName,
  transliterateHebrewName,
} from '@galgalook/shared';
import { AlertTriangle, Printer } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { useCatalogs } from '../../api/hooks.ts';
import { ApiError } from '../../api/http.ts';
import { useSavePatient } from '../../api/patients.ts';
import { Field, type FieldControlProps } from '../../components/Field.tsx';
import { Modal, ModalBody, ModalFooter, modalFormClass } from '../../components/Modal.tsx';
import { useToast } from '../../components/toast-context.ts';
import { buttonClass, inputClass } from '../../components/ui.ts';
import { useFocusFirstError } from '../../lib/focusError.ts';
import { AppSelect } from '../../components/AppSelect.tsx';

const FORM_FIELDS = ['firstName', 'lastName', 'firstNameEn', 'lastNameEn', 'departmentId', 'presence'] as const;

const OTHER_PART: Record<NamePart, NamePart> = { firstName: 'firstNameEn', lastName: 'lastNameEn', firstNameEn: 'firstName', lastNameEn: 'lastName' };

const nameLabelsLink = (ids: string[]) => `/labels?patients=${ids.join(',')}`;

/**
 * Add / edit a patient. Added from a department page (2026-12-02): the department is
 * that page's (`fixedDepartmentId`, no department field) and "נמצא/ת במוסד" may be
 * unchecked for a patient who is expected to arrive. Editing shows the three states
 * (במוסד / עתיד/ה להיכנס / עזב/ה את המוסד) and the department (moving a patient).
 */
export function PatientDialog({
  patient,
  fixedDepartmentId,
  onClose,
  onMovedWithChair,
}: {
  patient: PatientListItem | null;
  /** A new patient on a department page: always this department. */
  fixedDepartmentId?: string;
  onClose: () => void;
  /** After a department move of a patient with a chair: offer a new name label. */
  onMovedWithChair?: (saved: PatientListItem) => void;
}) {
  const catalogs = useCatalogs();
  // "ציוד נלווה" of the patient (4R-e): the active catalog + the patient's own deactivated ones (kept when saving).
  const [accessoryIds, setAccessoryIds] = useState<string[]>(() => patient?.accessories.map((a) => a.id) ?? []);
  const accessoryChoices = [
    ...(catalogs.data?.accessories ?? []),
    ...(patient?.accessories ?? []).filter((a) => !a.active && !(catalogs.data?.accessories ?? []).some((c) => c.id === a.id)),
  ];
  // "מתאים ל…" ("one door", 2026-12-09): optional model + seat size, only for suggestions.
  const [fitModelId, setFitModelId] = useState(patient?.fit?.modelId ?? '');
  const [fitSeatSizeId, setFitSeatSizeId] = useState(patient?.fit?.seatSizeId ?? '');
  const fitModels = [
    ...(catalogs.data?.models ?? []).map((m) => ({ id: m.id, name: m.name })),
    ...(patient?.fit?.modelId && !(catalogs.data?.models ?? []).some((m) => m.id === patient.fit!.modelId)
      ? [{ id: patient.fit.modelId, name: patient.fit.modelName ?? '' }]
      : []),
  ];
  const fitSizes = [
    ...(catalogs.data?.seatSizes ?? []).map((z) => ({ id: z.id, name: formatSeatSize(z) })),
    ...(patient?.fit?.seatSizeId && !(catalogs.data?.seatSizes ?? []).some((z) => z.id === patient.fit!.seatSizeId)
      ? [{ id: patient.fit.seatSizeId, name: patient.fit.seatSizeLabel ?? '' }]
      : []),
  ];
  const save = useSavePatient();
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  /** The "same name" warning from the server; the user may continue anyway. */
  const [sameNameWarning, setSameNameWarning] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    watch,
    getValues,
    setValue,
    formState: { errors, isSubmitting, submitCount },
  } = useForm<PatientFormInput, unknown, PatientFormValues>({
    shouldFocusError: false,
    resolver: zodResolver(patientFormSchema),
    defaultValues: patient
      ? {
          firstName: patient.firstName ?? '',
          lastName: patient.lastName ?? '',
          firstNameEn: patient.firstNameEn ?? '',
          lastNameEn: patient.lastNameEn ?? '',
          departmentId: patient.departmentId,
          presence: patient.presence,
        }
      : { firstName: '', lastName: '', firstNameEn: '', lastNameEn: '', departmentId: fixedDepartmentId ?? '', presence: 'present' },
  });
  const departmentId = watch('departmentId');
  const presence = watch('presence');
  const departments = catalogs.data?.departments ?? [];
  const newDepartment = departments.find((d) => d.id === departmentId);
  const moving = Boolean(patient && departmentId && departmentId !== patient.departmentId);

  const submit = async (values: PatientFormValues, allowDuplicateName: boolean) => {
    setFormError(null);
    try {
      const saved = await save.mutateAsync({ id: patient?.id, values: { ...values, nameAuto: auto, allowDuplicateName, accessoryIds, fitModelId, fitSeatSizeId } });
      if (moving && patient?.currentChair) {
        toast.show(`${saved.displayName} הועבר/ה למחלקת ${saved.departmentName} עם ${patient.currentChair.assetCode}.`, 'success');
        onMovedWithChair?.(saved);
      } else {
        toast.show(patient ? 'נשמר.' : `${saved.displayName} נוסף/ה.`, 'success');
      }
      onClose();
    } catch (error) {
      if (!(error instanceof ApiError)) return setFormError('השמירה נכשלה. נסו שוב.');
      if (error.code === DUPLICATE_PATIENT_NAME) return setSameNameWarning(error.message);
      const matched = error.fieldErrors.filter((e) => (FORM_FIELDS as readonly string[]).includes(e.path));
      for (const e of matched) setError(e.path as (typeof FORM_FIELDS)[number], { message: e.message });
      if (matched.length === 0) setFormError(error.message);
    }
  };
  useFocusFirstError(submitCount);
  const onSubmit = handleSubmit((values) => submit(values, false));
  /**
   * Automatic suggestion in both directions (2026-11-26, revised 2026-12-01): a name part
   * typed in one language fills the other-language part with a transliteration while that
   * part is EMPTY or still an automatic suggestion – also later, when the source changes
   * (Hebrew "נעה" → "חיי" updates the English too). A part typed by hand is never
   * overwritten. Which parts are automatic is saved with the patient (`nameAuto`), so it
   * also works when editing, and the name-label screen asks to check them before printing.
   */
  // The marks live in a ref (read and written right in the typing handler, never inside a
  // React state update – that wrote into the wrong field on phones) and are copied to state
  // for drawing the "הוצע אוטומטית" notes.
  const autoRef = useRef<NameAuto>(patient?.nameAuto ?? NO_AUTO_NAMES);
  const [auto, setAutoState] = useState<NameAuto>(autoRef.current);
  const setAuto = (next: NameAuto) => {
    autoRef.current = next;
    setAutoState(next);
  };
  /** Fills the other-language part from `value` (the WHOLE text of `part`) unless it was typed by hand. */
  const fillOther = (part: NamePart, value: string, current: NameAuto): NameAuto => {
    const other = OTHER_PART[part];
    const otherValue = (getValues(other) ?? '').trim();
    if (otherValue && !current[other]) return current;
    const source = value.trim();
    const suggestion = source ? (part.endsWith('En') ? transliterateEnglishName(source) : transliterateHebrewName(source)) : '';
    setValue(other, suggestion, { shouldDirty: true, shouldValidate: submitCount > 0 });
    return { ...current, [other]: Boolean(suggestion) };
  };
  const onNameTyped = (part: NamePart, value: string) => {
    setSameNameWarning(null);
    // Typed by hand: not automatic any more; the other language follows if it may (every keystroke).
    setAuto(fillOther(part, value, { ...autoRef.current, [part]: false }));
  };
  // Editing an existing patient: fill what is missing right away.
  useEffect(() => {
    if (!patient) return;
    let next = autoRef.current;
    // A part saved before these marks existed that is exactly the transliteration of the other
    // language was a suggestion nobody changed: treat it as automatic, so it follows changes.
    for (const part of ['lastName', 'firstName'] as const) {
      const hebrew = (getValues(part) ?? '').trim();
      const english = (getValues(OTHER_PART[part]) ?? '').trim();
      if (hebrew && english && english === transliterateHebrewName(hebrew)) next = { ...next, [OTHER_PART[part]]: true };
    }
    for (const part of ['lastName', 'firstName', 'lastNameEn', 'firstNameEn'] as const) {
      const value = (getValues(part) ?? '').trim();
      if (value && !(getValues(OTHER_PART[part]) ?? '').trim()) next = fillOther(part, value, next);
    }
    setAuto(next);
    // Only once, when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** The mark is a small line UNDER the field, so the suggested text itself is always visible in it. */
  const SUGGESTED_TAG = { english: 'הוצע אוטומטית, אפשר לתקן', hebrew: 'הוצע מאנגלית – כדאי לבדוק' } as const;
  const nameInput = (part: NamePart, extra: { autofocus?: boolean } = {}) => {
    const english = part.endsWith('En');
    const isSuggested = auto[part];
    const tagId = `${part}-suggested`;
    return (p: FieldControlProps) => (
      <>
        <input
          {...p}
          {...register(part, { onChange: (e: { target: { value: string } }) => onNameTyped(part, e.target.value) })}
          aria-describedby={[p['aria-describedby'], isSuggested ? tagId : null].filter(Boolean).join(' ') || undefined}
          dir={english ? 'ltr' : 'rtl'}
          className={`${inputClass} text-right ${isSuggested && !english ? 'border-amber-400' : ''}`}
          autoComplete="off"
          data-autofocus={extra.autofocus || undefined}
          data-suggested={isSuggested || undefined}
        />
        {isSuggested ? (
          <p id={tagId} className={`text-xs ${english ? 'text-teal-800' : 'font-medium text-amber-800'}`}>
            {english ? SUGGESTED_TAG.english : SUGGESTED_TAG.hebrew}
          </p>
        ) : null}
      </>
    );
  };
  const continueAnyway = handleSubmit((values) => submit(values, true));

  return (
    <Modal open onClose={onClose} title={patient ? `עריכת ${patient.displayName}` : 'הוספת מטופל/ת'}>
      <form onSubmit={onSubmit} noValidate className={modalFormClass}>
        <ModalBody className="space-y-4 pt-2">
        {formError ? (
          <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-red-900">
            {formError}
          </p>
        ) : null}
        <fieldset className="space-y-3">
          <legend className="font-medium text-navy-900">שם המטופל/ת</legend>
          <p className="text-sm text-navy-600">
            אפשר למלא בעברית או באנגלית. השפה השנייה תוצע אוטומטית.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="שם משפחה" error={errors.lastName?.message}>
              {nameInput('lastName', { autofocus: true })}
            </Field>
            <Field label="שם פרטי" error={errors.firstName?.message}>
              {nameInput('firstName')}
            </Field>
            <Field label="שם משפחה באנגלית" error={errors.lastNameEn?.message}>
              {nameInput('lastNameEn')}
            </Field>
            <Field label="שם פרטי באנגלית" error={errors.firstNameEn?.message}>
              {nameInput('firstNameEn')}
            </Field>
          </div>
        </fieldset>
        {fixedDepartmentId ? null : (
          <Field label="מחלקה" required error={errors.departmentId?.message}>
            {(p) => (
              <AppSelect
                {...p}
                value={departmentId ?? ''}
                onChange={(v) => setValue('departmentId', v, { shouldDirty: true, shouldValidate: submitCount > 0 })}
                placeholder="בחרו מחלקה"
                options={departments.map((d) => ({ value: d.id, label: d.name }))}
              />
            )}
          </Field>
        )}
        {moving ? (
          <p role="status" className="rounded-lg bg-teal-50 p-3 text-sm text-teal-950">
            {patient?.currentChair
              ? `המטופל/ת יועבר/ו למחלקת ${newDepartment?.name}. הכיסא ${patient.currentChair.assetCode} יעבור יחד איתו/ה, וההעברה תירשם בהיסטוריה.`
              : `המטופל/ת יועבר/ו למחלקת ${newDepartment?.name}.`}
          </p>
        ) : null}
        {patient ? (
          <fieldset>
            <legend className="mb-1 font-medium text-navy-900">מצב</legend>
            <div className="flex flex-wrap gap-x-6">
              {PATIENT_PRESENCES.map((value) => (
                <label key={value} className="flex min-h-11 cursor-pointer items-center gap-2 text-navy-900">
                  <input type="radio" value={value} {...register('presence')} className="size-5 accent-teal-700" />
                  {PRESENCE_LABELS[value]}
                </label>
              ))}
            </div>
          </fieldset>
        ) : (
          <div>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 font-medium text-navy-900">
              <input
                type="checkbox"
                className="size-5 accent-teal-700"
                checked={presence !== 'expected'}
                onChange={(e) => setValue('presence', e.target.checked ? 'present' : 'expected')}
                aria-describedby="presence-hint"
              />
              נמצא/ת במוסד
            </label>
            <p id="presence-hint" className="text-sm text-navy-600">
              לא מסומן: עתיד/ה להיכנס.
            </p>
          </div>
        )}
        <fieldset data-accessories>
          <legend className="mb-1 font-medium text-navy-900">ציוד נלווה</legend>
          {accessoryChoices.length === 0 ? (
            <p className="text-sm text-navy-600">עדיין אין ציוד ברשימה (מסך "ציוד נלווה").</p>
          ) : (
            <div className="grid gap-x-5 sm:grid-cols-2">
              {accessoryChoices.map((a) => (
                <label key={a.id} className="flex min-h-11 cursor-pointer items-center gap-2 text-navy-800">
                  <input
                    type="checkbox"
                    className="size-5 accent-teal-700"
                    checked={accessoryIds.includes(a.id)}
                    onChange={(e) => setAccessoryIds((ids) => (e.target.checked ? [...ids, a.id] : ids.filter((x) => x !== a.id)))}
                  />
                  {a.name}
                  {a.active ? null : <span className="text-sm text-navy-500">(מושבת)</span>}
                </label>
              ))}
            </div>
          )}
        </fieldset>
        <fieldset data-patient-fit>
          <legend className="mb-1 font-medium text-navy-900">מתאים ל…</legend>
          <p id="patient-fit-hint" className="mb-2 text-sm text-navy-600">
            רשות. מתמלא לבד מהכיסא הראשון, ועוזר להציע כיסא מתאים. לא חוסם שום דבר.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="דגם">
              {(props) => (
                <AppSelect
                  {...props}
                  aria-describedby="patient-fit-hint"
                  value={fitModelId}
                  onChange={setFitModelId}
                  emptyLabel="לא נקבע"
                  options={fitModels.map((m) => ({ value: m.id, label: m.name }))}
                />
              )}
            </Field>
            <Field label="מידה">
              {(props) => (
                <AppSelect
                  {...props}
                  aria-describedby="patient-fit-hint"
                  value={fitSeatSizeId}
                  onChange={setFitSeatSizeId}
                  emptyLabel="לא נקבעה"
                  options={fitSizes.map((z) => ({ value: z.id, label: z.name }))}
                />
              )}
            </Field>
          </div>
        </fieldset>
        {sameNameWarning ? (
          <div role="alert" className="flex gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-950">
            <AlertTriangle aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
            <div className="space-y-2">
              <p>{sameNameWarning}</p>
              <p className="text-sm">אם זה/זו מטופל/ת אחר/ת עם אותו שם, אפשר להמשיך.</p>
              <button type="button" className={buttonClass('secondary')} onClick={() => void continueAnyway()} disabled={isSubmitting}>
                להמשיך בכל זאת
              </button>
            </div>
          </div>
        ) : null}
        </ModalBody>
        <ModalFooter>
          <button type="button" className={buttonClass('secondary')} onClick={onClose}>
            ביטול
          </button>
          <button type="submit" className={buttonClass('primary')} disabled={isSubmitting || Boolean(sameNameWarning)}>
            {isSubmitting ? 'שומרים…' : 'שמירה'}
          </button>
        </ModalFooter>
      </form>
    </Modal>
  );
}

/** After a move: "הדפסת כרטיס שם חדש" (the name label is on the chair). */
export function NewLabelOffer({ patient, onClose }: { patient: PatientListItem; onClose: () => void }) {
  return (
    <Modal open onClose={onClose} title="להדפיס כרטיס שם חדש?">
      <ModalBody className="space-y-4 pt-1">
        <p className="text-navy-800">
          {patient.displayName} עבר/ה למחלקת {patient.departmentName}. כרטיס השם שעל הכיסא מציג עדיין את המחלקה הקודמת.
        </p>
        </ModalBody>
        <ModalFooter>
          <button type="button" className={buttonClass('secondary')} onClick={onClose}>
            לא עכשיו
          </button>
          <Link to={nameLabelsLink([patient.id])} className={buttonClass('primary')} data-autofocus>
            <Printer aria-hidden="true" className="size-5" />
            הדפסת כרטיס שם חדש
          </Link>
        </ModalFooter>
    </Modal>
  );
}
