import { USER_ROLES, type ManagedUser, type TemporaryPasswordResponse, type UserRole, formatMobilePhone } from '@galgalook/shared';
import { KeyRound, MonitorOff, Pencil, Trash2, UserCheck, UserPlus, UserX } from 'lucide-react';
import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router';
import { useRefreshNotifications } from '../../api/notifications.ts';
import { useDeleteUser, useResetPassword, useRevokeSessions, useSetUserActive, useUserAudit, useUsers, type UserFilters } from '../../api/users.ts';
import { useAuth } from '../../auth/useAuth.ts';
import { ActionMenu } from '../../components/ActionMenu.tsx';
import { ConfirmDialog } from '../../components/Modal.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { SearchField } from '../../components/SearchField.tsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.tsx';
import { useToast } from '../../components/toast-context.ts';
import { buttonClass, cardClass, inputClass } from '../../components/ui.ts';
import { roleLabels } from '../../i18n/he.ts';
import { formatDateTime } from '../../lib/format.ts';
import { describeAuditEntry, describeChanges } from '../../lib/userAudit.ts';
import { ApiError } from '../../api/http.ts';
import { AddUserDialog, EditUserDialog, TemporaryPasswordDialog } from './UserDialogs.tsx';
import { SCREENS } from '../../app/screens.ts';

type Tab = 'users' | 'audit';

function Badge({ tone, children }: { tone: 'green' | 'grey' | 'amber' | 'red'; children: string }) {
  const tones = {
    green: 'bg-teal-50 text-teal-800 ring-teal-200',
    grey: 'bg-slate-100 text-slate-700 ring-slate-200',
    amber: 'bg-amber-50 text-amber-900 ring-amber-200',
    red: 'bg-red-50 text-red-800 ring-red-200',
  } as const;
  return (
    <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-sm font-medium ring-1 ring-inset ${tones[tone]}`}>
      {children}
    </span>
  );
}

type PendingAction = { kind: 'deactivate' | 'reset' | 'revoke' | 'delete'; user: ManagedUser } | null;

function UsersTab({ myId, adding, setAdding }: { myId: string; adding: boolean; setAdding: (v: boolean) => void }) {
  const toast = useToast();
  const [filters, setFilters] = useState<UserFilters>({ status: 'active' });
  const users = useUsers(filters);
  const [editing, setEditing] = useState<ManagedUser | null>(null);
  const [pending, setPending] = useState<PendingAction>(null);
  const [password, setPassword] = useState<{ result: TemporaryPasswordResponse; kind: 'created' | 'reset' } | null>(null);
  const setActive = useSetUserActive();
  const reset = useResetPassword();
  const revoke = useRevokeSessions();
  const removeUser = useDeleteUser();
  const refreshBell = useRefreshNotifications();
  // From the bell ("… ביקש/ה איפוס סיסמה"): open the reset confirmation for that user.
  const [params, setParams] = useSearchParams();
  const resetId = params.get('reset');
  useEffect(() => {
    if (!resetId || !users.data) return;
    const user = users.data.find((u) => u.id === resetId);
    if (user) setPending({ kind: 'reset', user });
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('reset');
        return next;
      },
      { replace: true },
    );
  }, [resetId, users.data, setParams]);

  const fail = (error: unknown) => toast.show(error instanceof ApiError ? error.message : 'הפעולה נכשלה. נסו שוב.', 'error');

  const confirm = async () => {
    if (!pending) return;
    const { kind, user } = pending;
    setPending(null);
    try {
      if (kind === 'deactivate') {
        await setActive.mutateAsync({ id: user.id, active: false });
        toast.show(`${user.fullName} הושבת/ה.`, 'success');
      } else if (kind === 'delete') {
        await removeUser.mutateAsync(user.id);
        toast.show(`${user.fullName} נמחק/ה.`, 'success');
      } else if (kind === 'reset') {
        setPassword({ result: await reset.mutateAsync(user.id), kind: 'reset' });
        void refreshBell();
      } else {
        const { sessionsEnded } = await revoke.mutateAsync(user.id);
        toast.show(
          sessionsEnded === 0 ? `ל${user.fullName} לא היו חיבורים פעילים.` : `${user.fullName} נותק/ה מכל המכשירים.`,
          'success',
        );
      }
    } catch (error) {
      fail(error);
    }
  };

  const reactivate = async (user: ManagedUser) => {
    try {
      await setActive.mutateAsync({ id: user.id, active: true });
      toast.show(`${user.fullName} הופעל/ה.`, 'success');
    } catch (error) {
      fail(error);
    }
  };

  const actionsFor = (user: ManagedUser) => {
    const self = user.id === myId;
    return [
      { label: 'עריכת פרטים ותפקיד', icon: Pencil, onSelect: () => setEditing(user) },
      {
        label: 'איפוס סיסמה',
        icon: KeyRound,
        onSelect: () => setPending({ kind: 'reset', user }),
        disabledReason: self ? 'לסיסמה שלך: "החלפת סיסמה" בתפריט המשתמש' : !user.active ? 'המשתמש מושבת' : undefined,
      },
      {
        label: 'ניתוק מכל המכשירים',
        icon: MonitorOff,
        onSelect: () => setPending({ kind: 'revoke', user }),
        disabledReason: self ? 'לעצמך: "יציאה מכל המכשירים" בתפריט המשתמש' : undefined,
      },
      user.active
        ? {
            label: 'השבתה',
            icon: UserX,
            danger: true,
            onSelect: () => setPending({ kind: 'deactivate', user }),
            disabledReason: self ? 'אי אפשר להשבית את עצמך' : undefined,
          }
        : { label: 'הפעלה מחדש', icon: UserCheck, onSelect: () => void reactivate(user) },
      // Only a deactivated user can be deleted (after the 4R review).
      ...(user.active || self ? [] : [{ label: 'מחיקה', icon: Trash2, danger: true, onSelect: () => setPending({ kind: 'delete', user }) }]),
    ];
  };

  const confirmText = pending
    ? {
        deactivate: {
          title: `להשבית את ${pending.user.fullName}?`,
          message: 'המשתמש/ת ינותק/ינותקו מכל המכשירים ולא יוכל/תוכל להיכנס. ההיסטוריה נשמרת, ואפשר להפעיל מחדש בכל עת.',
          label: 'השבתה',
        },
        reset: {
          title: `לאפס את הסיסמה של ${pending.user.fullName}?`,
          message: 'תיווצר סיסמה זמנית חדשה, הסיסמה הנוכחית תפסיק לעבוד, וכל החיבורים הפעילים יתנתקו.',
          label: 'איפוס סיסמה',
        },
        delete: {
          title: `למחוק את ${pending.user.fullName}?`,
          message: 'המשתמש/ת ייעלם/תיעלם מהרשימה ולא יוכל/תוכל להיכנס. ההיסטוריה ויומן השינויים ימשיכו להציג את השם. אי אפשר לבטל את המחיקה.',
          label: 'מחיקה',
        },
        revoke: {
          title: `לנתק את ${pending.user.fullName} מכל המכשירים?`,
          message: 'כל החיבורים הפעילים (מחשבים וטלפונים) יתנתקו. אפשר להתחבר שוב עם אותה סיסמה.',
          label: 'ניתוק',
        },
      }[pending.kind]
    : null;

  return (
    <>
      {/* One toolbar (group 7, 2026-12-23): the search, "תפקיד" and "סטטוס" without visible titles (labels for screen
          readers) and the dark "הוספת משתמש" at the end. A phone: the search + "הוספה" in one row, the two filters under them. */}
      <div className="mb-4 flex flex-wrap items-center gap-2" data-users-tools>
        <SearchField
          id="user-search"
          label="חיפוש לפי שם"
          hideLabel
          placeholder="חיפוש לפי שם"
          value={filters.q}
          onChange={(q) => setFilters((f) => ({ ...f, q }))}
          className="flex min-w-0 flex-1 flex-col"
        />
        <div className="order-3 flex w-full gap-2 sm:order-2 sm:w-auto" data-users-filters>
          <label htmlFor="user-role" className="sr-only">
            תפקיד
          </label>
          <select
            id="user-role"
            className={`${inputClass} min-w-0 flex-1 sm:w-48 sm:flex-none`}
            value={filters.role ?? ''}
            onChange={(e) => setFilters((f) => ({ ...f, role: (e.target.value || undefined) as UserRole | undefined }))}
          >
            <option value="">כל התפקידים</option>
            {USER_ROLES.map((r) => (
              <option key={r} value={r}>
                {roleLabels[r]}
              </option>
            ))}
          </select>
          <label htmlFor="user-status" className="sr-only">
            סטטוס
          </label>
          <select
            id="user-status"
            className={`${inputClass} min-w-0 flex-1 sm:w-36 sm:flex-none`}
            value={filters.status}
            onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value as UserFilters['status'] }))}
          >
            <option value="active">פעילים</option>
            <option value="inactive">לא פעילים</option>
            <option value="all">הכול</option>
          </select>
        </div>
        <button type="button" className={buttonClass('primary', 'order-2 shrink-0 whitespace-nowrap sm:order-3')} onClick={() => setAdding(true)} data-users-add>
          <UserPlus aria-hidden="true" className="size-5" />
          <span className="sm:hidden" aria-hidden="true">
            הוספה
          </span>
          <span className="max-sm:sr-only">הוספת משתמש</span>
        </button>
      </div>

      <section className={cardClass} aria-label="רשימת משתמשים" aria-busy={users.isFetching}>
        {users.isPending ? (
          <LoadingState label="טוען משתמשים…" />
        ) : users.isError ? (
          <ErrorState onRetry={() => void users.refetch()} />
        ) : users.data.length === 0 ? (
          <EmptyState title="לא נמצאו משתמשים" description="נסו לשנות את החיפוש או את הסינון." />
        ) : (
          <ul className="divide-y divide-navy-100">
            {users.data.map((user) => (
              // A compact row (group 7): "[name] · [role]", under it small and grey the last login and the phone; tags only for
              // "סיסמה זמנית", "נעול/ה זמנית" and "לא פעיל/ה".
              <li key={user.id} className="flex items-center gap-3 px-4 py-2.5" data-user-row={user.fullName}>
                <div className="min-w-0 flex-1 leading-snug">
                  <p className="text-navy-950" data-user-line>
                    <span className="font-semibold">{user.fullName}</span>
                    {user.id === myId ? <span className="text-sm text-navy-600"> (את/ה)</span> : null} · {roleLabels[user.role]}
                  </p>
                  <p className="text-sm text-navy-600" data-user-facts>
                    {user.lastLoginAt ? (
                      <>
                        כניסה אחרונה: <span className="ltr-nums">{formatDateTime(user.lastLoginAt)}</span>
                      </>
                    ) : (
                      'עדיין לא נכנס/ה'
                    )}
                    {user.mobilePhone ? (
                      <>
                        {' · '}
                        <span className="ltr-nums whitespace-nowrap">{formatMobilePhone(user.mobilePhone)}</span>
                      </>
                    ) : null}
                  </p>
                </div>
                <span className="flex shrink-0 flex-wrap justify-end gap-1" data-user-tags>
                  {user.mustChangePassword ? <Badge tone="amber">סיסמה זמנית</Badge> : null}
                  {user.locked ? <Badge tone="red">נעול/ה זמנית</Badge> : null}
                  {user.active ? null : <Badge tone="grey">לא פעיל/ה</Badge>}
                </span>
                <ActionMenu label={`פעולות עבור ${user.fullName}`} items={actionsFor(user)} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <AddUserDialog
        open={adding}
        onClose={() => setAdding(false)}
        onCreated={(result) => {
          setAdding(false);
          setPassword({ result, kind: 'created' });
        }}
      />
      <EditUserDialog user={editing} isSelf={editing?.id === myId} onClose={() => setEditing(null)} />
      <TemporaryPasswordDialog result={password?.result ?? null} kind={password?.kind ?? 'created'} onClose={() => setPassword(null)} />
      <ConfirmDialog
        open={Boolean(confirmText)}
        title={confirmText?.title ?? ''}
        message={confirmText?.message ?? ''}
        confirmLabel={confirmText?.label ?? ''}
        cancelLabel="ביטול"
        confirmVariant={pending?.kind === 'deactivate' || pending?.kind === 'delete' ? 'danger' : 'primary'}
        onCancel={() => setPending(null)}
        onConfirm={() => void confirm()}
      />
    </>
  );
}

function AuditTab() {
  const [userId, setUserId] = useState<string | undefined>(undefined);
  const users = useUsers({ status: 'all' });
  const audit = useUserAudit(userId);
  const entries = audit.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <>
      <div className="mb-4 flex flex-col gap-1.5 sm:w-72">
        <label htmlFor="audit-user" className="font-medium text-navy-900">
          משתמש/ת
        </label>
        <select id="audit-user" className={inputClass} value={userId ?? ''} onChange={(e) => setUserId(e.target.value || undefined)}>
          <option value="">כל המשתמשים</option>
          {users.data?.map((u) => (
            <option key={u.id} value={u.id}>
              {u.fullName}
            </option>
          ))}
        </select>
      </div>
      <section className={cardClass} aria-label="יומן שינויים" aria-busy={audit.isFetching}>
        {audit.isPending ? (
          <LoadingState label="טוען את היומן…" />
        ) : audit.isError ? (
          <ErrorState onRetry={() => void audit.refetch()} />
        ) : entries.length === 0 ? (
          <EmptyState title="אין שינויים להצגה" description="כאן יופיעו הוספות, שינויי תפקיד, השבתות, איפוסי סיסמה וניתוקים." />
        ) : (
          <>
            <ol className="divide-y divide-navy-100">
              {entries.map((entry) => (
                <li key={entry.id} className="px-4 py-3">
                  <p className="font-medium text-navy-950">{describeAuditEntry(entry)}</p>
                  {describeChanges(entry).map((line) => (
                    <p key={line} className="text-sm text-navy-700">
                      {line}
                    </p>
                  ))}
                  <p className="text-xs text-navy-500">
                    <span className="ltr-nums">{formatDateTime(entry.at)}</span>
                  </p>
                </li>
              ))}
            </ol>
            {audit.hasNextPage ? (
              <div className="border-t border-navy-100 p-3 text-center">
                <button
                  type="button"
                  className={buttonClass('secondary')}
                  disabled={audit.isFetchingNextPage}
                  onClick={() => void audit.fetchNextPage()}
                >
                  {audit.isFetchingNextPage ? 'טוען…' : 'הצגת שינויים קודמים'}
                </button>
              </div>
            ) : null}
          </>
        )}
      </section>
    </>
  );
}

export function UsersPage() {
  const auth = useAuth();
  const [tab, setTab] = useState<Tab>('users');
  const [adding, setAdding] = useState(false);
  if (auth.status !== 'authenticated') return null;

  const tabClass = (active: boolean) =>
    `min-h-11 border-b-2 px-4 font-medium ${active ? 'border-teal-600 text-teal-800' : 'border-transparent text-navy-600 hover:text-navy-900'}`;
  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'users', label: 'משתמשים' },
    { id: 'audit', label: 'יומן שינויים' },
  ];

  return (
    <>
      <PageHeader title={SCREENS.users.label} />
      <div role="tablist" aria-label="ניהול משתמשים" className="mb-5 flex gap-2 border-b border-navy-100">
        {tabs.map((t, index) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            className={tabClass(tab === t.id)}
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => {
              // RTL: the right arrow goes to the previous tab, the left arrow to the next.
              if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
              const next = tabs[(index + (e.key === 'ArrowLeft' ? 1 : tabs.length - 1)) % tabs.length]!;
              setTab(next.id);
              document.getElementById(`tab-${next.id}`)?.focus();
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'users' ? <UsersTab myId={auth.user.id} adding={adding} setAdding={setAdding} /> : <AuditTab />}
      </div>
    </>
  );
}
