import { urgencyLabel, type PatientActiveRequest } from '@galgalook/shared';

/**
 * The patient has an active chair request: shown in the confirmation, with a mild warning when the
 * chair is not the requested model + size. A note only – since 2026-12-08 assigning never marks the
 * request "התקבל" (a new chair added for it does, or the physio manager / management by hand).
 */
export function RequestQuestion({ request, chair }: { request: PatientActiveRequest; chair: { modelName: string; seatSizeLabel: string } }) {
  const matches = chair.modelName === request.modelName && chair.seatSizeLabel === request.seatSizeLabel;
  return (
    <div className="space-y-2 rounded-lg border border-navy-200 p-3" data-request-note>
      <p className="text-navy-800">
        למטופל/ת יש בקשה לכיסא <strong>{request.modelName}</strong> · <span className="ltr-nums">{request.seatSizeLabel}</span> (
        דחיפות: {urgencyLabel(request.urgency)}).
      </p>
      {matches ? null : (
        <p role="note" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950 ring-1 ring-amber-200">
          הדגם או המידה של הכיסא שנבחר שונים מהבקשה. אפשר להמשיך.
        </p>
      )}
    </div>
  );
}
