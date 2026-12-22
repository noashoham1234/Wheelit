import { fitLabel, type PatientListItem } from '@galgalook/shared';
import { Accessibility, ArrowLeftRight, CheckCircle2, ChevronLeft, CircleSlash, ClipboardPlus, History, PackageOpen, Pencil, Printer, Wrench } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { useClearWaiting } from '../../api/assignments.ts';
import { useCatalogs } from '../../api/hooks.ts';
import { useCan } from '../../auth/useCan.ts';
import { PrivateTag } from '../../components/ChairTitle.tsx';
import { Modal, ModalBody } from '../../components/Modal.tsx';
import { PlaceDot } from '../../components/PlaceColor.tsx';
import { useToast } from '../../components/toast-context.ts';
import { buttonClass } from '../../components/ui.ts';
import { ReturnDialog, TemporaryChairDialog } from '../assignments/AssignmentDialogs.tsx';
import { AssignFlow } from '../assignments/flow/AssignFlow.tsx';
import { flowPatientOf } from '../assignments/flow/flowLogic.ts';
import { TemporaryTag } from '../assignments/TemporaryTag.tsx';
import { WaitingTag } from '../assignments/WaitingTag.tsx';
import { useBackFromRepair } from '../repairs/useBackFromRepair.tsx';
import { useSendToRepair } from '../repairs/useSendToRepair.ts';
import { RequestDialog, RequestSentTag } from '../requests/RequestParts.tsx';
import { PatientDialog } from './PatientDialog.tsx';
import { OpenPhysioRequestTag, PatientPhysioHistory } from '../physio-requests/PhysioRequestParts.tsx';
import { PresenceTag } from './PresenceTag.tsx';

/**
 * "One door" (2026-12-09): what can be done for a patient – ONE main action ("שיוך כיסא" /
 * "החלפת כיסא" / "החזרת הכיסא למחסן" for a patient who left / a temporary chair) and a short list
 * with icons. The same on the department card, in the patient window and on the patient page.
 * Opening something replaces what is open (`open`), so the flow takes the window's place.
 */

type Open = (node: ReactNode) => void;

export interface MainAction {
  label: string;
  icon: ReactNode;
  run: () => void;
  testId: string;
}

const picked = (p: PatientListItem) => ({ id: p.id, displayName: p.displayName, departmentName: p.departmentName });

/** The one main action for a patient, or null (no permission / nothing to do). */
export function useMainAction(p: PatientListItem, open: Open, close: () => void): MainAction | null {
  const canManage = useCan('assignments.manage');
  if (!canManage) return null;
  const chair = p.currentChair;
  if (chair?.ownership === 'private') {
    // A private chair stays with its owner; while it is in repair the owner may get a temporary chair.
    if (p.temporaryChair) {
      const temp = p.temporaryChair;
      return {
        label: 'החזרת הכיסא הזמני למחסן',
        icon: <PackageOpen aria-hidden="true" className="size-5" />,
        run: () => open(<ReturnDialog chair={temp} patientDisplayName={p.displayName} onClose={close} />),
        testId: 'return-temporary',
      };
    }
    if (chair.status === 'in_repair' && p.active) {
      return {
        label: 'שיוך כיסא זמני',
        icon: <Accessibility aria-hidden="true" className="size-5" />,
        run: () => open(<TemporaryChairDialog patient={picked(p)} onClose={close} />),
        testId: 'temporary',
      };
    }
    return null;
  }
  if (!p.active) {
    return chair
      ? {
          label: 'החזרת הכיסא למחסן',
          icon: <PackageOpen aria-hidden="true" className="size-5" />,
          run: () => open(<ReturnDialog chair={chair} patientDisplayName={p.displayName} onClose={close} />),
          testId: 'return',
        }
      : null;
  }
  return {
    label: chair ? 'החלפת כיסא' : 'שיוך כיסא',
    icon: chair ? <ArrowLeftRight aria-hidden="true" className="size-5" /> : <Accessibility aria-hidden="true" className="size-5" />,
    run: () => open(<AssignFlow patient={flowPatientOf(p)} onClose={close} />),
    testId: chair ? 'replace' : 'assign',
  };
}

/** A main action shown on the card and as the big button of the chair area (2026-12-22): only giving a chair. */
export const isGiveChairAction = (action: MainAction | null): action is MainAction => action?.testId === 'assign' || action?.testId === 'temporary';

/**
 * The one main action. "שיוך כיסא" (a patient without a chair – the one who needs care) and "שיוך כיסא זמני" are
 * dark; every other main action is light with a border, so the eye goes to who needs a chair.
 */
export function MainActionButton({ action, size = 'lg' }: { action: MainAction; size?: 'lg' | 'md' }) {
  return (
    <button
      type="button"
      onClick={action.run}
      data-main-action={action.testId}
      className={buttonClass(isGiveChairAction(action) ? 'primary' : 'secondary', `w-full justify-center ${size === 'lg' ? 'min-h-12 text-lg' : 'min-h-12'}`)}
    >
      {action.icon}
      {action.label}
    </button>
  );
}

/**
 * The chair band – ONE compact line since 2026-12-22: "WC-22 · כורסת דיאליזה · 45X45" (the code bold; the line wraps
 * between words, never cut). Green = a working chair; orange with a wrench + the word "בתיקון" = in repair; "פרטי"
 * stays on the line. No chair = grey "אין כיסא" (the patient window / page; a card shows only "שיוך כיסא"). `grip` =
 * the drag handle (computers, while "כיסאות פנויים" is open).
 */
export function ChairBand({ p, grip }: { p: PatientListItem; grip?: ReactNode }) {
  const chair = p.currentChair;
  if (chair) {
    const repair = chair.status === 'in_repair';
    return (
      <div
        className={`flex min-h-11 items-center gap-2 rounded-xl px-3 py-1.5 ring-1 ring-inset ${
          repair ? 'bg-orange-50 text-orange-950 ring-orange-300' : 'bg-emerald-50 text-emerald-950 ring-emerald-300'
        }`}
        data-chair-band="chair"
        data-chair-state={repair ? 'repair' : 'ready'}
      >
        {grip}
        {repair ? (
          <Wrench aria-hidden="true" className="size-5 shrink-0 text-orange-800" />
        ) : (
          <Accessibility aria-hidden="true" className="size-5 shrink-0 text-emerald-800" />
        )}
        <span className="min-w-0 flex-1 leading-snug [overflow-wrap:normal]">
          <span className="font-bold whitespace-nowrap" data-band-code>
            <span className="ltr-nums">{chair.assetCode}</span>
          </span>
          <span data-band-model>
            {' · '}
            {chair.modelName} · <span className="ltr-nums whitespace-nowrap">{chair.seatSizeLabel}</span>
          </span>
        </span>
        {repair || chair.ownership === 'private' ? (
          <span className="flex shrink-0 flex-wrap items-center justify-end gap-1.5" data-band-tags>
            {chair.ownership === 'private' ? <PrivateTag /> : null}
            {repair ? <span className="text-sm font-bold text-orange-900">בתיקון</span> : null}
          </span>
        ) : null}
      </div>
    );
  }
  const request = p.activeRequest;
  return (
    <div className="flex min-h-11 items-center gap-2 rounded-xl bg-slate-50 px-3 py-1.5 font-semibold text-slate-700 ring-1 ring-slate-300 ring-inset ring-dashed" data-chair-band="none">
      <CircleSlash aria-hidden="true" className="size-5 shrink-0 text-slate-500" />
      <span>{request && p.active ? 'אין כיסא · בקשה נשלחה' : 'אין כיסא'}</span>
    </div>
  );
}

/**
 * The temporary chair (a private chair in repair) as a second compact line: "זמני" + code · model · size. In the
 * window it links to the chair and has "החזרה למחסן" next to it (2026-12-22: moved there from the card).
 */
export function TemporaryLine({ p, link = false, onReturn }: { p: PatientListItem; link?: boolean; onReturn?: () => void }) {
  const temp = p.temporaryChair;
  if (!temp) return null;
  const text = (
    <>
      <span className="ltr-nums font-bold">{temp.assetCode}</span> · {temp.modelName} · <span className="ltr-nums whitespace-nowrap">{temp.seatSizeLabel}</span>
    </>
  );
  return (
    <div className="flex min-h-11 flex-wrap items-center gap-2 rounded-xl bg-violet-50/60 px-3 py-1.5 ring-1 ring-violet-200 ring-inset" data-temporary-chair>
      <TemporaryTag short />
      <span className="min-w-0 flex-1 leading-snug text-navy-950 [overflow-wrap:normal]">
        {link ? (
          <Link to={`/wheelchairs/${temp.id}`} className="underline underline-offset-2">
            {text}
          </Link>
        ) : (
          text
        )}
      </span>
      {onReturn ? (
        <button type="button" data-chair-action="return-temporary" onClick={onReturn} className={buttonClass('secondary', 'min-h-10! shrink-0 px-3! text-sm!')}>
          <PackageOpen aria-hidden="true" className="size-4" />
          החזרה למחסן
        </button>
      ) : null}
    </div>
  );
}

function ChairButton({ icon, label, onClick, testId }: { icon: ReactNode; label: string; onClick: () => void; testId: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-chair-action={testId}
      className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-navy-200 bg-white px-1 text-sm font-semibold whitespace-nowrap text-navy-900 hover:bg-navy-50"
    >
      <span aria-hidden="true" className="text-teal-800">
        {icon}
      </span>
      {label}
    </button>
  );
}

const GRID_COLS = ['', 'grid-cols-1', 'grid-cols-2', 'grid-cols-3'] as const;

/**
 * "הכיסא" in the patient window and on the patient page (2026-12-22): the chair line and, under it, what can be done
 * with the chair – an institution chair: "החלפה" (the full replacement with "מה עם הכיסא הקודם?") · "למחסן" ·
 * "לתיקון" / "חזר מתיקון"; a private chair: only the repair button, and the temporary chair's line with "החזרה
 * למחסן" (or the dark "שיוך כיסא זמני" while it is in repair without one); no chair: grey "אין כיסא" and the dark
 * "שיוך כיסא". Each button only with its permission; the server rules are unchanged.
 */
export function ChairArea({ p, open, close }: { p: PatientListItem; open: Open; close: () => void }) {
  const canManage = useCan('assignments.manage');
  const canRepair = useCan('chairs.edit');
  const main = useMainAction(p, open, close);
  const send = useSendToRepair();
  const back = useBackFromRepair();
  const chair = p.currentChair;
  const buttons: ReactNode[] = [];
  if (chair) {
    const institution = chair.ownership !== 'private';
    if (institution && canManage && p.active) {
      buttons.push(
        <ChairButton key="replace" testId="replace" icon={<ArrowLeftRight className="size-5" />} label="החלפה" onClick={() => open(<AssignFlow patient={flowPatientOf(p)} onClose={close} />)} />,
      );
    }
    if (institution && canManage) {
      buttons.push(
        <ChairButton
          key="return"
          testId="return"
          icon={<PackageOpen className="size-5" />}
          label="למחסן"
          onClick={() => open(<ReturnDialog chair={chair} patientDisplayName={p.displayName} onClose={close} />)}
        />,
      );
    }
    if (canRepair) {
      buttons.push(
        chair.status === 'in_repair' ? (
          <ChairButton key="back" testId="back-from-repair" icon={<CheckCircle2 className="size-5" />} label="חזר מתיקון" onClick={() => void back.run(chair)} />
        ) : (
          <ChairButton key="repair" testId="repair" icon={<Wrench className="size-5" />} label="לתיקון" onClick={() => send(chair)} />
        ),
      );
    }
  }
  const temp = p.temporaryChair;
  return (
    <div className="space-y-2" data-chair-area>
      {chair ? (
        <Link to={`/wheelchairs/${chair.id}`} className="block rounded-xl hover:opacity-90" aria-label={`כיסא ${chair.modelName} · ${chair.seatSizeLabel} (${chair.assetCode})`}>
          <ChairBand p={p} />
        </Link>
      ) : (
        <ChairBand p={p} />
      )}
      {buttons.length ? (
        <div role="group" aria-label={`פעולות על הכיסא ${chair!.assetCode}`} className={`grid gap-2 ${GRID_COLS[buttons.length]}`}>
          {buttons}
        </div>
      ) : null}
      {temp ? (
        <TemporaryLine
          p={p}
          link
          onReturn={canManage ? () => open(<ReturnDialog chair={temp} patientDisplayName={p.displayName} onClose={close} />) : undefined}
        />
      ) : null}
      {isGiveChairAction(main) ? <MainActionButton action={main} size="md" /> : null}
      {!chair && p.activeRequest && p.active ? (
        <RequestSentTag request={p.activeRequest} patientName={p.displayName} onAssignAnyway={main?.testId === 'assign' ? main.run : undefined} />
      ) : null}
      {back.dialog}
    </div>
  );
}

function ActionItem({ icon, label, onClick, to, testId }: { icon: ReactNode; label: string; onClick?: () => void; to?: string; testId: string }) {
  const className = 'flex min-h-11 w-full items-center gap-3 rounded-xl px-2 text-start font-medium text-navy-900 hover:bg-navy-50';
  const content = (
    <>
      <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-navy-50 text-teal-800">
        {icon}
      </span>
      <span className="flex-1">{label}</span>
      <ChevronLeft aria-hidden="true" className="size-5 text-navy-400" />
    </>
  );
  return (
    <li data-patient-action={testId}>
      {to ? (
        <Link to={to} className={className}>
          {content}
        </Link>
      ) : (
        <button type="button" onClick={onClick} className={className}>
          {content}
        </button>
      )}
    </li>
  );
}

/**
 * The list of actions ON THE PATIENT (patient window and patient page, 2026-12-22): עריכת פרטים, הדפסת מדבקת שם,
 * בקשה לכיסא, לא צריך/ה כיסא (while waiting) and, in the window, "היסטוריה ופרטים מלאים" (the patient page). What is
 * done with the chair is in `ChairArea`.
 */
export function PatientActions({
  p,
  open,
  close,
  withPageLink = false,
  onMovedWithChair,
}: {
  p: PatientListItem;
  open: Open;
  close: () => void;
  withPageLink?: boolean;
  onMovedWithChair?: (saved: PatientListItem) => void;
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const canManage = useCan('assignments.manage');
  const canEdit = useCan('patients.edit');
  const canPrint = useCan('labels.print');
  const canRequest = useCan('requests.create');
  const clearWaiting = useClearWaiting();
  const chair = p.currentChair;
  const items: ReactNode[] = [];

  if (canEdit) {
    items.push(
      <ActionItem key="edit" testId="edit" icon={<Pencil className="size-5" />} label="עריכת פרטים" onClick={() => open(<PatientDialog patient={p} onClose={close} onMovedWithChair={onMovedWithChair} />)} />,
    );
  }
  if (canPrint) {
    items.push(<ActionItem key="label" testId="label" icon={<Printer className="size-5" />} label="הדפסת מדבקת שם" onClick={() => navigate(`/labels?patients=${p.id}`)} />);
  }
  if (canRequest && p.active && !p.activeRequest) {
    items.push(
      <ActionItem key="request" testId="request" icon={<ClipboardPlus className="size-5" />} label="בקשה לכיסא" onClick={() => open(<RequestDialog patient={picked(p)} onClose={close} />)} />,
    );
  }
  if (canManage && p.waitingSince && !chair) {
    items.push(
      <ActionItem
        key="not-needed"
        testId="not-needed"
        icon={<CircleSlash className="size-5" />}
        label="לא צריך/ה כיסא"
        onClick={() =>
          void clearWaiting.mutateAsync(p.id).then(
            () => toast.show(`${p.displayName} כבר לא מחכה לכיסא.`, 'success'),
            () => toast.show('הפעולה נכשלה. נסו שוב.', 'error'),
          )
        }
      />,
    );
  }
  if (withPageLink) items.push(<ActionItem key="page" testId="page" icon={<History className="size-5" />} label="היסטוריה ופרטים מלאים" to={`/patients/${p.id}`} />);

  return (
    <div data-patient-actions>{items.length ? <ul className="space-y-0.5">{items}</ul> : null}</div>
  );
}

/**
 * "חלון המטופל/ת" (click on a card; 2026-12-22): the facts (department, accessories, "מתאים ל…"), the box "הכיסא" with
 * what can be done with the chair, and the list of actions on the patient. A phone shows the usual case without
 * scrolling.
 */
export function PatientWindow({ p, open, close, onMovedWithChair }: { p: PatientListItem; open: Open; close: () => void; onMovedWithChair?: (saved: PatientListItem) => void }) {
  const catalogs = useCatalogs();
  const color = catalogs.data?.locations.find((l) => l.departmentId === p.departmentId)?.color;
  const row = 'grid grid-cols-[6.5rem_1fr] gap-2 py-1';
  return (
    <Modal open onClose={close} title={p.displayName} placement="panel">
      <ModalBody className="space-y-3">
        <div data-patient-window className="space-y-2">
          <dl className="divide-y divide-navy-100">
            <div className={row}>
              <dt className="font-medium text-navy-700">מחלקה</dt>
              <dd className="flex flex-wrap items-center gap-2 text-navy-950">
                {color ? <PlaceDot color={color} /> : null}
                {p.departmentName}
                <PresenceTag presence={p.presence} />
                {p.waitingSince && !p.currentChair ? <WaitingTag /> : null}
                <OpenPhysioRequestTag patientId={p.id} />
              </dd>
            </div>
            <div className={row}>
              <dt className="font-medium text-navy-700">ציוד נלווה</dt>
              <dd className="text-navy-950">{p.accessories.length ? p.accessories.map((a) => a.name).join(', ') : 'ללא'}</dd>
            </div>
            <div className={row}>
              <dt className="font-medium text-navy-700">מתאים ל…</dt>
              <dd className="text-navy-950" data-window-fit>
                {fitLabel(p.fit) ?? 'לא נקבע'}
              </dd>
            </div>
          </dl>
          <section aria-labelledby="window-chair" className="space-y-2 rounded-2xl border border-navy-100 p-2.5">
            <h3 id="window-chair" className="text-sm font-semibold text-navy-700">
              הכיסא
            </h3>
            <ChairArea p={p} open={open} close={close} />
          </section>
          <PatientActions p={p} open={open} close={close} withPageLink onMovedWithChair={onMovedWithChair} />
          <PatientPhysioHistory patientId={p.id} folded />
        </div>
      </ModalBody>
    </Modal>
  );
}
