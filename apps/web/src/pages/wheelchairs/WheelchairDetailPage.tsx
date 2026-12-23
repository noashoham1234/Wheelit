import { ageInYears, formatPlaceWithFloor, formatSeatSize } from '@galgalook/shared';
import { RETIRE_ASSIGNED_MESSAGE } from '@galgalook/shared';
import { Archive, ChevronDown, Pencil, Printer, QrCode } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useWheelchair } from '../../api/hooks.ts';
import { useCan } from '../../auth/useCan.ts';
import { NotFoundError } from '../../api/types.ts';
import { PrivateTag } from '../../components/ChairTitle.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { PlaceDot } from '../../components/PlaceColor.tsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.tsx';
import { StatusBadge } from '../../components/StatusBadge.tsx';
import { cardClass } from '../../components/ui.ts';
import { armrestLabels, common, footrestLabels } from '../../i18n/he.ts';
import { formatDate } from '../../lib/format.ts';
import { ChairAssignmentActions } from '../assignments/ChairAssignmentActions.tsx';
import { LeftTag } from '../assignments/history.tsx';
import { ChairQrSection } from './ChairQrSection.tsx';
import { RetireDialog, RetiredNotice } from './RetireChair.tsx';
import { ChairHistory } from './ChairHistory.tsx';
import { ActionMenu, type ActionMenuItem } from '../../components/ActionMenu.tsx';
import { Modal, ModalBody } from '../../components/Modal.tsx';

function Specs({ rows }: { rows: Array<[string, ReactNode]> }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {rows.map(([label, value]) => (
        <div key={label} className="border-b border-navy-50 pb-2">
          <dt className="text-sm text-navy-600">{label}</dt>
          <dd className="font-medium text-navy-950">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A <details> section that opens with an arrow pointing down (2026-12-22, was a ◄ marker). */
function Fold({ title, children, testId }: { title: string; children: ReactNode; testId: string }) {
  return (
    <details className={`${cardClass} group p-4 sm:p-6`} {...{ [testId]: '' }}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-lg font-bold text-navy-950 [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown aria-hidden="true" className="size-5 shrink-0 text-navy-500 transition-transform group-open:rotate-180" />
      </summary>
      <div className="mt-4">{children}</div>
    </details>
  );
}

/**
 * The chair page – one layout on a computer and a phone (2026-12-22): the title "WC-31" with its state tag and, under it,
 * "דגם · מידה"; ⋮ by the title (עריכה, הדפסת ברקוד, ברקוד / החלפת ברקוד, הוצאה משימוש – each with its permission);
 * the card "איפה הכיסא" (the place with its color, "אצל [patient]") with the same buttons as the patient window; then
 * "פרטים נוספים" and "היסטוריה", which open on click.
 */
export function WheelchairDetailPage() {
  const { id } = useParams();
  const { data, isPending, isError, error, refetch } = useWheelchair(id);
  const canEditChairs = useCan('chairs.edit');
  const canPrint = useCan('labels.print');
  const canRetire = useCan('chairs.retire');
  const canRotate = useCan('qr.rotate');
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<'qr' | 'retire' | null>(null);

  if (isPending) return <><LoadingState label="טוען פרטי כיסא…" /></>;
  if (isError) {
    return (
      <>
        {error instanceof NotFoundError ? (
          <EmptyState title="הכיסא לא נמצא" description="ייתכן שהקישור שגוי. אפשר לחפש את הכיסא ברשימה." />
        ) : (
          <ErrorState onRetry={() => void refetch()} />
        )}
      </>
    );
  }

  const { wheelchair: w, status, model, seatSize, location, currentAssignment } = data;
  // An assigned chair in repair shows both tags (as in the list).
  const statuses = status === 'in_repair' && currentAssignment ? (['assigned', 'in_repair'] as const) : ([status] as const);

  const allExtraRows: Array<[string, ReactNode]> = [
    ['יצרן', w.manufacturer],
    ['מספר סידורי', w.serialNumber && <span key="sn" className="ltr-nums">{w.serialNumber}</span>],
    ['תאריך רכישה', w.acquisitionDate && <span key="ad" className="ltr-nums">{formatDate(w.acquisitionDate)}</span>],
    ['גיל (מחושב)', w.acquisitionDate && common.years(ageInYears(w.acquisitionDate))],
    ['משענת רגליים', w.footrestType && footrestLabels[w.footrestType]],
    ['משענת ידיים', w.armrestType && armrestLabels[w.armrestType]],
    ['הערות', w.notes],
  ];
  const extraRows = allExtraRows.filter((row) => Boolean(row[1]));

  const menuItems: ActionMenuItem[] = [];
  if (canEditChairs) menuItems.push({ label: 'עריכה', icon: Pencil, onSelect: () => navigate(`/wheelchairs/${w.id}/edit`) });
  if (canPrint) menuItems.push({ label: 'הדפסת ברקוד', icon: Printer, onSelect: () => navigate(`/labels?chairs=${w.id}`) });
  // The barcode window (it holds the replacement for those who may replace it).
  menuItems.push({ label: canRotate ? 'החלפת ברקוד' : 'ברקוד הכיסא', icon: QrCode, onSelect: () => setDialog('qr') });
  if (canRetire && w.lifecycle !== 'retired') {
    menuItems.push({
      label: 'הוצאה משימוש',
      icon: Archive,
      danger: true,
      disabledReason: currentAssignment ? RETIRE_ASSIGNED_MESSAGE : undefined,
      onSelect: () => setDialog('retire'),
    });
  }

  return (
    // The title and ⋮ as wide as the cards under them (⋮ by the title, not at the far edge of a wide screen).
    <div className="max-w-2xl">
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="ltr-nums">{w.assetCode}</span>
            {statuses.map((s) => (
              <StatusBadge key={s} status={s} />
            ))}
            {w.ownership === 'private' ? <PrivateTag /> : null}
          </span>
        }
        description={
          <span data-chair-subtitle>
            {model?.name ?? '—'} · <span className="ltr-nums">{seatSize ? formatSeatSize(seatSize) : '—'}</span>
          </span>
        }
        mainAction={<ActionMenu label={`פעולות נוספות עבור ${w.assetCode}`} items={menuItems} />}
      />
      <RetiredNotice chair={w} />

      <div className="space-y-4">
        <section className={`${cardClass} space-y-3 p-4 sm:p-6`} aria-labelledby="chair-where" data-chair-where>
          <h2 id="chair-where" className="text-sm font-semibold text-navy-600">
            איפה הכיסא
          </h2>
          {w.lifecycle === 'retired' ? (
            <p className="font-medium text-navy-800">לכיסא שהוצא משימוש אין מיקום.</p>
          ) : location ? (
            <p className="flex items-center gap-2 text-lg font-bold text-navy-950">
              <PlaceDot color={location.color} className="size-3.5" />
              <span>
                {location.type === 'department' ? 'מחלקת ' : ''}
                {formatPlaceWithFloor(location)}
              </span>
            </p>
          ) : (
            <p className="font-medium text-navy-800">לא נבחר מחסן לכיסא זה.</p>
          )}
          {currentAssignment ? (
            <p className="flex flex-wrap items-center gap-2 text-navy-900" data-chair-holder>
              <span>
                אצל{' '}
                <Link to={`/patients/${currentAssignment.patientId}`} className="font-semibold underline underline-offset-2 hover:text-teal-700">
                  {currentAssignment.patientDisplayName}
                </Link>
              </span>
              {currentAssignment.patientLeft ? <LeftTag /> : null}
            </p>
          ) : null}
          <ChairAssignmentActions detail={data} />
        </section>

        {extraRows.length ? (
          <Fold title="פרטים נוספים" testId="data-chair-details">
            <Specs rows={extraRows} />
          </Fold>
        ) : null}

        <Fold title="היסטוריה" testId="data-chair-history-section">
          <ChairHistory detail={data} />
        </Fold>
      </div>

      {dialog === 'qr' ? (
        <Modal open onClose={() => setDialog(null)} title={`ברקוד של ${w.assetCode}`}>
          <ModalBody className="pb-4">
            <ChairQrSection chairId={w.id} assetCode={w.assetCode} qrToken={data.qrToken} />
          </ModalBody>
        </Modal>
      ) : null}
      {dialog === 'retire' ? <RetireDialog chair={w} onClose={() => setDialog(null)} /> : null}
    </div>
  );
}
