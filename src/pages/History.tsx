import { useQuery } from "@tanstack/react-query";

import { FadeIn } from "@/components/motion";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";
import { Section } from "@/components/layout/Section";
import { EmptyState } from "@/components/states/EmptyState";
import { ErrorState } from "@/components/states/ErrorState";
import { LoadingState } from "@/components/states/LoadingState";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Clock } from "@/lib/icons";
import { LEAVE_NAMES } from "@/lib/leaveRules";
import type { LeaveCode } from "@/lib/types";

type EntryKind = "credit" | "comp_off" | "deduction" | "expiry" | "outcome";

type HistoryEntry = {
  id: string;
  kind: EntryKind;
  leaveCode: LeaveCode;
  days: number;
  workDate: string | null;
  reason: string | null;
  note: string | null;
  byName: string | null;
  status: "approved" | "declined" | null;
  at: string;
};

async function loadHistory(): Promise<{ entries: HistoryEntry[] }> {
  const response = await fetch("/api/history");
  const body = (await response.json().catch(() => ({}))) as { entries?: HistoryEntry[]; error?: string };
  if (!response.ok) throw new Error(body.error ?? "Could not load your history.");
  return { entries: body.entries ?? [] };
}

const KIND_LABEL: Record<EntryKind, string> = {
  credit: "Credit",
  comp_off: "Comp Off",
  deduction: "Deduction",
  expiry: "Expired",
  outcome: "Request",
};

function kindBadge(entry: HistoryEntry) {
  if (entry.kind === "outcome") {
    return (
      <Badge variant={entry.status === "declined" ? "destructive" : "default"}>
        {entry.status === "declined" ? "Declined" : "Approved"}
      </Badge>
    );
  }
  if (entry.kind === "expiry") return <Badge variant="destructive">{KIND_LABEL.expiry}</Badge>;
  return <Badge variant={entry.kind === "deduction" ? "outline" : "secondary"}>{KIND_LABEL[entry.kind]}</Badge>;
}

function signedDays(entry: HistoryEntry) {
  if (entry.kind === "credit" || entry.kind === "comp_off") return `+${entry.days}`;
  if (entry.kind === "deduction" || entry.kind === "expiry") return `−${entry.days}`;
  return `${entry.days}`;
}

function formatDate(isoDate: string) {
  return new Date(`${isoDate}T00:00:00Z`).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatWhen(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function detailFor(entry: HistoryEntry) {
  const parts: string[] = [];
  if (entry.kind === "comp_off" && entry.workDate) parts.push(`Worked on ${formatDate(entry.workDate)}`);
  if (entry.reason) parts.push(entry.reason);
  if (entry.note) parts.push(`Note: “${entry.note}”`);
  if (entry.byName && entry.kind !== "outcome") parts.push(`by ${entry.byName}`);
  if (entry.kind === "outcome" && entry.byName) parts.push(`Decided by ${entry.byName}`);
  return parts.join(" · ");
}

const History = () => {
  const { data, error, isPending, refetch } = useQuery({
    queryKey: ["history"],
    queryFn: loadHistory,
    retry: false,
  });
  const entries = data?.entries ?? [];

  return (
    <PageContainer>
      <PageHeader
        title="History"
        description="Every credit, deduction, Comp Off allocation and request decision, newest first."
      />

      <FadeIn>
        <Section title="Activity" description="Balances change only for approved leave and recorded credits.">
          {isPending ? <LoadingState variant="table" count={5} /> : null}

          {error ? <ErrorState message={error.message} onRetry={() => void refetch()} /> : null}

          {data && entries.length === 0 ? (
            <EmptyState
              icon={Clock}
              title="No activity yet"
              description="Monthly credits, approved leave, Comp Off and request decisions will be listed here."
            />
          ) : null}

          {entries.length > 0 ? (
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Leave</TableHead>
                    <TableHead className="text-right">Days</TableHead>
                    <TableHead>Details</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {entries.map((entry) => (
                    <TableRow key={entry.id}>
                      <TableCell className="whitespace-nowrap align-top text-sm">{formatWhen(entry.at)}</TableCell>
                      <TableCell className="align-top">{kindBadge(entry)}</TableCell>
                      <TableCell className="align-top text-sm">{LEAVE_NAMES[entry.leaveCode]}</TableCell>
                      <TableCell className="text-right align-top font-medium tabular-nums">{signedDays(entry)}</TableCell>
                      <TableCell className="align-top text-sm text-muted-foreground">{detailFor(entry)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : null}
        </Section>
      </FadeIn>
    </PageContainer>
  );
};

export default History;
