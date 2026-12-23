import {
  IMAGE_LIMITS,
  INSTITUTION_DEFAULTS,
  LABEL_BACKGROUND_LABELS,
  LABEL_BACKGROUND_MODES,
  type InstitutionSettings,
  type LabelBackgroundMode,
  type NameLabelPatient,
} from '@galgalook/shared';
import { ImageUp, RotateCcw, Trash2 } from 'lucide-react';
import { useId, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ApiError } from '../../api/http.ts';
import { useInstitutionSettings, useSaveInstitutionSettings } from '../../api/institution.ts';
import { Field } from '../../components/Field.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { ErrorState, LoadingState } from '../../components/States.tsx';
import { useToast } from '../../components/toast-context.ts';
import { buttonClass, cardClass, inputClass } from '../../components/ui.ts';
import { NAME_LABEL, nameLabelItems } from '../../labels/nameLabels.ts';
import { PagePreview } from '../../labels/PagePreview.tsx';
import { SCREENS } from '../../app/screens.ts';

/** A fictional patient, only for the preview. */
const SAMPLE: NameLabelPatient = {
  id: 'sample',
  firstName: 'מטופל/ת',
  lastName: 'הדגמה',
  firstNameEn: 'Patient',
  lastNameEn: 'Hadgama',
  displayName: 'הדגמה מטופל/ת',
  departmentName: 'ספיר',
  englishName: 'HADGAMA PATIENT',
  firstNameEnAuto: false,
  lastNameEnAuto: false,
  accessories: ['כרית ויסקואלסטית'],
};

const MB = (bytes: number) => `${bytes / 1_000_000} MB`;

function readImage(file: File, maxBytes: number): Promise<string> {
  if (!['image/png', 'image/jpeg'].includes(file.type)) return Promise.reject(new Error('יש לבחור תמונה מסוג PNG או JPG'));
  if (file.size > maxBytes) return Promise.reject(new Error(`התמונה גדולה מדי (עד ${MB(maxBytes)})`));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('לא ניתן היה לקרוא את הקובץ'));
    reader.readAsDataURL(file);
  });
}

/** Upload / replace / remove one picture, with a small preview. */
function ImagePicker({
  label,
  hint,
  value,
  maxBytes,
  onChange,
  error,
}: {
  label: string;
  hint: string;
  value: string | null;
  maxBytes: number;
  onChange: (value: string | null) => void;
  error?: string;
}) {
  const id = useId();
  const [localError, setLocalError] = useState<string | null>(null);
  const shownError = localError ?? error;
  return (
    <div className="space-y-2">
      <p id={`${id}-label`} className="font-medium text-navy-900">
        {label}
      </p>
      <p id={`${id}-hint`} className="text-sm text-navy-600">
        {hint}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex h-24 w-40 items-center justify-center overflow-hidden rounded-lg bg-[repeating-conic-gradient(#eef2f6_0%_25%,#fff_0%_50%)] bg-[length:16px_16px] ring-1 ring-navy-200">
          {value ? <img src={value} alt={`${label} – תצוגה`} className="max-h-full max-w-full object-contain" /> : <span className="text-sm text-navy-500">לא הועלתה תמונה</span>}
        </div>
        <label className={`${buttonClass('secondary')} cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-teal-600`}>
          <ImageUp aria-hidden="true" className="size-5" />
          {value ? 'החלפת תמונה' : 'העלאת תמונה'}
          <input
            type="file"
            accept="image/png,image/jpeg"
            className="sr-only"
            aria-labelledby={`${id}-label`}
            aria-describedby={`${id}-hint${shownError ? ` ${id}-error` : ''}`}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              setLocalError(null);
              readImage(file, maxBytes).then(onChange, (err: Error) => setLocalError(err.message));
            }}
          />
        </label>
        {value ? (
          <button type="button" className={buttonClass('ghost')} onClick={() => onChange(null)}>
            <Trash2 aria-hidden="true" className="size-5" />
            הסרה
          </button>
        ) : null}
      </div>
      {shownError ? (
        <p id={`${id}-error`} role="alert" className="text-sm font-medium text-red-700">
          {shownError}
        </p>
      ) : null}
    </div>
  );
}

function ColorField({ label, value, onChange, defaultValue }: { label: string; value: string; onChange: (v: string) => void; defaultValue: string }) {
  return (
    <Field label={label}>
      {(p) => (
        <div className="flex flex-wrap items-center gap-3">
          <input {...p} type="color" value={value} onChange={(e) => onChange(e.target.value)} className="h-11 w-16 cursor-pointer rounded-lg border border-navy-200 bg-white p-1" />
          <span className="ltr-nums text-navy-700">{value}</span>
          {value !== defaultValue ? (
            <button type="button" className={buttonClass('ghost', 'text-sm')} onClick={() => onChange(defaultValue)}>
              <RotateCcw aria-hidden="true" className="size-4" />
              חזרה לצבע המקורי
            </button>
          ) : null}
        </div>
      )}
    </Field>
  );
}

function SettingsForm({ settings }: { settings: InstitutionSettings }) {
  const save = useSaveInstitutionSettings();
  const toast = useToast();
  const [name, setName] = useState(settings.name ?? '');
  const [logo, setLogo] = useState(settings.logo);
  const [background, setBackground] = useState(settings.background);
  const [backgroundMode, setBackgroundMode] = useState<LabelBackgroundMode>(settings.backgroundMode);
  const [backgroundColor, setBackgroundColor] = useState(settings.backgroundColor ?? INSTITUTION_DEFAULTS.backgroundColor);
  const [stripColor, setStripColor] = useState(settings.stripColor);
  const [departmentColor, setDepartmentColor] = useState(settings.departmentColor);
  const [maintenanceFormUrl, setMaintenanceFormUrl] = useState(settings.maintenanceFormUrl ?? '');
  const [coordinator, setCoordinator] = useState({
    name: settings.accessibilityCoordinator.name ?? '',
    phone: settings.accessibilityCoordinator.phone ?? '',
    email: settings.accessibilityCoordinator.email ?? '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  // One label in its design size (A5 landscape); printed a little smaller.
  const preview = useMemo(
    () => ({
      widthMm: NAME_LABEL.designWidthMm,
      heightMm: NAME_LABEL.labelHeightMm,
      items: nameLabelItems(SAMPLE, { logo, background, backgroundMode, backgroundColor, stripColor, departmentColor }, 0),
    }),
    [logo, background, backgroundMode, backgroundColor, stripColor, departmentColor],
  );

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setErrors({});
    setFormError(null);
    try {
      await save.mutateAsync({
        name,
        stripColor,
        departmentColor,
        maintenanceFormUrl,
        accessibilityCoordinator: coordinator,
        backgroundMode,
        backgroundColor: backgroundMode === 'color' ? backgroundColor : (settings.backgroundColor ?? null),
        // Only changed pictures are sent (a picture can be a few MB).
        ...(logo !== settings.logo ? { logo } : {}),
        ...(background !== settings.background ? { background } : {}),
      });
      toast.show('נשמר.', 'success');
    } catch (error) {
      if (!(error instanceof ApiError)) return setFormError('השמירה נכשלה. נסו שוב.');
      if (error.fieldErrors.length) setErrors(Object.fromEntries(error.fieldErrors.map((e) => [e.path, e.message])));
      else setFormError(error.message);
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
      <div className="space-y-6">
        <section className={`${cardClass} space-y-5 p-4 sm:p-6`} aria-labelledby="institution-title">
          <h2 id="institution-title" className="text-lg font-bold text-navy-950">
            המוסד
          </h2>
          {formError ? (
            <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-red-900">
              {formError}
            </p>
          ) : null}
          <Field label="שם המוסד" error={errors.name}>
            {(p) => <input {...p} value={name} onChange={(e) => setName(e.target.value)} className={inputClass} autoComplete="off" />}
          </Field>
          <ImagePicker
            label="לוגו"
            hint={`PNG או JPG, עד ${MB(IMAGE_LIMITS.logo)}. מומלץ רקע שקוף ורוחב של 1000 פיקסלים לפחות. מודפס בפינה השמאלית התחתונה של כרטיס השם.`}
            value={logo}
            maxBytes={IMAGE_LIMITS.logo}
            onChange={setLogo}
            error={errors.logo}
          />
          {/* 4R-d: "שליחה לתיקון" opens this form; empty = the chair is only marked "בתיקון". */}
          <Field label="קישור לטופס התחזוקה" hint="רשות. כתובת מלאה שמתחילה ב-https://" error={errors.maintenanceFormUrl}>
            {(p) => (
              <input
                {...p}
                type="url"
                dir="ltr"
                value={maintenanceFormUrl}
                onChange={(e) => setMaintenanceFormUrl(e.target.value)}
                className={`${inputClass} text-left`}
                autoComplete="off"
                placeholder="https://"
              />
            )}
          </Field>
        </section>

        {/* 6c: the coordinator's details are shown on the public "הצהרת נגישות" page. */}
        <section className={`${cardClass} space-y-5 p-4 sm:p-6`} aria-labelledby="accessibility-title" data-accessibility-settings>
          <div>
            <h2 id="accessibility-title" className="text-lg font-bold text-navy-950">
              הצהרת נגישות
            </h2>
            <p className="text-sm text-navy-600">
              פרטי רכז/ת הנגישות של המוסד מופיעים בדף{' '}
              <Link to="/accessibility" className="font-medium text-teal-800 underline underline-offset-2">
                הצהרת נגישות
              </Link>
              . כל השדות רשות.
            </p>
          </div>
          <Field label="שם רכז/ת הנגישות" error={errors['accessibilityCoordinator.name']}>
            {(p) => <input {...p} value={coordinator.name} onChange={(e) => setCoordinator({ ...coordinator, name: e.target.value })} className={inputClass} autoComplete="off" />}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="טלפון" error={errors['accessibilityCoordinator.phone']}>
              {(p) => (
                <input
                  {...p}
                  type="tel"
                  dir="ltr"
                  value={coordinator.phone}
                  onChange={(e) => setCoordinator({ ...coordinator, phone: e.target.value })}
                  className={`${inputClass} text-right`}
                  autoComplete="off"
                />
              )}
            </Field>
            <Field label='דוא"ל' error={errors['accessibilityCoordinator.email']}>
              {(p) => (
                <input
                  {...p}
                  type="email"
                  dir="ltr"
                  value={coordinator.email}
                  onChange={(e) => setCoordinator({ ...coordinator, email: e.target.value })}
                  className={`${inputClass} text-right`}
                  autoComplete="off"
                />
              )}
            </Field>
          </div>
        </section>

        <section className={`${cardClass} space-y-5 p-4 sm:p-6`} aria-labelledby="name-label-title">
          <h2 id="name-label-title" className="text-lg font-bold text-navy-950">
            כרטיס שם
          </h2>
          <fieldset>
            <legend className="mb-2 font-medium text-navy-900">רקע הכרטיס</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {LABEL_BACKGROUND_MODES.map((mode) => (
                <label
                  key={mode}
                  className={`flex min-h-12 cursor-pointer items-center gap-2 rounded-lg border-2 px-3 font-medium ${
                    backgroundMode === mode ? 'border-teal-700 bg-teal-50 text-navy-950' : 'border-navy-200 bg-white text-navy-800 hover:bg-navy-50'
                  }`}
                >
                  <input type="radio" name="label-background" className="size-5 accent-teal-700" checked={backgroundMode === mode} onChange={() => setBackgroundMode(mode)} />
                  {LABEL_BACKGROUND_LABELS[mode]}
                </label>
              ))}
            </div>
            {errors.backgroundColor ? <p className="mt-1.5 text-sm font-medium text-red-700">{errors.backgroundColor}</p> : null}
          </fieldset>
          {backgroundMode === 'color' ? (
            <ColorField label="צבע רקע" value={backgroundColor} onChange={setBackgroundColor} defaultValue={INSTITUTION_DEFAULTS.backgroundColor} />
          ) : null}
          {backgroundMode === 'image' ? (
            <ImagePicker
              label="תמונת רקע"
              hint={`PNG או JPG, עד ${MB(IMAGE_LIMITS.background)}. מודפסת שקופה למחצה.`}
              value={background}
              maxBytes={IMAGE_LIMITS.background}
              onChange={setBackground}
              error={errors.background}
            />
          ) : null}
          <ColorField label="צבע הפס העליון" value={stripColor} onChange={setStripColor} defaultValue={INSTITUTION_DEFAULTS.stripColor} />
          <ColorField label="צבע שם המחלקה" value={departmentColor} onChange={setDepartmentColor} defaultValue={INSTITUTION_DEFAULTS.departmentColor} />
        </section>

        <button type="submit" className={buttonClass('primary')} disabled={save.isPending}>
          {save.isPending ? 'שומרים…' : 'שמירה'}
        </button>
      </div>

      <section aria-labelledby="settings-preview-title" className="space-y-3">
        <h2 id="settings-preview-title" className="text-lg font-bold text-navy-950">
          תצוגה מקדימה (מטופל/ת לדוגמה)
        </h2>
        <PagePreview page={preview} />
      </section>
    </form>
  );
}

/** "הגדרות מוסד" – physio manager only (the page and the server check it). */
export function InstitutionSettingsPage() {
  const settings = useInstitutionSettings();
  return (
    <>
      <PageHeader title={SCREENS.institution.label} />
      {settings.isPending ? (
        <LoadingState />
      ) : settings.isError ? (
        <ErrorState onRetry={() => void settings.refetch()} />
      ) : (
        <SettingsForm key={settings.data.updatedAt ?? 'new'} settings={settings.data} />
      )}
    </>
  );
}
