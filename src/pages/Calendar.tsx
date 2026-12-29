import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";

import { FadeIn } from "@/components/motion";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";
import { Section } from "@/components/layout/Section";
import { EmptyState } from "@/components/states/EmptyState";
import { ErrorState } from "@/components/states/ErrorState";
import { LoadingState } from "@/components/states/LoadingState";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useUser } from "@/lib/auth";
import { LEAVE_NAMES } from "@/lib/leaveRules";
import { cn } from "@/lib/utils";
import type { LeaveCode } from "@/lib/types";

type ViewKind = "month" | "week" | "day" | "list";

type CalendarEntry = {
  id: string;
  employeeId: string;
  employeeName: string;
  department: string;
  leaveCode: LeaveCode;
  duration: "full" | "half";
  days: number;
  startDate: string;
  endDate: string;
};

type Bar = { entry: CalendarEntry; start: number; end: number; lane: number };

const VIEWS: { value: ViewKind; label: string }[] = [
  { value: "month", label: "Month" },
  { value: "week", label: "Week" },
  { value: "day", label: "Day" },
  { value: "list", label: "List" },
];

const LEAVE_CODES = Object.keys(LEAVE_NAMES) as LeaveCode[];

const LEAVE_COLOR: Record<LeaveCode, string> = {
  CL: "var(--leave-casual)",
  PL: "var(--leave-planned)",
  SL: "var(--leave-sick)",
  UL: "var(--leave-unpaid)",
  CO: "var(--leave-comp-off)",
  PAT: "var(--leave-paternity)",
  MAT: "var(--leave-maternity)",
  COMP: "var(--leave-compassionate)",
};

const BAR_STEP = 24;
const MONTH_BAR_TOP = 40;
const WEEK_BAR_TOP = 8;
const DAY_MS = 86_400_000;

function parse(iso: string) {
  return Date.parse(`${iso}T00:00:00Z`);
}

function toIso(ms: number) {
  return new Date(ms).toISOString().slice(0, 10);
}

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function localToday() {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function addDays(iso: string, count: number) {
  return toIso(parse(iso) + count * DAY_MS);
}

function daysBetween(from: string, to: string) {
  return Math.round((parse(to) - parse(from)) / DAY_MS);
}

function weekdayMondayFirst(iso: string) {
  return (new Date(parse(iso)).getUTCDay() + 6) % 7;
}

function startOfWeek(iso: string) {
  return addDays(iso, -weekdayMondayFirst(iso));
}

function startOfMonth(iso: string) {
  return `${iso.slice(0, 8)}01`;
}

function addMonths(iso: string, count: number) {
  const date = new Date(parse(startOfMonth(iso)));
  date.setUTCMonth(date.getUTCMonth() + count);
  return toIso(date.getTime());
}

function rangeFor(view: ViewKind, anchor: string): { from: string; to: string } {
  if (view === "week") {
    const from = startOfWeek(anchor);
    return { from, to: addDays(from, 6) };
  }
  if (view === "day") return { from: anchor, to: anchor };
  const first = startOfMonth(anchor);
  const last = addDays(addMonths(first, 1), -1);
  if (view === "list") return { from: first, to: last };
  return { from: startOfWeek(first), to: addDays(last, 6 - weekdayMondayFirst(last)) };
}

function shiftAnchor(view: ViewKind, anchor: string, direction: 1 | -1) {
  if (view === "month" || view === "list") return addMonths(anchor, direction);
  if (view === "week") return addDays(anchor, 7 * direction);
  return addDays(anchor, direction);
}

function formatDay(iso: string, options: Intl.DateTimeFormatOptions) {
  return new Date(parse(iso)).toLocaleDateString(undefined, { timeZone: "UTC", ...options });
}

function periodLabel(view: ViewKind, anchor: string) {
  if (view === "month" || view === "list") return formatDay(anchor, { month: "long", year: "numeric" });
  if (view === "day") return formatDay(anchor, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const from = startOfWeek(anchor);
  const to = addDays(from, 6);
  return `${formatDay(from, { day: "numeric", month: "short" })} – ${formatDay(to, { day: "numeric", month: "short", year: "numeric" })}`;
}

function describeDates(entry: CalendarEntry) {
  const start = formatDay(entry.startDate, { day: "numeric", month: "short" });
  const range =
    entry.startDate === entry.endDate
      ? start
      : `${start} – ${formatDay(entry.endDate, { day: "numeric", month: "short" })}`;
  const amount = entry.duration === "half" ? "Half day" : `${entry.days} ${entry.days === 1 ? "day" : "days"}`;
  return `${range} · ${amount}`;
}

function initials(name: string) {
  return name
    .split(" ")
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function isActiveOn(entry: CalendarEntry, day: string) {
  return entry.startDate <= day && entry.endDate >= day;
}

function placeBars(entries: CalendarEntry[], weekStart: string, columns: number) {
  const weekEnd = addDays(weekStart, columns - 1);
  const bars: Bar[] = entries
    .filter((entry) => entry.startDate <= weekEnd && entry.endDate >= weekStart)
    .map((entry) => ({
      entry,
      start: Math.max(0, daysBetween(weekStart, entry.startDate)),
      end: Math.min(columns - 1, daysBetween(weekStart, entry.endDate)),
      lane: 0,
    }))
    .sort((a, b) => a.start - b.start || b.end - a.end);

  const laneEnds: number[] = [];
  for (const bar of bars) {
    const free = laneEnds.findIndex((end) => end < bar.start);
    bar.lane = free === -1 ? laneEnds.length : free;
    laneEnds[bar.lane] = bar.end;
  }
  return { bars, lanes: laneEnds.length };
}

function readStoredView(key: string): ViewKind {
  const stored = window.localStorage.getItem(key);
  const match = VIEWS.find((item) => item.value === stored);
  return match ? match.value : "month";
}

async function loadEntries({ from, to }: { from: string; to: string }): Promise<CalendarEntry[]> {
  const response = await fetch(`/api/calendar?from=${from}&to=${to}`);
  const body = (await response.json().catch(() => ({}))) as { entries?: CalendarEntry[]; error?: string };
  if (!response.ok) throw new Error(body.error ?? "Could not load the shared calendar.");
  return body.entries ?? [];
}

function BarLayer({ bars, columns, top }: { bars: Bar[]; columns: number; top: number }) {
  return (
    <div className="pointer-events-none absolute inset-0">
      {bars.map((bar) => (
        <div
          key={`${bar.entry.id}-${bar.start}`}
          title={`${bar.entry.employeeName} · ${LEAVE_NAMES[bar.entry.leaveCode]} · ${describeDates(bar.entry)}`}
          className="pointer-events-auto absolute flex h-5 items-center overflow-hidden rounded-md px-2 text-xs font-medium text-white"
          style={{
            top: top + bar.lane * BAR_STEP,
            left: `calc(${(bar.start / columns) * 100}% + 3px)`,
            width: `calc(${((bar.end - bar.start + 1) / columns) * 100}% - 6px)`,
            backgroundColor: LEAVE_COLOR[bar.entry.leaveCode],
          }}
        >
          <span className="truncate">
            {bar.entry.employeeName}
            {bar.entry.duration === "half" ? " · ½ day" : ""}
          </span>
        </div>
      ))}
    </div>
  );
}

function MonthView({ from, to, anchor, entries }: { from: string; to: string; anchor: string; entries: CalendarEntry[] }) {
  const today = localToday();
  const monthKey = anchor.slice(0, 7);
  const weeks: string[] = [];
  for (let start = from; start <= to; start = addDays(start, 7)) weeks.push(start);

  return (
    <div className="overflow-hidden rounded-lg border">
      <div className="grid grid-cols-7 border-b bg-muted/40 text-xs font-medium text-muted-foreground">
        {Array.from({ length: 7 }, (_, index) => (
          <div key={index} className="px-2 py-2 text-center">
            {formatDay(addDays("2024-01-01", index), { weekday: "short" })}
          </div>
        ))}
      </div>
      {weeks.map((weekStart) => {
        const { bars, lanes } = placeBars(entries, weekStart, 7);
        return (
          <div
            key={weekStart}
            className="relative border-b last:border-b-0"
            style={{ height: MONTH_BAR_TOP + Math.max(lanes, 1) * BAR_STEP + 8 }}
          >
            <div className="grid h-full grid-cols-7">
              {Array.from({ length: 7 }, (_, index) => addDays(weekStart, index)).map((day) => (
                <div
                  key={day}
                  className={cn(
                    "border-r p-2 text-sm last:border-r-0",
                    day.slice(0, 7) !== monthKey && "bg-muted/40 text-muted-foreground",
                  )}
                >
                  <span
                    className={cn(
                      "inline-flex size-7 items-center justify-center rounded-full",
                      day === today && "bg-primary font-semibold text-primary-foreground",
                    )}
                  >
                    {Number(day.slice(8))}
                  </span>
                </div>
              ))}
            </div>
            <BarLayer bars={bars} columns={7} top={MONTH_BAR_TOP} />
          </div>
        );
      })}
    </div>
  );
}

function WeekView({ from, entries }: { from: string; entries: CalendarEntry[] }) {
  const today = localToday();
  const days = Array.from({ length: 7 }, (_, index) => addDays(from, index));

  const byEmployee = new Map<string, { id: string; name: string; department: string; entries: CalendarEntry[] }>();
  for (const entry of entries) {
    const row = byEmployee.get(entry.employeeId) ?? {
      id: entry.employeeId,
      name: entry.employeeName,
      department: entry.department,
      entries: [],
    };
    row.entries.push(entry);
    byEmployee.set(entry.employeeId, row);
  }
  const rows = [...byEmployee.values()].sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="overflow-x-auto rounded-lg border">
      <div className="min-w-[720px]">
        <div className="grid grid-cols-[200px_repeat(7,minmax(0,1fr))] border-b bg-muted/40 text-xs font-medium text-muted-foreground">
          <div className="px-3 py-2">Employee</div>
          {days.map((day) => (
            <div key={day} className={cn("border-l px-2 py-2 text-center", day === today && "text-primary font-semibold")}>
              {formatDay(day, { weekday: "short", day: "numeric" })}
            </div>
          ))}
        </div>
        {rows.map((row) => {
          const { bars, lanes } = placeBars(row.entries, from, 7);
          return (
            <div key={row.id} className="grid grid-cols-[200px_repeat(7,minmax(0,1fr))] border-b last:border-b-0">
              <div className="flex min-w-0 flex-col justify-center px-3 py-2">
                <span className="truncate text-sm font-medium">{row.name}</span>
                <span className="truncate text-xs text-muted-foreground">{row.department}</span>
              </div>
              <div className="relative col-span-7" style={{ height: WEEK_BAR_TOP * 2 + Math.max(lanes, 1) * BAR_STEP }}>
                <div className="grid h-full grid-cols-7">
                  {days.map((day) => (
                    <div key={day} className="border-l" />
                  ))}
                </div>
                <BarLayer bars={bars} columns={7} top={WEEK_BAR_TOP} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function AbsenceRow({ entry }: { entry: CalendarEntry }) {
  return (
    <div className="flex items-center gap-4 px-4 py-3">
      <span
        aria-hidden
        className="flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white"
        style={{ backgroundColor: LEAVE_COLOR[entry.leaveCode] }}
      >
        {initials(entry.employeeName)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{entry.employeeName}</p>
        <p className="truncate text-sm text-muted-foreground">{entry.department}</p>
      </div>
      <div className="flex flex-col items-end gap-1 text-right text-sm">
        <Badge variant="outline">{LEAVE_NAMES[entry.leaveCode]}</Badge>
        <span className="text-muted-foreground">{describeDates(entry)}</span>
      </div>
    </div>
  );
}

function DayView({ day, entries }: { day: string; entries: CalendarEntry[] }) {
  const sorted = [...entries]
    .filter((entry) => isActiveOn(entry, day))
    .sort((a, b) => a.department.localeCompare(b.department) || a.employeeName.localeCompare(b.employeeName));
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {sorted.length} {sorted.length === 1 ? "person" : "people"} away on this day
      </p>
      <ul className="divide-y rounded-lg border">
        {sorted.map((entry) => (
          <li key={entry.id}>
            <AbsenceRow entry={entry} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function ListView({ from, to, entries }: { from: string; to: string; entries: CalendarEntry[] }) {
  const groups: { day: string; items: CalendarEntry[] }[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const items = entries.filter((entry) => isActiveOn(entry, day));
    if (items.length > 0) groups.push({ day, items });
  }

  return (
    <div className="space-y-6">
      {groups.map((group) => (
        <section key={group.day} className="space-y-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <span aria-hidden className="size-2 rounded-full bg-primary" />
            {formatDay(group.day, { weekday: "long", day: "numeric", month: "long" })}
            <span className="font-normal text-muted-foreground">· {group.items.length} away</span>
          </h3>
          <ul className="divide-y rounded-lg border">
            {group.items.map((entry) => (
              <li key={entry.id}>
                <AbsenceRow entry={entry} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

const Calendar = () => {
  const user = useUser();
  const storageKey = `leavesync.calendar-view.${user?.id ?? "guest"}`;
  const [view, setView] = useState<ViewKind>(() => readStoredView(storageKey));
  const [anchor, setAnchor] = useState(() => localToday());

  const range = useMemo(() => rangeFor(view, anchor), [view, anchor]);
  const { data, error, isPending, refetch } = useQuery({
    queryKey: ["calendar", range.from, range.to],
    queryFn: () => loadEntries(range),
    refetchInterval: 60_000,
    retry: false,
  });
  const entries = data ?? [];

  const handleViewChange = (value: string) => {
    const next = VIEWS.find((item) => item.value === value);
    if (!next) return;
    setView(next.value);
    window.localStorage.setItem(storageKey, next.value);
  };

  return (
    <PageContainer>
      <PageHeader
        title="Shared calendar"
        description="Who is away and when. Only approved leave is shown."
      />

      <FadeIn>
        <Section title="Team absences" description="Switch between views; your choice is remembered.">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="icon" aria-label="Previous period" onClick={() => setAnchor(shiftAnchor(view, anchor, -1))}>
                <ChevronLeft className="size-4" />
              </Button>
              <Button variant="outline" onClick={() => setAnchor(localToday())}>
                Today
              </Button>
              <Button variant="outline" size="icon" aria-label="Next period" onClick={() => setAnchor(shiftAnchor(view, anchor, 1))}>
                <ChevronRight className="size-4" />
              </Button>
              <h2 className="ml-2 text-lg font-semibold">{periodLabel(view, anchor)}</h2>
            </div>
            <ToggleGroup type="single" variant="outline" value={view} onValueChange={handleViewChange} aria-label="Calendar view">
              {VIEWS.map((item) => (
                <ToggleGroupItem key={item.value} value={item.value} aria-label={`${item.label} view`}>
                  {item.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>

          <ul className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted-foreground">
            {LEAVE_CODES.map((code) => (
              <li key={code} className="flex items-center gap-1.5">
                <span aria-hidden className="size-2.5 rounded-sm" style={{ backgroundColor: LEAVE_COLOR[code] }} />
                {LEAVE_NAMES[code]}
              </li>
            ))}
          </ul>

          {isPending ? <LoadingState variant="table" count={5} /> : null}

          {error ? <ErrorState message={error.message} onRetry={() => void refetch()} /> : null}

          {data && entries.length === 0 ? (
            <EmptyState
              icon={CalendarDays}
              title="No one is away in this period"
              description="Approved leave for the days shown will appear here. Use Previous or Next to look at other periods."
            />
          ) : null}

          {entries.length > 0 && view === "month" ? (
            <MonthView from={range.from} to={range.to} anchor={anchor} entries={entries} />
          ) : null}
          {entries.length > 0 && view === "week" ? <WeekView from={range.from} entries={entries} /> : null}
          {entries.length > 0 && view === "day" ? <DayView day={range.from} entries={entries} /> : null}
          {entries.length > 0 && view === "list" ? <ListView from={range.from} to={range.to} entries={entries} /> : null}
        </Section>
      </FadeIn>
    </PageContainer>
  );
};

export default Calendar;
