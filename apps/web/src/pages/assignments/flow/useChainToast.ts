import { chainToastText, type ChainResult } from '@galgalook/shared';
import { useNavigate } from 'react-router';
import { useInstitutionSettings } from '../../../api/institution.ts';
import { useToast } from '../../../components/toast-context.ts';
import { openMaintenanceForm } from '../../repairs/maintenanceForm.ts';
import { useCanOfferNameLabel } from '../useCanOfferNameLabel.ts';

/** How long the message with the name-label lines stays. */
const CHAIN_TOAST_MS = 10000;

/** The message after saving: what moved, and what to do with the name labels (labels belong to the patients). */
export function useChainToast() {
  const toast = useToast();
  const navigate = useNavigate();
  const canPrint = useCanOfferNameLabel();
  const formUrl = useInstitutionSettings().data?.maintenanceFormUrl ?? null;
  return (r: ChainResult) => {
    const first = r.steps[0]!;
    // Two short lines (user, 2026-12-10): what happened, then what to do with the name label.
    const { message, details } = chainToastText(r);
    const firstLabel = r.steps.find((s) => s.firstChair);
    // The old chair went to storage needing repair: the maintenance form first (4R-d).
    const repairForm = r.returned?.condition === 'in_repair' && formUrl ? formUrl : null;
    toast.show(message, 'success', {
      details,
      action: repairForm
        ? { label: 'פתיחת טופס התחזוקה', onClick: () => openMaintenanceForm(repairForm), variant: 'button', icon: 'open' }
        : !canPrint
        ? undefined
        : firstLabel
          ? { label: 'הדפסת כרטיס שם', onClick: () => navigate(`/labels?patients=${firstLabel.patientId}`), variant: 'button', icon: 'print' }
          : { label: 'הכרטיס אבד? הדפסה', onClick: () => navigate(`/labels?patients=${first.patientId}`), variant: 'link', icon: 'print' },
      durationMs: CHAIN_TOAST_MS,
    });
  };
}
