import { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  CalendarX,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  RotateCcw,
  Send,
  Trash2,
  Users,
} from 'lucide-react';
import TeamGate from '@/pages/team/TeamGate';
import { subscribe } from '@/lib/snapshotStore';
import { loadActiveTeamMember, primaryRoleOf } from '@/lib/teamViewing';
import { creatorRowOf } from '@/lib/teamModels';
import {
  addTimeOff,
  deleteTimeOff,
  loadTimeOff,
  type TimeOffKind,
  type TimeOffRecord,
} from '@/lib/teamAssignments';
import {
  CATEGORY_BLOCK_CLASS,
  CATEGORY_DOT_CLASS,
  CATEGORY_TITLE,
  STATUS_PILL_CLASS,
  addDays,
  assignmentsOf,
  durationMinutes,
  endOfMonthIso,
  fmtDuration,
  fmtDmY,
  fmtTime,
  fmtWeekRange,
  isoDate,
  loadShifts,
  rangeLabel,
  startOfMonthIso,
  startOfWeek,
  viewDays,
  weekStartOfIso,
  type AssignmentStatus,
  type ScheduleRange,
  type Shift,
  type StreamAssignment,
} from '@/lib/schedule';
import { safeObj, safeTrim } from '@/lib/strings';

/* ---------- Local view helpers (strict dd/mm/yyyy user-facing dates) ---------- */

interface SlotRow {
  shift: Shift;
  assignment: StreamAssignment | null;
}

const SLOT_PILL: Record<AssignmentStatus, string> = {
  confirmed: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300',
  needs_cover: 'border-red-400/30 bg-red-400/10 text-red-300',
  unassigned: 'border-amber-400/30 bg-amber-400/10 text-amber-300',
};

const SLOT_LABEL: Record<AssignmentStatus, string> = {
  confirmed: 'Confirmed',
  needs_cover: 'Needs Cover',
  unassigned: 'Open Slot',
};

const TIME_OFF_KIND_LABEL: Record<TimeOffKind, string> = {
  day_off: 'Day Off',
  emergency: 'Emergency Leave',
};

function modelNameOf(creatorId: string): string {
  const row = creatorRowOf(safeTrim(creatorId));
  return (
    safeTrim(row.display_name) || safeTrim(row.name) || safeTrim(row.stage_name) || 'Unknown model'
  );
}

function platformListOf(shift: Shift): string {
  return safeTrim(shift.platform) || 'Unspecified';
}

function isOpenSlot(slot: StreamAssignment): boolean {
  return slot.status !== 'confirmed' || !slot.assignedMemberId;
}

/* The selected member's slots on each shift — read from the same parent
   schedule_shifts rows the Admin and Model portals edit (no duplicates). */
function mySlots(shifts: Shift[], memberId: string): SlotRow[] {
  const rows: SlotRow[] = [];
  for (const shift of shifts) {
    for (const assignment of assignmentsOf(shift)) {
      if (assignment.assignedMemberId === memberId) rows.push({ shift, assignment });
    }
  }
  return rows;
}

/* ---------- Dark-mode month calendar popover (dd/mm/yyyy picker) ---------- */

function CalendarPickerPopover({
  anchorDateIso,
  onClose,
  onPickDate,
  onPickRange,
}: {
  anchorDateIso: string;
  onClose: () => void;
  onPickDate: (dateIso: string) => void;
  onPickRange: (startIso: string, endIso: string) => void;
}) {
  const [monthIso, setMonthIso] = useState(anchorDateIso.slice(0, 8) + '01');
  const [rangeStart, setRangeStart] = useState<string | null>(null);

  const [y, m] = monthIso.split('-').map(Number);
  const first = new Date(y || 1970, (m || 1) - 1, 1);
  const gridStart = startOfWeek(first);
  const todayIso = isoDate(new Date());

  const cells = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const inMonth = (day: Date) => day.getMonth() === first.getMonth();

  const shiftMonth = (delta: number) => {
    const next = new Date(first.getFullYear(), first.getMonth() + delta, 1);
    setMonthIso(isoDate(next));
  };

  const cellClass = (day: Date) => {
    const dayIso = isoDate(day);
    const selected = rangeStart === dayIso;
    return (
      'flex h-9 w-9 items-center justify-center rounded-lg text-xs transition-colors ' +
      (selected
        ? 'bg-[#FF1493] text-white'
        : !inMonth(day)
          ? 'text-[#444444]'
          : dayIso === todayIso
            ? 'text-[#FF1493] font-semibold'
            : 'text-white hover:bg-white/10')
    );
  };

  const handleDayClick = (day: Date) => {
    const dayIso = isoDate(day);
    if (rangeStart) {
      if (dayIso < rangeStart) {
        onPickRange(dayIso, rangeStart);
      } else {
        onPickRange(rangeStart, dayIso);
      }
      setRangeStart(null);
      return;
    }
    setRangeStart(dayIso);
  };

  const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];

  return (
    <div className="absolute right-0 z-40 mt-2 w-[300px] rounded-2xl border border-white/10 bg-[#0A0A0A] p-4 shadow-2xl">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => shiftMonth(-1)}
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#111111] text-[#888888] hover:text-white"
        >
          <ChevronLeft size={14} />
        </button>
        <p className="text-sm font-semibold text-white">{months[first.getMonth()]} {first.getFullYear()}</p>
        <button
          type="button"
          onClick={() => shiftMonth(1)}
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#111111] text-[#888888] hover:text-white"
        >
          <ChevronRight size={14} />
        </button>
      </div>

      <div className="mt-3 grid grid-cols-7 gap-1 text-center text-[10px] uppercase tracking-wide text-[#666666]">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((label) => (
          <span key={label}>{label}</span>
        ))}
      </div>
      <div className="mt-1 grid grid-cols-7 gap-1">
        {cells.map((day, i) => {
          const dayIso = isoDate(day);
          return (
            <button key={dayIso + '-' + i} type="button" onClick={() => handleDayClick(day)} className={cellClass(day)}>
              {day.getDate()}
            </button>
          );
        })}
      </div>

      <p className="mt-3 text-[10px] leading-relaxed text-[#666666]">
        Click one date to jump there, or click two dates for a custom From–To range (dd/mm/yyyy shown in the range label).
      </p>

      <div className="mt-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onPickDate(todayIso)}
          className="rounded-lg border border-white/10 bg-[#111111] px-3 py-1.5 text-xs text-[#888888] transition-colors hover:border-[#FF1493]/50 hover:text-white"
        >
          Today
        </button>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-white/10 bg-[#111111] px-3 py-1.5 text-xs text-[#888888] transition-colors hover:border-white/25 hover:text-white"
        >
          Close
        </button>
      </div>
    </div>
  );
}

/* ---------- Page ---------- */

function TeamScheduleInner() {
  const [member, setMember] = useState(() => loadActiveTeamMember());
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [timeOff, setTimeOff] = useState<TimeOffRecord[]>([]);

  const [range, setRange] = useState<ScheduleRange>(() => ({
    startIso: isoDate(startOfWeek(new Date())),
    endIso: isoDate(addDays(startOfWeek(new Date()), 6)),
    view: 'week',
  }));
  const [scope, setScope] = useState<'mine' | 'all'>('mine');
  const [pickerOpen, setPickerOpen] = useState(false);

  const [offOpen, setOffOpen] = useState(false);
  const [offDate, setOffDate] = useState('');
  const [offKind, setOffKind] = useState<TimeOffKind>('day_off');
  const [offReason, setOffReason] = useState('');
  const [offSaved, setOffSaved] = useState(false);

  const reload = async () => {
    const [nextShifts] = await Promise.all([loadShifts()]);
    setShifts(nextShifts);
    setTimeOff(loadTimeOff());
  };

  /* Live cross-portal sync: any Admin/Model change to the shared shift rows
     or the time-off table re-renders this page immediately. */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const nextShifts = await loadShifts();
      if (cancelled) return;
      setShifts(nextShifts);
      setTimeOff(loadTimeOff());
    })();
    const unsubscribe = subscribe(() => {
      (async () => {
        const nextShifts = await loadShifts();
        if (cancelled) return;
        setShifts(nextShifts);
        setTimeOff(loadTimeOff());
      })();
    });
    return unsubscribe;
  }, []);

  /* Follow the header "VIEWING AS" selector (including cross-tab changes). */
  useEffect(() => {
    const syncMember = () => setMember(loadActiveTeamMember());
    syncMember();
    window.addEventListener('focus', syncMember);
    window.addEventListener('storage', syncMember);
    return () => {
      window.removeEventListener('focus', syncMember);
      window.removeEventListener('storage', syncMember);
    };
  }, []);

  const days = useMemo(() => viewDays(range), [range]);
  const rangeStartIso = range.startIso;
  const rangeEndIso = range.endIso;
  const todayIso = isoDate(new Date());

  const rangeShifts = useMemo(
    () => shifts.filter((s) => s.shift_date >= rangeStartIso && s.shift_date <= rangeEndIso),
    [shifts, rangeStartIso, rangeEndIso]
  );

  const memberId = member?.id ?? '';
  const myRowsAll = useMemo(() => mySlots(shifts, memberId), [shifts, memberId]);
  const myRowsInRange = useMemo(() => mySlots(rangeShifts, memberId), [rangeShifts, memberId]);

  const scopeRows: SlotRow[] = useMemo(() => {
    if (scope === 'mine') return myRowsInRange;
    const rows: SlotRow[] = [];
    for (const shift of rangeShifts) {
      const slots = assignmentsOf(shift);
      if (slots.length === 0) {
        rows.push({ shift, assignment: null });
      } else {
        for (const assignment of slots) rows.push({ shift, assignment });
      }
    }
    return rows;
  }, [scope, myRowsInRange, rangeShifts]);

  /* Shifts that actually appear on the calendar for the active scope. */
  const calendarShifts: Shift[] = useMemo(() => {
    if (scope === 'all') return rangeShifts;
    const ids = new Set(myRowsInRange.map((row) => row.shift.id));
    return rangeShifts.filter((shift) => ids.has(shift.id));
  }, [scope, rangeShifts, myRowsInRange]);

  const shiftsByDate = useMemo(() => {
    const map = new Map<string, Shift[]>();
    for (const shift of calendarShifts) {
      const list = map.get(shift.shift_date) ?? [];
      list.push(shift);
      map.set(shift.shift_date, list);
    }
    return map;
  }, [calendarShifts]);

  /* KPIs — real data only, extraHours from Admin slot edits included. */
  const assignedShiftCount =
    scope === 'mine'
      ? new Set(myRowsInRange.map((row) => row.shift.id)).size
      : new Set(rangeShifts.map((shift) => shift.id)).size;

  const totalMinutes = useMemo(() => {
    if (scope === 'mine') {
      return myRowsInRange.reduce(
        (sum, row) => sum + durationMinutes(row.shift) + (row.assignment?.extraHours ?? 0) * 60,
        0
      );
    }
    return rangeShifts.reduce(
      (sum, shift) =>
        sum +
        durationMinutes(shift) +
        assignmentsOf(shift).reduce((extra, slot) => extra + (slot.extraHours ?? 0) * 60, 0),
      0
    );
  }, [scope, myRowsInRange, rangeShifts]);

  const openSlotCount = useMemo(() => {
    const rows = scope === 'mine' ? myRowsInRange.map((r) => r.shift) : rangeShifts;
    const seen = new Set<string>();
    let open = 0;
    for (const shift of rows) {
      if (seen.has(shift.id)) continue;
      seen.add(shift.id);
      open += assignmentsOf(shift).filter(isOpenSlot).length;
    }
    return open;
  }, [scope, myRowsInRange, rangeShifts]);

  const myLeave = useMemo(
    () => timeOff.filter((row) => row.memberId === memberId),
    [timeOff, memberId]
  );

  const leaveByDate = useMemo(() => {
    const map = new Map<string, TimeOffRecord>();
    for (const row of myLeave) map.set(row.date, row);
    return map;
  }, [myLeave]);

  if (!member) return null;

  /* Step the range back/forward based on the active view. */
  const stepRange = (delta: number) => {
    setRange((prev) => {
      const [y, m, d] = prev.startIso.split('-').map(Number);
      const anchor = new Date(y || 1970, (m || 1) - 1, d || 1);
      const step = prev.view === 'day' ? delta : prev.view === 'month' ? delta * 30 : delta * 7;
      const next = addDays(anchor, step);
      const nextIso = isoDate(next);
      return {
        view: prev.view,
        startIso: prev.view === 'month' ? nextIso.slice(0, 8) + '01' : nextIso,
        endIso:
          prev.view === 'day'
            ? nextIso
            : prev.view === 'month'
              ? endOfMonthIso(next)
              : isoDate(addDays(next, prev.view === 'custom' ? 0 : 6)),
      };
    });
  };

  const setView = (view: 'day' | 'week' | 'month') => {
    setRange((prev) => {
      if (view === 'day') return { view, startIso: prev.startIso, endIso: prev.startIso };
      if (view === 'month') {
        const [y, m, d] = prev.startIso.split('-').map(Number);
        const anchor = new Date(y || 1970, (m || 1) - 1, d || 1);
        return { view, startIso: startOfMonthIso(anchor), endIso: endOfMonthIso(anchor) };
      }
      const weekStartIso = weekStartOfIso(prev.startIso);
      return {
        view,
        startIso: weekStartIso,
        endIso: isoDate(addDays(new Date(weekStartIso + 'T00:00:00'), 6)),
      };
    });
  };

  const resetToCurrentWeek = () =>
    setRange({
      view: 'week',
      startIso: isoDate(startOfWeek(new Date())),
      endIso: isoDate(addDays(startOfWeek(new Date()), 6)),
    });

  const isDefaultWeek = range.view === 'week' && range.startIso === isoDate(startOfWeek(new Date()));

  const submitTimeOff = () => {
    if (!offDate) return;
    addTimeOff(member.id, offDate, offKind, offReason);
    setOffDate('');
    setOffReason('');
    setOffKind('day_off');
    setOffOpen(false);
    setOffSaved(true);
    window.setTimeout(() => setOffSaved(false), 2500);
    void reload();
  };

  const roleBadges = (member.roles.length > 0
    ? member.roles
    : [primaryRoleOf(member) || 'Team Member']
  ).filter(Boolean);

  const kpis = [
    { label: 'ASSIGNED SHIFTS', value: String(assignedShiftCount), subtitle: scope === 'mine' ? 'Shifts with your assignment' : 'Shift blocks in range' },
    { label: 'TOTAL HOURS', value: fmtDuration(totalMinutes), subtitle: 'Includes extra hours added by Admin' },
    { label: 'OPEN / NEEDS COVER', value: String(openSlotCount), subtitle: 'Slots waiting for a teammate' },
  ];

  return (
    <div>
      {/* Header with role badges */}
      <div className="mb-8">
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#FF1493]/15 text-[#FF1493]">
            <CalendarDays size={20} />
          </span>
          <h1 className="text-3xl font-semibold tracking-tight text-white">Schedule &amp; Calendar</h1>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-sm text-[#888888]">
            Viewing as <span className="font-semibold text-white">{safeTrim(member.fullName) || 'Team member'}</span>
          </span>
          {roleBadges.map((role) => (
            <span
              key={role}
              className="rounded-full border border-[#FF1493]/60 bg-[#FF1493]/15 px-3 py-1 text-[10px] font-semibold text-[#FF1493]"
            >
              {role}
            </span>
          ))}
        </div>
        <p className="mt-2 text-sm text-[#888888]">
          Synced live with the Admin and Model schedules — shifts update here the moment they change.
        </p>
      </div>

      {/* Controls bar: scope + navigation + calendar picker + view switcher */}
      <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: 'mine' as const, label: 'My Shifts' },
                { key: 'all' as const, label: 'All Team' },
              ]
            ).map((option) => (
              <button
                key={option.key}
                onClick={() => setScope(option.key)}
                className={
                  'rounded-full border px-4 py-1.5 text-xs transition-colors ' +
                  (scope === option.key
                    ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                    : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
                }
              >
                {option.key === 'mine' ? 'My Shifts' : 'All Team'}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => stepRange(-1)}
              className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-xs text-[#888888] transition-colors hover:border-white/25 hover:text-white"
            >
              <ChevronLeft size={13} />
              Previous
            </button>
            <button
              onClick={resetToCurrentWeek}
              className="rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-xs text-[#888888] transition-colors hover:border-white/25 hover:text-white"
            >
              Current Week
            </button>
            <button
              onClick={() => stepRange(1)}
              className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-xs text-[#888888] transition-colors hover:border-white/25 hover:text-white"
            >
              Next
              <ChevronRight size={13} />
            </button>

            <div className="relative">
              <button
                onClick={() => setPickerOpen((open) => !open)}
                className="flex items-center gap-1.5 rounded-lg border border-[#FF1493]/40 bg-[#FF1493]/10 px-3 py-2 text-xs text-[#FF1493] transition-colors hover:bg-[#FF1493]/20"
              >
                <CalendarDays size={13} />
                Calendar Picker
              </button>
              {pickerOpen && (
                <CalendarPickerPopover
                  anchorDateIso={range.startIso}
                  onClose={() => setPickerOpen(false)}
                  onPickDate={(dateIso) => {
                    setRange({ view: 'day', startIso: dateIso, endIso: dateIso });
                    setPickerOpen(false);
                  }}
                  onPickRange={(startIso, endIso) => {
                    setRange({ view: 'custom', startIso, endIso });
                    setPickerOpen(false);
                  }}
                />
              )}
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {(
            [
              { key: 'day' as const, label: 'Day' },
              { key: 'week' as const, label: 'Week' },
              { key: 'month' as const, label: 'Month' },
            ]
          ).map((option) => (
            <button
              key={option.key}
              onClick={() => setView(option.key)}
              className={
                'rounded-full border px-4 py-1.5 text-xs transition-colors ' +
                (range.view === option.key
                  ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                  : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
              }
            >
              {option.label}
            </button>
          ))}
          {range.view === 'custom' && (
            <span className="rounded-full border border-[#FF1493]/60 bg-[#FF1493]/15 px-4 py-1.5 text-xs text-[#FF1493]">
              Custom Range
            </span>
          )}

          <span className="ml-auto flex items-center gap-2">
            <span className="rounded-full border border-white/10 bg-[#111111] px-4 py-1.5 text-xs text-white">
              {rangeLabel(range)}
            </span>
            {!isDefaultWeek && (
              <button
                onClick={resetToCurrentWeek}
                className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-xs text-[#888888] transition-colors hover:border-[#FF1493]/50 hover:text-white"
              >
                <RotateCcw size={12} />
                Reset to Current Week
              </button>
            )}
          </span>
        </div>
      </div>

      {/* KPI row */}
      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        {kpis.map((kpi) => (
          <div key={kpi.label} className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
            <p className="text-[11px] tracking-wide text-[#888888]">{kpi.label}</p>
            <p className="mt-3 text-3xl font-semibold text-white">{kpi.value}</p>
            <p className="mt-2 text-xs text-[#666666]">{kpi.subtitle}</p>
          </div>
        ))}
      </div>

      {/* Shift calendar grid */}
      <div className="mt-10 rounded-2xl border border-white/10 bg-[#0A0A0A]">
        <div className="border-b border-white/10 px-6 py-4">
          <h2 className="text-lg font-semibold tracking-tight text-white">SHIFT CALENDAR</h2>
          <p className="mt-1 text-xs text-[#888888]">
            {scope === 'mine' ? 'Your assigned shifts' : 'Every shift across the team'} · {rangeLabel(range)} · dd/mm/yyyy
          </p>
        </div>

        <div className="grid grid-cols-1 gap-px bg-white/5 p-4 sm:grid-cols-4 lg:grid-cols-7">
          {days.map((day, index) => {
            const dayIso = isoDate(day);
            const dayShifts = (shiftsByDate.get(dayIso) ?? []).sort((a, b) =>
              a.start_time.localeCompare(b.start_time)
            );
            const isToday = dayIso === todayIso;
            const leave = leaveByDate.get(dayIso);
            return (
              <div
                key={dayIso + '-' + index}
                className={
                  'flex min-h-[200px] flex-col bg-[#0A0A0A] ' +
                  (range.view === 'week' && index >= 5 ? 'sm:col-span-2 lg:col-span-1' : '')
                }
              >
                <div className="border-b border-white/10 px-3 py-3">
                  <p
                    className={
                      'text-xs font-medium uppercase tracking-wide ' +
                      (isToday ? 'text-[#FF1493]' : 'text-[#888888]')
                    }
                  >
                    {range.view === 'day'
                      ? fmtDmY(dayIso)
                      : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][index % 7]}
                  </p>
                  <p className={'mt-0.5 text-sm font-semibold ' + (isToday ? 'text-[#FF1493]' : 'text-white')}>
                    {day.getDate()}
                  </p>
                  <p className="mt-0.5 text-[10px] text-[#555555]">{fmtDmY(dayIso)}</p>
                  {leave && (
                    <span className="mt-1.5 inline-block rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[9px] font-semibold text-amber-300">
                      {TIME_OFF_KIND_LABEL[leave.kind]}
                    </span>
                  )}
                </div>
                <div className="flex-1 space-y-2 p-2">
                  {dayShifts.length === 0 ? (
                    <div className="flex h-full min-h-[110px] items-center justify-center rounded-xl border border-dashed border-white/5 text-[10px] uppercase tracking-wide text-[#555555]">
                      No shifts
                    </div>
                  ) : (
                    dayShifts.map((shift) => {
                      const slots =
                        scope === 'mine'
                          ? myRowsInRange.filter((row) => row.shift.id === shift.id).map((row) => row.assignment)
                          : assignmentsOf(shift).map((assignment) => assignment);
                      return (
                        <div
                          key={shift.id}
                          className={'w-full rounded-xl border p-2.5 ' + CATEGORY_BLOCK_CLASS[shift.category]}
                        >
                          <p className="flex items-center gap-1 text-[11px] font-semibold text-white">
                            <Clock size={9} />
                            {fmtTime(shift.start_time)} – {fmtTime(shift.end_time)}
                          </p>
                          <p className="mt-1 truncate text-xs text-white">
                            {modelNameOf(shift.creator_id)} · {platformListOf(shift)}
                          </p>
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {slots.filter((slot): slot is StreamAssignment => slot !== null).length === 0 ? (
                              <span
                                className={
                                  'rounded-full border px-2 py-0.5 text-[9px] font-semibold ' +
                                  STATUS_PILL_CLASS[shift.status]
                                }
                              >
                                {shift.status}
                              </span>
                            ) : (
                              slots.map((slot, i) =>
                                slot ? (
                                  <span
                                    key={(slot.role || 'role') + '-' + i}
                                    className={
                                      'rounded-full border px-2 py-0.5 text-[9px] font-semibold ' + SLOT_PILL[slot.status]
                                    }
                                  >
                                    {slot.role}: {SLOT_LABEL[slot.status]}
                                  </span>
                                ) : null
                              )
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Shift roster & duty log */}
      <div className="mt-10 rounded-2xl border border-white/10 bg-[#0A0A0A]">
        <div className="border-b border-white/10 px-6 py-4">
          <h2 className="text-lg font-semibold tracking-tight text-white">SHIFT ROSTER &amp; DUTY LOG</h2>
          <p className="mt-1 text-xs text-[#888888]">
            {scope === 'mine' ? 'Your assignments' : 'All team assignments'} within {rangeLabel(range)}
          </p>
        </div>

        {scopeRows.length === 0 ? (
          <div className="flex min-h-[160px] flex-col items-center justify-center gap-2">
            <Users size={18} className="text-[#555555]" />
            <p className="text-sm text-[#666666]">
              {scope === 'mine'
                ? 'No shifts are assigned to you in this range yet.'
                : 'No team assignments in this range yet.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 text-[10px] uppercase tracking-wide text-[#888888]">
                  <th className="px-6 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Time Window</th>
                  <th className="px-4 py-3 font-medium">Duration</th>
                  <th className="px-4 py-3 font-medium">Linked Model</th>
                  <th className="px-4 py-3 font-medium">Platform / Category</th>
                  <th className="px-6 py-3 font-medium">Role &amp; Status</th>
                </tr>
              </thead>
              <tbody>
                {scopeRows.map((row, index) => {
                  const { shift, assignment } = row;
                  const extra = assignment?.extraHours ?? 0;
                  return (
                    <tr
                      key={shift.id + '-' + index}
                      className="border-b border-white/5 text-[#888888] last:border-0 hover:bg-white/[0.03]"
                    >
                      <td className="whitespace-nowrap px-6 py-3.5 text-white">{fmtDmY(shift.shift_date)}</td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        {fmtTime(shift.start_time)} – {fmtTime(shift.end_time)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        {fmtDuration(durationMinutes(shift))}
                        {extra > 0 && (
                          <span className="ml-2 rounded-full border border-[#FF1493]/40 bg-[#FF1493]/10 px-2 py-0.5 text-[10px] font-semibold text-[#FF1493]">
                            +{extra}h extra
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-white">{modelNameOf(shift.creator_id)}</td>
                      <td className="px-4 py-3.5">
                        <span className="flex items-center gap-2">
                          <span className={'h-1.5 w-1.5 rounded-full ' + CATEGORY_DOT_CLASS[shift.category]} />
                          <span className="text-white">{platformListOf(shift)}</span>
                          <span className="text-xs">{CATEGORY_TITLE[shift.category]}</span>
                        </span>
                      </td>
                      <td className="px-6 py-3.5">
                        {assignment ? (
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded-full border border-white/10 bg-black/40 px-2.5 py-1 text-[10px] font-semibold text-white">
                              {assignment.role || 'Team'}
                            </span>
                            <span
                              className={
                                'rounded-full border px-2.5 py-1 text-[10px] font-semibold ' + SLOT_PILL[assignment.status]
                              }
                            >
                              {SLOT_LABEL[assignment.status]}
                            </span>
                          </span>
                        ) : (
                          <span
                            className={
                              'inline-block rounded-full border px-3 py-1 text-[10px] ' + STATUS_PILL_CLASS[shift.status]
                            }
                          >
                            {shift.status}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Request Time Off — writes the same queue the Admin Team Schedule reads */}
      <div className="mt-10 rounded-2xl border border-white/10 bg-[#0A0A0A]">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-white">REQUEST TIME OFF</h2>
            <p className="mt-1 text-xs text-[#888888]">
              Approved leave is visible to Admin immediately and blocked out on your calendar above.
            </p>
          </div>
          <button
            onClick={() => setOffOpen((open) => !open)}
            className="flex items-center gap-2 rounded-lg bg-[#FF1493] px-4 py-2.5 text-sm font-bold text-white transition-opacity hover:opacity-90"
          >
            <CalendarX size={15} />
            Request Time Off
          </button>
        </div>

        {offSaved && (
          <p className="mx-6 mt-4 rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-4 py-2.5 text-xs text-emerald-300">
            Time-off request submitted — Admin can see it in the Time Off Requests queue.
          </p>
        )}

        {offOpen && (
          <div className="mx-6 mt-4 grid gap-3 rounded-2xl border border-white/10 bg-[#111111] p-4 sm:grid-cols-3">
            <label className="block">
              <span className="text-[10px] uppercase tracking-wide text-[#888888]">Date (dd/mm/yyyy)</span>
              <input
                type="date"
                value={offDate}
                onChange={(e) => setOffDate(e.target.value)}
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0A0A0A] px-3 text-sm text-white outline-none transition-colors focus:border-[#FF1493]"
              />
            </label>
            <label className="block">
              <span className="text-[10px] uppercase tracking-wide text-[#888888]">Type</span>
              <select
                value={offKind}
                onChange={(e) => setOffKind(e.target.value === 'emergency' ? 'emergency' : 'day_off')}
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0A0A0A] px-3 text-sm text-white outline-none transition-colors focus:border-[#FF1493]"
              >
                <option value="day_off">Day Off</option>
                <option value="emergency">Emergency Leave</option>
              </select>
            </label>
            <label className="block">
              <span className="text-[10px] uppercase tracking-wide text-[#888888]">Reason (optional)</span>
              <input
                type="text"
                value={offReason}
                onChange={(e) => setOffReason(e.target.value)}
                placeholder="Why you need this day"
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0A0A0A] px-3 text-sm text-white placeholder:text-[#555555] outline-none transition-colors focus:border-[#FF1493]"
              />
            </label>
            <div className="sm:col-span-3">
              <button
                onClick={submitTimeOff}
                disabled={!offDate}
                className="flex min-h-[44px] items-center gap-2 rounded-xl bg-[#FF1493] px-5 text-xs font-bold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Send size={13} />
                Submit Request
              </button>
            </div>
          </div>
        )}

        <div className="px-6 py-4">
          <p className="text-[10px] uppercase tracking-wide text-[#666666]">My approved leave</p>
          {myLeave.length === 0 ? (
            <p className="mt-2 text-sm text-[#666666]">No approved time off on record.</p>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2">
              {myLeave.map((row) => (
                <span
                  key={row.id}
                  className="flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1.5 text-[11px] text-amber-300"
                >
                  <Check size={11} />
                  {fmtDmY(row.date)} · {TIME_OFF_KIND_LABEL[row.kind]}
                  {row.reason ? ' · ' + row.reason : ''}
                  <button
                    data-skip-delete-confirm
                    onClick={() => {
                      deleteTimeOff(row.id);
                      void reload();
                    }}
                    className="text-amber-300/60 transition-colors hover:text-white"
                    aria-label="Remove time off"
                  >
                    <Trash2 size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function TeamSchedule() {
  return <TeamGate path="/team/schedule">{<TeamScheduleInner />}</TeamGate>;
}
