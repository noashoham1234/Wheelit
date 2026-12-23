import { useState } from 'react';
import { usePatientViews } from '../../api/assignments.ts';
import { useCan } from '../../auth/useCan.ts';
import { ErrorState, LoadingState } from '../../components/States.tsx';
import { Fold } from '../../components/Fold.tsx';
import { roleLabels } from '../../i18n/he.ts';
import { formatDateTime } from '../../lib/format.ts';

/**
 * "מי צפה בדף" (Phase 6d, user decision 2026-12-13: in the patient page): who opened this page and
 * when – only for the physio manager (`patients.views`, 2026-12-23); nothing at all for others.
 * Closed by default; the list is loaded when it is opened.
 */
export function PatientViewsSection({ patientId }: { patientId: string }) {
  const allowed = useCan('patients.views');
  const [open, setOpen] = useState(false);
  const views = usePatientViews(patientId, allowed && open);
  if (!allowed) return null;
  return (
    <Fold title="מי צפה בדף" testId="data-patient-views" onToggle={setOpen}>
      <div>
        {!open ? null : views.isPending ? (
          <LoadingState label="טוען…" />
        ) : views.isError ? (
          <ErrorState onRetry={() => void views.refetch()} />
        ) : views.data.items.length === 0 ? (
          <p className="text-navy-600">אף אחד עוד לא פתח את הדף.</p>
        ) : (
          <>
            <ul className="divide-y divide-navy-100" data-patient-view-rows>
              {views.data.items.map((v, i) => (
                <li key={`${v.viewedAt}-${i}`} className="flex flex-wrap items-center justify-between gap-2 py-2" data-patient-view>
                  <span className="font-medium text-navy-900">
                    {v.userName} <span className="font-normal text-navy-600">· {roleLabels[v.role]}</span>
                  </span>
                  <span className="ltr-nums text-sm text-navy-700">{formatDateTime(v.viewedAt)}</span>
                </li>
              ))}
            </ul>
            {views.data.total > views.data.items.length ? (
              <p className="mt-2 text-sm text-navy-600">
                מוצגות {views.data.items.length} הצפיות האחרונות מתוך {views.data.total}.
              </p>
            ) : null}
          </>
        )}
      </div>
    </Fold>
  );
}
