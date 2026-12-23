import { ASSIGNMENT_MESSAGES, formatSeatSize, type WheelchairDetail } from '@galgalook/shared';
import { Accessibility, ArrowLeftRight, CheckCircle2, PackageOpen, Wrench } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useCan } from '../../auth/useCan.ts';
import { buttonClass } from '../../components/ui.ts';
import { AssignDialog, ReplaceDialog, ReturnDialog } from './AssignmentDialogs.tsx';
import { ChairButton, ChairButtonGroup } from './ChairButtons.tsx';
import { useSendToRepair } from '../repairs/useSendToRepair.ts';
import { useBackFromRepair } from '../repairs/useBackFromRepair.tsx';

/** A button that may be greyed out with the reason under it (also read by screen readers). */
export function ActionButton({
  icon,
  label,
  blocked,
  onClick,
  variant = 'secondary',
}: {
  icon: ReactNode;
  label: string;
  blocked: string | null;
  onClick: () => void;
  variant?: 'primary' | 'secondary';
}) {
  return (
    <>
      <button type="button" className={buttonClass(variant)} disabled={Boolean(blocked)} onClick={onClick}>
        {icon}
        {label}
        {blocked ? <span className="sr-only"> – {blocked}</span> : null}
      </button>
      {blocked ? <BlockedHint text={blocked} /> : null}
    </>
  );
}

/**
 * Why a button is greyed out. In a row of buttons (flex-wrap) it takes its own full-width
 * line under them, so the buttons keep one height and the text never leaves the screen.
 */
export function BlockedHint({ text }: { text: string }) {
  return (
    <p aria-hidden="true" className="basis-full text-sm text-navy-600">
      {text}
    </p>
  );
}

/**
 * The chair page (2026-12-22): the same buttons as the patient window under the chair's place – an assigned chair:
 * "החלפה" (the full replacement) · "למחסן" · "לתיקון" / "חזר מתיקון"; a private chair: only the repair button; a free
 * chair: the dark "שיוך למטופל/ת" (greyed with the reason while in repair) and the repair button beside it. Each button
 * only with its permission; nothing for a retired chair.
 */
export function ChairAssignmentActions({ detail }: { detail: WheelchairDetail }) {
  const canAssign = useCan('assignments.manage');
  const canRepair = useCan('chairs.edit');
  const send = useSendToRepair();
  const back = useBackFromRepair();
  // The dialog keeps what it was opened with: after saving, the page refreshes
  // (the chair is then assigned / back in storage) while the dialog still shows its last step.
  const [open, setOpen] = useState<ReactNode>(null);
  const { wheelchair: w, currentAssignment: a } = detail;
  const close = () => setOpen(null);
  if (w.lifecycle === 'retired') return <>{open}</>;

  const repairButton = canRepair
    ? w.condition === 'in_repair'
      ? <ChairButton key="back" testId="back-from-repair" icon={<CheckCircle2 className="size-5" />} label="חזר מתיקון" onClick={() => void back.run(w)} />
      : <ChairButton key="repair" testId="repair" icon={<Wrench className="size-5" />} label="לתיקון" onClick={() => send(w)} />
    : null;

  let body: ReactNode = null;
  if (!a) {
    const chair = {
      id: w.id,
      assetCode: w.assetCode,
      modelName: detail.model?.name ?? '',
      seatSizeLabel: detail.seatSize ? formatSeatSize(detail.seatSize) : '',
      locationName: detail.location?.name ?? null,
    };
    const blocked = w.condition === 'in_repair' ? ASSIGNMENT_MESSAGES.chairInRepair : null;
    body = (
      <div className="flex flex-wrap gap-2">
        {canAssign ? (
          <button
            type="button"
            className={buttonClass('primary', 'min-h-11 flex-1 whitespace-nowrap')}
            disabled={Boolean(blocked)}
            onClick={() => setOpen(<AssignDialog chair={chair} onClose={close} />)}
            data-chair-action="assign"
          >
            <Accessibility aria-hidden="true" className="size-5" />
            שיוך למטופל/ת
            {blocked ? <span className="sr-only"> – {blocked}</span> : null}
          </button>
        ) : null}
        {repairButton ? <div className="min-w-[8rem] flex-1">{repairButton}</div> : null}
        {canAssign && blocked ? <BlockedHint text={blocked} /> : null}
      </div>
    );
  } else {
    const buttons: ReactNode[] = [];
    if (w.ownership !== 'private' && canAssign) {
      const patient = { id: a.patientId, displayName: a.patientDisplayName, departmentName: a.patientDepartmentName };
      const chair = { id: w.id, assetCode: w.assetCode };
      if (!a.patientLeft) {
        buttons.push(
          <ChairButton key="replace" testId="replace" icon={<ArrowLeftRight className="size-5" />} label="החלפה" onClick={() => setOpen(<ReplaceDialog patient={patient} oldChair={chair} onClose={close} />)} />,
        );
      }
      buttons.push(
        <ChairButton
          key="return"
          testId="return"
          icon={<PackageOpen className="size-5" />}
          label="למחסן"
          onClick={() => setOpen(<ReturnDialog chair={chair} patientDisplayName={a.patientDisplayName} onClose={close} />)}
        />,
      );
    }
    if (repairButton) buttons.push(repairButton);
    body = <ChairButtonGroup assetCode={w.assetCode}>{buttons}</ChairButtonGroup>;
  }
  // The dialog always sits in the same place, so it is not restarted when the buttons change.
  return (
    <>
      {body}
      {open}
      {back.dialog}
    </>
  );
}
