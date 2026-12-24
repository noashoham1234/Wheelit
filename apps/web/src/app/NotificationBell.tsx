import { CHAIR_OFFER_KINDS, notificationText, REQUEST_ALREADY_HANDLED, type AppNotification, type TemporaryPasswordResponse } from '@galgalook/shared';
import { PhysioStatusTag } from '../pages/physio-requests/PhysioStatusTag.tsx';
import { Accessibility, Bell, ClipboardList, KeyRound, MessageSquareText, PackageOpen } from 'lucide-react';
import { lazy, Suspense, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { ApiError } from '../api/http.ts';
import { useMarkAllNotificationsRead, useMarkNotificationRead, useNotifications, useRefreshNotifications } from '../api/notifications.ts';
import { useResetPassword } from '../api/users.ts';
import { ConfirmDialog } from '../components/Modal.tsx';
import { useToast } from '../components/toast-context.ts';
import { useCan } from '../auth/useCan.ts';
import { buttonClass } from '../components/ui.ts';
import { formatDateTime } from '../lib/format.ts';

// Phase 6d – smaller first download: the bell is on every screen, but these dialogs load only when opened.
const TemporaryPasswordDialog = lazy(() => import('../pages/admin/UserDialogs.tsx').then((m) => ({ default: m.TemporaryPasswordDialog })));
const AssignDialog = lazy(() => import('../pages/assignments/AssignmentDialogs.tsx').then((m) => ({ default: m.AssignDialog })));
const ReplaceDialog = lazy(() => import('../pages/assignments/AssignmentDialogs.tsx').then((m) => ({ default: m.ReplaceDialog })));

/**
 * The bell in the top bar – for EVERY user since Phase 4d: "שכחתי סיסמה"
 * requests (whoever manages users), chair-request status changes (the
 * requester) and "כיסא מתאים התפנה" (the requester + physio managers).
 * A counter of unread notifications; the list opens below.
 */
export function NotificationBell() {
  const canManageUsers = useCan('users.manage');
  const canAssign = useCan('assignments.manage');
  // The requests screen is for the physio manager and management; others go to the patient (2026-12-02).
  const canManageRequests = useCan('requests.manage');
  /** "שיוך ל…" from a matching-chair notification: the confirmation opens right here; nothing is saved before it. */
  const [assigning, setAssigning] = useState<ReactNode>(null);
  const notifications = useNotifications(true);
  const navigate = useNavigate();
  const markRead = useMarkNotificationRead();
  const markAll = useMarkAllNotificationsRead();
  const reset = useResetPassword();
  const refresh = useRefreshNotifications();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  /** The reset is done right here (also on a phone, where user management is not shown). */
  const [confirming, setConfirming] = useState<AppNotification | null>(null);
  const [result, setResult] = useState<TemporaryPasswordResponse | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const empty = notifications.data !== undefined && (notifications.data.items ?? []).length === 0;
  const panelStyle = usePanelPlace(open, buttonRef, empty);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const unread = notifications.data?.unread ?? 0;
  const items = notifications.data?.items ?? [];

  /** A request / chair notification opens its page (and counts as read). */
  const openTarget = (n: AppNotification, to: string) => {
    if (!n.readAt) markRead.mutate(n.id);
    setOpen(false);
    navigate(to);
  };
  /**
   * "שיוך ל[שם]" (2026-12-01): straight to the assign confirmation with this chair and this
   * patient, "לסמן את הבקשה כ'התקבל'" checked. A patient who has a chair by now gets the
   * replacement dialog (the old chair's storage room + condition are still asked).
   */
  const openAssign = (n: AppNotification) => {
    const r = n.request!;
    const c = n.chair!;
    if (!n.readAt) markRead.mutate(n.id);
    setOpen(false);
    const close = () => setAssigning(null);
    const chair = { id: c.id, assetCode: c.assetCode, modelName: c.modelName, seatSizeLabel: c.seatSizeLabel, locationName: c.locationName };
    const patient = { id: r.patientId, displayName: r.patientDisplayName, departmentName: r.patientDepartmentName };
    setAssigning(
      r.patientChair ? (
        <ReplaceDialog patient={patient} oldChair={r.patientChair} initialNewChair={chair} onClose={close} />
      ) : (
        <AssignDialog chair={chair} patient={patient} onClose={close} />
      ),
    );
  };
  const openReset = (n: AppNotification) => {
    if (!n.readAt) markRead.mutate(n.id);
    setOpen(false);
    setConfirming(n);
  };
  const doReset = async () => {
    const n = confirming;
    setConfirming(null);
    if (!n?.subject) return;
    try {
      setResult(await reset.mutateAsync({ id: n.subject.id, requestId: n.id }));
      // The server marks the request handled for every manager.
      void refresh();
    } catch (error) {
      // Another manager was quicker: "הסיסמה כבר אופסה על ידי … ב-…" – nothing is reset again.
      if (error instanceof ApiError && error.code === REQUEST_ALREADY_HANDLED) toast.show(error.message, 'info');
      else toast.show(error instanceof ApiError ? error.message : 'האיפוס נכשל. נסו שוב.', 'error');
      void refresh();
    }
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={unread > 0 ? `התראות, ${unread} חדשות` : 'התראות'}
        className="relative flex size-11 items-center justify-center rounded-lg text-navy-800 hover:bg-navy-50"
      >
        <Bell aria-hidden="true" className="size-6" />
        {unread > 0 ? (
          <span
            aria-hidden="true"
            className="absolute -end-0.5 -top-0.5 flex min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-xs font-bold text-white"
          >
            {unread > 9 ? '9+' : unread}
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          id={panelId}
          role="region"
          aria-label="התראות"
          // Phones: the full width under the top bar; computers: a box under the bell.
          // dir="ltr" + an RTL inner box: the scroll bar is on the right, like the page's.
          dir="ltr"
          // From `sm` the place is measured (usePanelPlace) so the box never leaves the window.
          style={panelStyle}
          // Empty on a phone: a small box under the bell (on the left), not the full width.
          className={`fixed inset-x-2 top-[calc(4.25rem+env(safe-area-inset-top))] z-50 max-h-[75dvh] overflow-y-auto rounded-xl border border-navy-100 bg-white shadow-lg ${empty ? 'right-auto w-60 p-3' : 'p-4'}`}
          data-bell-panel={empty ? 'empty' : 'list'}
        >
          <div dir="rtl">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="font-bold text-navy-950">התראות</p>
            {unread > 0 ? (
              <button type="button" className="text-sm text-teal-800 underline underline-offset-2" onClick={() => markAll.mutate()}>
                סימון הכול כנקרא
              </button>
            ) : null}
          </div>
          {items.length === 0 ? (
            // Nothing new (group 7, 2026-12-23): a small box – a small grey bell and one line.
            <p className="flex items-center gap-2 py-1 text-navy-600" data-bell-empty>
              <Bell aria-hidden="true" className="size-5 shrink-0 text-navy-400" />
              אין התראות חדשות
            </p>
          ) : (
            <ul className="divide-y divide-navy-100">
              {items.map((n) => (
                <li key={n.id} className={`space-y-2 py-3 ${n.readAt ? 'opacity-70' : ''}`}>
                  <p className={n.readAt ? 'text-navy-700' : 'font-semibold text-navy-950'}>
                    {n.readAt ? null : <span className="sr-only">חדש: </span>}
                    {n.kind === 'physio_request_status' && n.physioRequest && n.physioRequestStatus ? (
                      // One request = one notice: the last step as a colored tag (2026-12-15).
                      <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1" data-physio-notice>
                        <span>הפנייה לגבי {n.physioRequest.patientDisplayName}:</span>
                        <PhysioStatusTag status={n.physioRequestStatus} small />
                        {n.subject ? <span className="font-normal">({n.subject.fullName})</span> : null}
                        {n.physioRequestStatus === 'done' && n.physioRequest.doneNote ? (
                          <span className="block w-full font-normal">{n.physioRequest.doneNote}</span>
                        ) : null}
                      </span>
                    ) : (
                      notificationText(n)
                    )}
                  </p>
                  <p className="text-sm text-navy-600">
                    <span className="ltr-nums">{formatDateTime(n.createdAt)}</span>
                  </p>
                  {CHAIR_OFFER_KINDS.includes(n.kind) && n.chair ? (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                      {/* "הכיסא שביקשת הגיע": the request is already "התקבל" (2026-12-08), the chair is offered all the same. */}
                      {n.chair.stillAvailable && n.request && (n.kind === 'requested_chair_arrived' || n.request.active) && n.request.patientActive && canAssign ? (
                        <button type="button" className={buttonClass('primary', 'w-full sm:w-auto')} onClick={() => openAssign(n)}>
                          <Accessibility aria-hidden="true" className="size-5" />
                          שיוך ל{n.request.patientDisplayName}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="min-h-11 text-sm font-medium text-teal-800 underline underline-offset-2"
                        onClick={() => openTarget(n, `/wheelchairs/${n.chair!.id}`)}
                      >
                        לדף הכיסא
                      </button>
                    </div>
                  ) : null}
                  {/* "יש להחזיר את הכיסא הזמני" (after the 4R review): the chair page has "החזרה למחסן". */}
                  {n.kind === 'temporary_chair_return' && n.chair ? (
                    <button
                      type="button"
                      className={buttonClass(n.readAt ? 'secondary' : 'primary', 'w-full sm:w-auto')}
                      onClick={() => openTarget(n, `/wheelchairs/${n.chair!.id}`)}
                    >
                      <PackageOpen aria-hidden="true" className="size-5" />
                      לדף הכיסא הזמני
                    </button>
                  ) : null}
                  {/* "בקשה חדשה לכיסא" (2026-12-08): straight to that request. */}
                  {n.kind === 'new_chair_request' && n.request && canManageRequests ? (
                    <button
                      type="button"
                      className={buttonClass(n.readAt ? 'secondary' : 'primary', 'w-full sm:w-auto')}
                      onClick={() => openTarget(n, `/requests?request=${n.request!.id}`)}
                    >
                      <ClipboardList aria-hidden="true" className="size-5" />
                      לבקשה
                    </button>
                  ) : null}
                  {n.kind === 'chair_request_status' && canManageRequests ? (
                    <button type="button" className={buttonClass('secondary', 'w-full sm:w-auto')} onClick={() => openTarget(n, '/requests')}>
                      <ClipboardList aria-hidden="true" className="size-5" />
                      לבקשות
                    </button>
                  ) : null}
                  {n.kind === 'chair_request_status' && !canManageRequests && n.request ? (
                    <button
                      type="button"
                      className={buttonClass('secondary', 'w-full sm:w-auto')}
                      onClick={() => openTarget(n, `/patients/${n.request!.patientId}`)}
                    >
                      <ClipboardList aria-hidden="true" className="size-5" />
                      לדף המטופל/ת
                    </button>
                  ) : null}
                  {/* "פניות לפיזיותרפיה" (2026-12-14): straight to that request. */}
                  {(n.kind === 'physio_request_new' || n.kind === 'physio_request_status') && n.physioRequest ? (
                    <button
                      type="button"
                      className={buttonClass(n.kind === 'physio_request_new' && !n.readAt ? 'primary' : 'secondary', 'w-full sm:w-auto')}
                      onClick={() => openTarget(n, `/physio-requests?request=${n.physioRequest!.id}`)}
                    >
                      <MessageSquareText aria-hidden="true" className="size-5" />
                      לפנייה
                    </button>
                  ) : null}
                  {n.kind === 'password_reset_request' && n.subject && canManageUsers ? (
                    <button type="button" className={buttonClass(n.readAt ? 'secondary' : 'primary', 'w-full sm:w-auto')} onClick={() => openReset(n)}>
                      <KeyRound aria-hidden="true" className="size-5" />
                      איפוס סיסמה
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          </div>
        </div>
      ) : null}
      <ConfirmDialog
        open={Boolean(confirming)}
        title={`איפוס הסיסמה של ${confirming?.subject?.fullName ?? ''}`}
        message="תיווצר סיסמה זמנית, ובכניסה הבאה העובד/ת יתבקש/תתבקש לבחור סיסמה חדשה. כל החיבורים הקיימים שלו/ה יסתיימו."
        confirmLabel="איפוס הסיסמה"
        onConfirm={() => void doReset()}
        onCancel={() => setConfirming(null)}
      />
      {result ? (
        <Suspense fallback={null}>
          <TemporaryPasswordDialog result={result} kind="reset" onClose={() => setResult(null)} />
        </Suspense>
      ) : null}
      {assigning ? <Suspense fallback={null}>{assigning}</Suspense> : null}
    </div>
  );
}

/** The box width from `sm` (24rem), and the smallest gap to the window edge. */
const PANEL_REM = 24;
/** Nothing to show: a smaller box (group 7). */
const EMPTY_PANEL_REM = 15;
const EDGE_PX = 8;
const SM_PX = 640;

/**
 * Where the bell's box goes on a computer / tablet: under the bell, as close to it as
 * possible, but always fully inside the window (any width). Phones keep the full-width
 * box from the CSS classes.
 */
function usePanelPlace(open: boolean, buttonRef: React.RefObject<HTMLButtonElement | null>, empty: boolean): CSSProperties | undefined {
  const [style, setStyle] = useState<CSSProperties | undefined>(undefined);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const button = buttonRef.current;
      if (!button || window.innerWidth < SM_PX) return setStyle(undefined);
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const width = Math.min((empty ? EMPTY_PANEL_REM : PANEL_REM) * rem, window.innerWidth - 2 * EDGE_PX);
      const rect = button.getBoundingClientRect();
      // Prefer the box's left edge under the bell's left edge (the bell is on the left in RTL), then clamp.
      const left = Math.max(EDGE_PX, Math.min(rect.left, window.innerWidth - width - EDGE_PX));
      setStyle({ top: rect.bottom + EDGE_PX, left, right: 'auto', width });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open, buttonRef, empty]);
  return open ? style : undefined;
}
