import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { ASSIGNMENT_MESSAGES, chairAssignProblem, formatSeatSize, sortPatients, type PatientListItem, type PatientSort, type WheelchairStatus } from '@galgalook/shared';
import { ChevronLeft, GripVertical, PanelLeftClose, PanelLeftOpen, Printer, ScanLine, Warehouse } from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { useCatalogs, useWheelchairList } from '../../api/hooks.ts';
import { usePatients } from '../../api/patients.ts';
import { useCan } from '../../auth/useCan.ts';
import { buttonClass } from '../../components/ui.ts';
import type { WheelchairDetail } from '../../api/index.ts';
import { ScanChairDialog } from './ScanChairDialog.tsx';
import { ChairToPatient } from './flow/ChairToPatient.tsx';
import { flowChairOfDetail } from './flow/flowLogic.ts';
import { ScrollArea } from '../../components/Modal.tsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.tsx';
import { StatusBadge } from '../../components/StatusBadge.tsx';
import { useToast } from '../../components/toast-context.ts';
import { SearchField } from '../../components/SearchField.tsx';
import { cardClass } from '../../components/ui.ts';
import { PrintSelectionBar } from '../../components/PrintSelectionBar.tsx';
import { SelectedMark, SelectionModeButton } from '../../components/Selection.tsx';
import { patientsChosenLabel, selectedFrame } from '../../lib/selection.ts';
import { useLongPress } from '../../lib/useLongPress.ts';
import { useIsPhone } from '../../lib/device.ts';
import { PatientSortToggle } from '../../components/PatientFacts.tsx';
import { SWIPE_DISTANCE, SWIPE_MAX, useSwipe } from '../../lib/useSwipe.ts';
import { AssignDialog, ReturnDialog } from './AssignmentDialogs.tsx';
import { WaitingTag } from './WaitingTag.tsx';
import { PresenceTag } from '../patients/PresenceTag.tsx';
import type { PickedPatient } from './Pickers.tsx';
import { ChairBand, MainActionButton, PatientWindow, TemporaryLine, useMainAction } from '../patients/PatientActions.tsx';
import { AppSelect } from '../../components/AppSelect.tsx';

/** A chair on the board: free (in a storage room) or with a patient (`from`). */
interface BoardChair {
  id: string;
  assetCode: string;
  modelName: string;
  seatSizeLabel: string;
  status: WheelchairStatus;
  /** Free chairs: their storage room. */
  locationName: string | null;
  from: { id: string; displayName: string; departmentName: string; active: boolean } | null;
}

type DropTarget = { kind: 'patient'; patient: PatientListItem; label: string } | { kind: 'storage'; label: string };

const toPicked = (p: PatientListItem): PickedPatient => ({
  id: p.id,
  displayName: p.displayName,
  departmentName: p.departmentName,
  currentChair: p.currentChair
    ? { id: p.currentChair.id, assetCode: p.currentChair.assetCode, modelName: p.currentChair.modelName, seatSizeLabel: p.currentChair.seatSizeLabel }
    : null,
});

/** Hebrew texts for screen readers while dragging with the keyboard (dnd-kit). */
const announcements: Announcements = {
  onDragStart: ({ active }) => `הכיסא ${(active.data.current as BoardChair).assetCode} הורם.`,
  onDragOver: ({ over }) => (over ? `מעל ${(over.data.current as DropTarget).label}.` : 'לא מעל יעד.'),
  onDragEnd: ({ over }) => (over ? `הכיסא שוחרר מעל ${(over.data.current as DropTarget).label}. נפתח חלון אישור.` : 'הכיסא שוחרר, לא נעשה דבר.'),
  onDragCancel: () => 'הגרירה בוטלה. לא נעשה דבר.',
};

/**
 * A chair card. Draggable on a computer for users who may assign; otherwise a patient's chair is a
 * link to the chair page (`href`, 2026-12-07 – tapping it on a phone opens the chair).
 */
function ChairChip({ chair, draggable, href, band }: { chair: BoardChair; draggable: boolean; href?: string; band?: ReactNode }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `chair:${chair.id}`, data: chair, disabled: !draggable });
  if (!draggable && href)
    return (
      <Link
        to={href}
        data-chair-chip={chair.assetCode}
        className="flex min-h-12 items-center gap-2 rounded-lg border border-navy-200 bg-white px-2 py-1.5 hover:border-teal-600 focus-visible:outline-2 focus-visible:outline-teal-600"
      >
        <ChairText chair={chair} />
        <ChevronLeft aria-hidden="true" className="size-5 shrink-0 text-navy-400" />
      </Link>
    );
  // A patient's chair is dragged by its band (the same band as everywhere, with a grip).
  if (band)
    return (
      <div
        ref={setNodeRef}
        {...attributes}
        {...listeners}
        aria-roledescription="כיסא לגרירה"
        data-chair-chip={chair.assetCode}
        data-no-swipe
        className={`cursor-grab touch-none rounded-xl focus-visible:outline-2 focus-visible:outline-teal-600 ${isDragging ? 'opacity-40' : ''}`}
      >
        {band}
      </div>
    );
  return (
    <div
      ref={setNodeRef}
      {...(draggable ? { ...attributes, ...listeners, 'aria-roledescription': 'כיסא לגרירה', 'data-no-swipe': true } : {})}
      data-chair-chip={chair.assetCode}
      className={`flex min-h-12 items-center gap-2 rounded-lg border px-2 py-1.5 ${chair.from ? 'border-emerald-300 bg-emerald-50' : 'border-navy-200 bg-white'} ${
        draggable ? 'cursor-grab touch-none hover:border-teal-600 focus-visible:outline-2 focus-visible:outline-teal-600' : ''
      } ${isDragging ? 'opacity-40' : ''}`}
    >
      {draggable ? <GripVertical aria-hidden="true" className="size-5 shrink-0 text-navy-400" /> : null}
      <ChairText chair={chair} />
    </div>
  );
}

/** A patient's chair is titled "WC-3 – patient" (after the 4R review); a free chair – its code. */
function ChairText({ chair }: { chair: BoardChair }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="flex flex-wrap items-center gap-x-2 font-semibold text-navy-950">
        <span data-chair-title>
          <span className="ltr-nums">{chair.assetCode}</span>
          {chair.from ? ` – ${chair.from.displayName}` : null}
        </span>
        {chair.status === 'in_repair' ? <StatusBadge status="in_repair" /> : null}
      </span>
      <span className="block text-sm text-navy-700">
        <span className="whitespace-nowrap">{chair.modelName}</span> · <span className="ltr-nums whitespace-nowrap">{chair.seatSizeLabel}</span>
        {chair.locationName ? <> · {chair.locationName}</> : null}
      </span>
    </span>
  );
}

function PatientCard({
  patient,
  dragEnabled,
  dragging,
  onOpen,
  open,
  close,
  onSwipeLeft,
  select,
}: {
  /**
   * Selection for printing name labels (2026-12-09, no checkboxes): `mode` = "מצב בחירה" is on (a tap
   * adds / removes), `start` = a long press starts it with this patient. Undefined = not selectable.
   */
  select?: { mode: boolean; on: boolean; toggle: () => void; start: () => void };
  patient: PatientListItem;
  dragEnabled: boolean;
  dragging: boolean;
  /** "חלון המטופל/ת" ("one door", 2026-12-09) – a click on the card. */
  onOpen: () => void;
  open: (node: ReactNode) => void;
  close: () => void;
  /**
   * Swipe left = print the patient's name label – the ONLY swipe (user decision 2026-12-22; assigning
   * stays a tap on the patient / the main button). Undefined = no swipe on this card.
   */
  onSwipeLeft?: () => void;
}) {
  const selecting = Boolean(select?.mode);
  // No swipes while choosing.
  const swipe = useSwipe(selecting ? {} : { left: onSwipeLeft });
  const swipeable = !selecting && Boolean(onSwipeLeft);
  const longPress = useLongPress(() => select?.start(), Boolean(select) && !selecting);
  const main = useMainAction(patient, open, close);
  const label = `${patient.displayName}${patient.currentChair ? ` (יש כיסא ${patient.currentChair.assetCode})` : ''}`;
  // A patient who left cannot receive a chair: not a drop target.
  const { setNodeRef, isOver } = useDroppable({
    id: `patient:${patient.id}`,
    data: { kind: 'patient', patient, label } satisfies DropTarget,
    // A patient who left, or the owner of a private chair, receives no chair here.
    disabled: !dragEnabled || !patient.active || patient.currentChair?.ownership === 'private',
  });
  const chair: BoardChair | null = patient.currentChair
    ? {
        ...patient.currentChair,
        locationName: null,
        from: { id: patient.id, displayName: patient.displayName, departmentName: patient.departmentName, active: patient.active },
      }
    : null;
  const target = dragging && dragEnabled && patient.active;
  // A click anywhere on the card that is not a control opens the patient window.
  // Not after a drag or a swipe: only a click where the pointer went down.
  const down = useRef<{ x: number; y: number } | null>(null);
  const onCardClick = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button, a, input, [data-chair-chip]')) return;
    const d = down.current;
    if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8) return;
    if (selecting) select!.toggle();
    else onOpen();
  };
  return (
    // A mouse / finger shortcut only: the patient's name is the button that does the same (keyboard, screen readers).
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <li
      ref={setNodeRef}
      data-patient-card={patient.displayName}
      onPointerDownCapture={(e) => (down.current = { x: e.clientX, y: e.clientY })}
      onClick={onCardClick}
      {...longPress}
      data-selected={selecting ? (select!.on ? 'on' : 'off') : undefined}
      // Clipped only while swiping.
      className={`${cardClass.replace('rounded-xl', 'rounded-2xl')} relative cursor-pointer ${swipe.swiping ? 'overflow-hidden' : ''} [-webkit-touch-callout:none] transition-colors ${select?.on && selecting ? selectedFrame : isOver ? 'bg-teal-50 ring-2 ring-teal-600' : target ? 'ring-1 ring-teal-200' : ''}`}
    >
      {/*
        Pulled left → the hint on the right, uncovered as the card moves (2026-12-22): light turquoise with dark
        turquoise icon + text (teal-800 on teal-50 / teal-100 ≥ 4.5:1, tested). Its content sits in the first
        SWIPE_DISTANCE px, so it is whole by the threshold; past it the text says "לשחרר להדפסה" and the icon grows.
      */}
      {onSwipeLeft ? (
        <div
          aria-hidden="true"
          data-swipe-hint="left"
          data-swipe-armed={swipe.armed ? 'true' : 'false'}
          className={`absolute inset-y-0 start-0 flex items-center rounded-s-2xl transition-colors ${swipe.armed ? 'bg-teal-100' : 'bg-teal-50'}`}
          style={{ width: SWIPE_MAX, opacity: swipe.direction === 'left' ? 1 : 0 }}
        >
          <div className="flex flex-col items-center gap-1 text-teal-800" style={{ width: SWIPE_DISTANCE }}>
            <Printer className={`size-6 transition-transform duration-150 ${swipe.armed ? 'scale-125' : ''}`} />
            <span data-swipe-label className="text-sm font-semibold whitespace-nowrap">
              {swipe.armed ? 'לשחרר להדפסה' : 'כרטיס שם'}
            </span>
          </div>
        </div>
      ) : null}
      <div
        {...swipe.handlers}
        data-swipe-row={swipeable ? patient.displayName : undefined}
        style={swipe.style}
        className={`relative flex flex-col gap-2 rounded-2xl bg-inherit p-3 ${swipeable ? 'touch-pan-y select-none' : ''} ${swipe.settling ? 'transition-transform duration-200 ease-out' : ''}`}
      >
        <div className="flex items-start gap-2">
          {selecting ? (
            <span className="mt-0.5">
              <SelectedMark selected={select!.on} />
            </span>
          ) : null}
          <div className="min-w-0 flex-1">
            {/* The name opens the patient window (the keyboard way; a click on the card does the same). */}
            {/* In "מצב בחירה" the name chooses (keyboard, screen readers); otherwise it opens the window. */}
            <button
              type="button"
              onClick={selecting ? select!.toggle : onOpen}
              aria-pressed={selecting ? select!.on : undefined}
              className="rounded text-start text-lg font-bold text-navy-950"
              data-patient-open
            >
              {patient.displayName}
            </button>
            <p className="mt-0.5 flex flex-wrap items-center gap-2">
              <PresenceTag presence={patient.presence} />
              {patient.waitingSince && !patient.currentChair ? <WaitingTag /> : null}
            </p>
          </div>
        </div>
        {chair ? (
          selecting ? (
            <ChairBand p={patient} />
          ) : dragEnabled && patient.currentChair?.ownership !== 'private' ? (
            <ChairChip chair={chair} draggable band={<ChairBand p={patient} grip={<GripVertical aria-hidden="true" className="mt-1 size-5 shrink-0 text-navy-500" />} />} />
          ) : (
            <Link
              to={`/wheelchairs/${chair.id}`}
              data-chair-chip={chair.assetCode}
              aria-label={`כיסא ${chair.modelName} · ${chair.seatSizeLabel} (${chair.assetCode})`}
              className="block rounded-xl hover:opacity-90"
            >
              <ChairBand p={patient} />
            </Link>
          )
        ) : target ? (
          <p className="rounded-xl border-2 border-dashed border-teal-400 px-3 py-3 text-center font-medium text-teal-800">שחררו כאן כדי לשייך</p>
        ) : null}
        {/* A temporary chair while the private one is in repair (never dragged); returning it is in the window. */}
        <TemporaryLine p={patient} />
        {/*
          2026-12-22: a card shows only the dark "שיוך כיסא" / "שיוך כיסא זמני", and the light "החזרת הכיסא למחסן" for a patient
          who left with a chair (something to take care of); replacing and repairs are in the window.
        */}
        {main && ['assign', 'temporary', 'return'].includes(main.testId) && !selecting && !target ? <MainActionButton action={main} size="md" /> : null}
      </div>
    </li>
  );
}

/** "מחסנים": drop an assigned chair here to return it (the normal return dialog). */
function StorageDropZone({ dragging }: { dragging: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: 'storage', data: { kind: 'storage', label: 'מחסנים' } satisfies DropTarget });
  return (
    <div
      ref={setNodeRef}
      data-storage-drop
      className={`flex min-h-20 items-center justify-center gap-2 rounded-xl border-2 border-dashed p-3 text-center font-medium transition-colors ${
        isOver ? 'border-teal-600 bg-teal-50 text-teal-900' : dragging ? 'border-teal-300 text-navy-800' : 'border-navy-200 text-navy-600'
      }`}
    >
      <Warehouse aria-hidden="true" className="size-6 shrink-0" />
      מחסנים – גררו לכאן כיסא של מטופל/ת כדי להחזיר אותו
    </div>
  );
}

/**
 * The assignment board of ONE department (since 2026-12-01 inside the department page;
 * before it was the separate "לוח שיוכים" screen). Computer: drag a chair onto a patient
 * (assign / move between patients / replacement) or onto "מחסנים" (return); a dialog always
 * asks first, nothing is saved by the drop itself. Every action is also in the ⋮ menu of a
 * patient (keyboard and phone). Users without assignments.manage see it read-only, with no
 * dragging and no menu.
 */
export function DepartmentBoard({ departmentId }: { departmentId: string }) {
  const canManage = useCan('assignments.manage');
  const phone = useIsPhone();
  const navigate = useNavigate();
  const dragEnabled = canManage && !phone;
  const catalogs = useCatalogs();
  const toast = useToast();
  const [patientQ, setPatientQ] = useState<string | undefined>(undefined);
  const [chairQ, setChairQ] = useState<string | undefined>(undefined);
  const [modelId, setModelId] = useState('');
  const [seatSizeId, setSeatSizeId] = useState('');
  const [open, setOpen] = useState<ReactNode>(null);
  const [dragging, setDragging] = useState<BoardChair | null>(null);
  // "One door" (2026-12-09): the free chairs are a drawer on computers, opened when wanted.
  const [drawer, setDrawer] = useState(false);
  // Name labels for several patients of the department (after the 4R review).
  const canPick = useCan('labels.print');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [selecting, setSelecting] = useState(false);
  const stopSelecting = () => {
    setSelecting(false);
    setPicked(new Set());
  };
  const togglePicked = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const ids = { model: useId(), size: useId() };
  const close = () => setOpen(null);

  // The department's patients in the institution, plus those who left while they still have a chair (to bring it back).
  const patients = usePatients({ q: patientQ, departmentId, status: 'all' });
  const [sort, setSort] = useState<PatientSort>('name');
  const shownPatients = sortPatients((patients.data ?? []).filter((p) => p.active || p.currentChair), sort);
  const chairs = useWheelchairList({
    statuses: ['available'],
    q: chairQ,
    modelId: modelId || undefined,
    seatSizeIds: seatSizeId ? [seatSizeId] : undefined,
    pageSize: 100,
  });

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor));

  const onDragStart = (event: DragStartEvent) => setDragging(event.active.data.current as BoardChair);
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragging(null);
    const chair = active.data.current as BoardChair;
    const target = over?.data.current as DropTarget | undefined;
    if (!target) return;
    const picked = {
      id: chair.id,
      assetCode: chair.assetCode,
      modelName: chair.modelName,
      seatSizeLabel: chair.seatSizeLabel,
      locationName: chair.locationName,
      holder: chair.from,
    };
    if (target.kind === 'storage') {
      // A free chair is already in storage: nothing to do.
      if (chair.from) setOpen(<ReturnDialog chair={chair} patientDisplayName={chair.from.displayName} onClose={close} />);
      return;
    }
    const to = target.patient;
    if (chair.from?.id === to.id) return;
    // A chair of one patient onto another starts the transfer chain (the server refuses a chair in repair too).
    if (chair.from && chair.status === 'in_repair') {
      toast.show(ASSIGNMENT_MESSAGES.chairInRepair, 'error');
      return;
    }
    // Free or someone's chair onto a patient: the chain dialog, at the right step (nothing saved yet).
    setOpen(<AssignDialog chair={picked} patient={toPicked(to)} onClose={close} />);
  };

  /** Swipe left = print the patient's name label (the print screen with the patient chosen) – the only swipe since 2026-12-22. */
  const swipeLeftFor = (p: PatientListItem) => (canPick && p.active ? () => navigate(`/labels?patients=${p.id}`) : undefined);

  /** "סריקה" (phones): a scanned chair → "למי לשייך את [קוד]?" with this department's patients first. */
  const onScanned = (detail: WheelchairDetail) => {
    const problem =
      detail.wheelchair.ownership === 'private'
        ? ASSIGNMENT_MESSAGES.privateChair
        : chairAssignProblem({ lifecycle: detail.wheelchair.lifecycle, condition: detail.wheelchair.condition, hasActiveAssignment: false });
    if (problem) {
      close();
      toast.show(`${detail.wheelchair.assetCode}: ${problem}`, 'error');
      return;
    }
    setOpen(<ChairToPatient chair={flowChairOfDetail(detail)} departmentId={departmentId} onClose={close} />);
  };

  const openWindow = (p: PatientListItem) => setOpen(<PatientWindow p={p} open={setOpen} close={close} />);

  const select = (id: string, label: string, value: string, onChange: (v: string) => void, options: Array<[string, string]>, all: string) => (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-medium text-navy-900">
        {label}
      </label>
      <AppSelect id={id} value={value} onChange={onChange} emptyLabel={all} options={options.map(([v, text]) => ({ value: v, label: text }))} />
    </div>
  );
  const patientsSection = (
    <section aria-labelledby="board-patients" className="space-y-3">
      {/* No visible title (2026-12-22) – the banner names the department; the section keeps its name for screen readers. */}
      <h2 id="board-patients" className="sr-only">
        מטופלי המחלקה
      </h2>
      {/* One toolbar: computer – the search and the tools in one row; phone – the search, then one row of three small buttons. */}
      <div data-board-tools className="flex flex-wrap items-center gap-2">
        <SearchField
          label="חיפוש מטופל/ת לפי שם"
          hideLabel
          placeholder="חיפוש מטופל/ת לפי שם"
          value={patientQ}
          onChange={setPatientQ}
          className="flex basis-full flex-col lg:max-w-sm lg:min-w-0 lg:flex-1 lg:basis-48"
        />
        <PatientSortToggle value={sort} onChange={setSort} className="max-lg:min-w-0 max-lg:flex-1" />
        {canPick ? (
          <SelectionModeButton on={selecting} onChange={(on) => (on ? setSelecting(true) : stopSelecting())} purpose="labels" className="min-h-10! px-3! text-sm! max-lg:min-w-0 max-lg:flex-1" />
        ) : null}
        {phone && canManage ? (
          <button
            type="button"
            className={buttonClass('secondary', 'min-h-10! px-3! text-sm! max-lg:min-w-0 max-lg:flex-1')}
            data-board-scan
            onClick={() => setOpen(<ScanChairDialog onFound={onScanned} onClose={close} />)}
          >
            <ScanLine aria-hidden="true" className="size-5" />
            סריקה
          </button>
        ) : null}
        {!phone ? (
          <button type="button" className={buttonClass('secondary', 'min-h-10! px-3! text-sm!')} aria-expanded={drawer} data-free-chairs-toggle onClick={() => setDrawer(!drawer)}>
            {drawer ? <PanelLeftClose aria-hidden="true" className="size-5" /> : <PanelLeftOpen aria-hidden="true" className="size-5" />}
            {drawer ? 'הסתרת הכיסאות הפנויים' : dragEnabled ? 'כיסאות פנויים (לגרירה)' : 'כיסאות פנויים'}
          </button>
        ) : null}
      </div>
      {patients.isPending ? (
        <LoadingState label="טוען מטופלים…" />
      ) : patients.isError ? (
        <ErrorState onRetry={() => void patients.refetch()} />
      ) : shownPatients.length === 0 ? (
        <EmptyState title={patientQ ? 'לא נמצאו מטופלים' : 'אין מטופלים במחלקה'} description={patientQ ? 'נסו לשנות את החיפוש.' : undefined} />
      ) : (
        <ul aria-label="מטופלים" className="grid gap-3 sm:grid-cols-2">
          {shownPatients.map((p) => (
            <PatientCard
              key={p.id}
              patient={p}
              dragEnabled={dragEnabled && drawer}
              dragging={Boolean(dragging)}
              onOpen={() => openWindow(p)}
              open={setOpen}
              close={close}
              onSwipeLeft={swipeLeftFor(p)}
              select={
                canPick && p.active
                  ? {
                      mode: selecting,
                      on: picked.has(p.id),
                      toggle: () => togglePicked(p.id),
                      start: () => {
                        setSelecting(true);
                        setPicked((prev) => new Set(prev).add(p.id));
                      },
                    }
                  : undefined
              }
            />
          ))}
        </ul>
      )}
    </section>
  );

  const chairsSection = (
    <section aria-labelledby="board-chairs" className="space-y-3">
      <h2 id="board-chairs" className="text-xl font-bold text-navy-950">
        כיסאות פנויים
      </h2>
      {dragEnabled ? <StorageDropZone dragging={Boolean(dragging?.from)} /> : null}
      <SearchField label="חיפוש כיסא" placeholder="חיפוש קוד או דגם" value={chairQ} onChange={setChairQ} className="flex flex-col gap-1.5" />
      <div className="grid grid-cols-2 gap-2">
        {select(ids.model, 'דגם', modelId, setModelId, (catalogs.data?.models ?? []).map((m) => [m.id, m.name]), 'כל הדגמים')}
        {select(ids.size, 'מידה', seatSizeId, setSeatSizeId, (catalogs.data?.seatSizes ?? []).map((s) => [s.id, formatSeatSize(s)]), 'כל המידות')}
      </div>
      {chairs.isPending ? (
        <LoadingState label="טוען כיסאות…" />
      ) : chairs.isError ? (
        <ErrorState onRetry={() => void chairs.refetch()} />
      ) : chairs.data.items.length === 0 ? (
        <EmptyState title="אין כיסאות פנויים מתאימים" />
      ) : (
        <ul aria-label="כיסאות פנויים" className="space-y-2">
          {chairs.data.items.map((c) => (
            <li key={c.id}>
              <ChairChip
                draggable={dragEnabled}
                chair={{ id: c.id, assetCode: c.assetCode, modelName: c.modelName, seatSizeLabel: c.seatSizeLabel, status: c.status, locationName: c.location?.name ?? null, from: null }}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  return (
    <div data-department-board>
      <DndContext
        sensors={sensors}
        collisionDetection={pointerWithin}
        // Scroll only when the pointer is really at the edge (8% of the window, not 20%): dropping on a
        // card near the bottom must not move the card away from under the pointer.
        autoScroll={{ threshold: { x: 0.08, y: 0.08 } }}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragging(null)}
        accessibility={{
          announcements,
          screenReaderInstructions: {
            draggable: 'כדי להרים כיסא לחצו רווח. הזיזו אותו עם מקשי החצים ושחררו ברווח. Escape מבטל. אפשר גם להשתמש בתפריט הפעולות של המטופל/ת.',
          },
        }}
      >
        {phone || !drawer ? (
          patientsSection
        ) : (
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="lg:col-span-2">{patientsSection}</div>
            <ScrollArea className="lg:sticky lg:top-24 lg:max-h-[calc(100dvh-7rem)] lg:self-start">{chairsSection}</ScrollArea>
          </div>
        )}
        <DragOverlay dropAnimation={null}>
          {dragging ? (
            <div className="flex min-h-12 items-center gap-2 rounded-lg border-2 border-teal-600 bg-white px-2 py-1.5 shadow-xl">
              <GripVertical aria-hidden="true" className="size-5 shrink-0 text-navy-400" />
              <ChairText chair={dragging} />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
      {picked.size > 0 ? (
        <PrintSelectionBar
          countLabel={patientsChosenLabel(picked.size)}
          printLabel="הדפסת שם"
          onPrint={() => navigate(`/labels?patients=${[...picked].join(',')}`)}
          onClear={stopSelecting}
        />
      ) : null}
      {open}
    </div>
  );
}
