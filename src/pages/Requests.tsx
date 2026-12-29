import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { FadeIn } from "@/components/motion";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";
import { Section } from "@/components/layout/Section";
import { EmptyState } from "@/components/states/EmptyState";
import { ErrorState } from "@/components/states/ErrorState";
import { LoadingState } from "@/components/states/LoadingState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useUser } from "@/lib/auth";
import { AlertCircle, Loader2, Send } from "@/lib/icons";
import { CalendarDays } from "lucide-react";
import {
  countRequestedDays,
  LEAVE_NAMES,
  leaveOptionsFor,
  PAID_BALANCE_CODES,
  SICK_SOURCE_CODES,
  shortfallMessage,
} from "@/lib/leaveRules";
import type { BalancesResponse, LeaveCode, LeaveStatus } from "@/lib/types";

type LeaveRequest = {
  id: string;
  leaveCode: LeaveCode;
  sourceCode: LeaveCode | null;
  startDate: string;
  endDate: string;
  duration: "full" | "half";
  days: number;
  reason: string;
  status: LeaveStatus;
  managerNote: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
  createdAt: string;
};

type RequestsResponse = { requests: LeaveRequest[]; pendingDays: Record<string, number> };

async function readJson<T>(response: Response): Promise<T & { error?: string }> {
  return (await response.json().catch(() => ({}))) as T & { error?: string };
}

async function loadBalances(): Promise<BalancesResponse> {
  const response = await fetch("/api/balances");
  const body = await readJson<BalancesResponse>(response);
  if (!response.ok) throw new Error(body.error ?? "Could not load your leave balances.");
  return body;
}

async function loadRequests(): Promise<RequestsResponse> {
  const response = await fetch("/api/requests");
  const body = await readJson<RequestsResponse>(response);
  if (!response.ok) throw new Error(body.error ?? "Could not load your leave requests.");
  return body;
}

type NewRequestInput = {
  leaveCode: LeaveCode;
  sourceCode: LeaveCode | null;
  startDate: string;
  endDate: string;
  duration: "full" | "half";
  reason: string;
};

async function submitRequest(input: NewRequestInput): Promise<void> {
  const response = await fetch("/api/requests", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const body = await readJson<{ id?: string }>(response);
  if (!response.ok) throw new Error(body.error ?? "Could not submit your leave request.");
}

const STATUS_LABEL: Record<LeaveStatus, string> = {
  pending: "Pending",
  approved: "Approved",
  declined: "Declined",
};

const STATUS_VARIANT: Record<LeaveStatus, "secondary" | "default" | "destructive"> = {
  pending: "secondary",
  approved: "default",
  declined: "destructive",
};

function formatDate(isoDate: string) {
  return new Date(`${isoDate}T00:00:00Z`).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatDays(days: number) {
  return `${days} ${days === 1 ? "day" : "days"}`;
}

const Requests = () => {
  const user = useUser();
  const queryClient = useQueryClient();
  const balancesQuery = useQuery({ queryKey: ["balances"], queryFn: loadBalances, retry: false });
  const requestsQuery = useQuery({ queryKey: ["leave-requests"], queryFn: loadRequests, retry: false });

  const [leaveCode, setLeaveCode] = useState<LeaveCode>("CL");
  const [sickSource, setSickSource] = useState<LeaveCode | null>(null);
  const [duration, setDuration] = useState<"full" | "half">("full");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [reason, setReason] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const balances = balancesQuery.data?.balances ?? [];
  const pendingDays = requestsQuery.data?.pendingDays ?? {};
  const days = countRequestedDays(startDate, endDate, duration);
  const sourceCode = leaveCode === "SL" ? sickSource : leaveCode;

  const availableFor = (code: LeaveCode) => {
    const balance = balances.find((item) => item.code === code);
    if (!balance || balance.remaining === null) return null;
    return balance.remaining - (pendingDays[code] ?? 0);
  };

  const problemFor = (code: LeaveCode): string | null => {
    if (days === 0) return null;
    if (code === "COMP") {
      const perOccasion = balances.find((item) => item.code === "COMP")?.perOccasion ?? 0;
      return days > perOccasion ? `Compassionate Leave is granted up to ${perOccasion} days per occasion.` : null;
    }
    if (!PAID_BALANCE_CODES.includes(code)) return null;
    const available = availableFor(code);
    if (available === null) return null;
    return shortfallMessage(code, available, days);
  };

  const sourceProblem = sourceCode ? problemFor(sourceCode) : null;
  const sickOptionProblems = SICK_SOURCE_CODES.map((code) => ({ code, problem: problemFor(code) }));
  const canSubmit =
    Boolean(sourceCode) &&
    days > 0 &&
    reason.trim().length > 0 &&
    !sourceProblem &&
    !(leaveCode === "SL" && !sickSource);

  const mutation = useMutation({
    mutationFn: submitRequest,
    onSuccess: () => {
      toast.success("Leave request submitted", { description: "Your manager will review it." });
      setReason("");
      setFormError(null);
      void queryClient.invalidateQueries({ queryKey: ["leave-requests"] });
      void queryClient.invalidateQueries({ queryKey: ["balances"] });
    },
    onError: (error: Error) => setFormError(error.message),
  });

  const handleDuration = (value: "full" | "half") => {
    setDuration(value);
    if (value === "half") setEndDate(startDate);
  };

  const handleStart = (value: string) => {
    setStartDate(value);
    if (duration === "half") setEndDate(value);
    else if (endDate && endDate < value) setEndDate(value);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    if (!sourceCode) return;
    mutation.mutate({
      leaveCode,
      sourceCode: leaveCode === "SL" ? sickSource : null,
      startDate,
      endDate: duration === "half" ? startDate : endDate,
      duration,
      reason: reason.trim(),
    });
  };

  const options = user ? leaveOptionsFor(user.gender) : [];

  return (
    <PageContainer>
      <PageHeader
        title="Leave requests"
        description="Request time off and follow each decision. Balances change only once your manager approves."
      />

      <FadeIn className="grid gap-10 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start">
        <Section title="New request" description="Choose the leave type and the dates you need.">
          <Card>
            <CardContent className="p-5 sm:p-6">
              <form onSubmit={handleSubmit} className="space-y-6" noValidate>
                <div className="space-y-2">
                  <Label htmlFor="leave-type">Leave type</Label>
                  <Select
                    value={leaveCode}
                    onValueChange={(value) => {
                      setLeaveCode(value as LeaveCode);
                      setSickSource(null);
                      setFormError(null);
                    }}
                  >
                    <SelectTrigger id="leave-type" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {options.map((code) => (
                        <SelectItem key={code} value={code}>
                          {LEAVE_NAMES[code]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {leaveCode === "SL" ? (
                  <div className="space-y-2">
                    <Label htmlFor="sick-source">Covered by</Label>
                    <Select
                      value={sickSource ?? ""}
                      onValueChange={(value) => {
                        setSickSource(value as LeaveCode);
                        setFormError(null);
                      }}
                    >
                      <SelectTrigger id="sick-source" className="w-full">
                        <SelectValue placeholder="Choose Casual, Planned or Unpaid Leave" />
                      </SelectTrigger>
                      <SelectContent>
                        {sickOptionProblems.map(({ code, problem }) => {
                          const available = availableFor(code);
                          const label =
                            code === "UL"
                              ? LEAVE_NAMES.UL
                              : `${LEAVE_NAMES[code]} · ${available ?? 0} days left`;
                          return (
                            <SelectItem key={code} value={code} disabled={problem !== null}>
                              {label}
                            </SelectItem>
                          );
                        })}
                      </SelectContent>
                    </Select>
                    <ul className="space-y-1 text-xs text-muted-foreground">
                      {sickOptionProblems
                        .filter(({ problem }) => problem !== null)
                        .map(({ code, problem }) => (
                          <li key={code}>
                            <span className="font-medium text-foreground">{LEAVE_NAMES[code]}:</span> {problem}
                          </li>
                        ))}
                    </ul>
                  </div>
                ) : null}

                {leaveCode !== "SL" && sourceCode && PAID_BALANCE_CODES.includes(sourceCode) && availableFor(sourceCode) !== null ? (
                  <p className="text-sm text-muted-foreground">
                    <span className="font-medium text-foreground">{availableFor(sourceCode)} days</span> available after pending requests.
                  </p>
                ) : null}

                <div className="space-y-3">
                  <Label>Duration</Label>
                  <RadioGroup
                    value={duration}
                    onValueChange={(value) => handleDuration(value as "full" | "half")}
                    className="grid grid-cols-2 gap-3"
                  >
                    {(["full", "half"] as const).map((value) => (
                      <Label
                        key={value}
                        htmlFor={`duration-${value}`}
                        className="flex cursor-pointer items-center gap-3 rounded-lg border bg-background px-4 py-3 font-normal shadow-[var(--shadow-field)] has-[:checked]:border-primary has-[:checked]:ring-1 has-[:checked]:ring-primary"
                      >
                        <RadioGroupItem id={`duration-${value}`} value={value} />
                        {value === "full" ? "Full day" : "Half day"}
                      </Label>
                    ))}
                  </RadioGroup>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="start-date">Start date</Label>
                    <Input
                      id="start-date"
                      type="date"
                      value={startDate}
                      onChange={(event) => handleStart(event.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="end-date">End date</Label>
                    <Input
                      id="end-date"
                      type="date"
                      value={duration === "half" ? startDate : endDate}
                      min={startDate || undefined}
                      disabled={duration === "half"}
                      onChange={(event) => setEndDate(event.target.value)}
                    />
                  </div>
                </div>

                <p className="text-sm text-muted-foreground">
                  {days > 0 ? (
                    <>This request covers <span className="font-medium text-foreground">{formatDays(days)}</span> of working time.</>
                  ) : startDate && endDate ? (
                    duration === "half" ? "A half day must be a single working day." : "The selected dates contain no working days."
                  ) : (
                    "Weekends are not counted."
                  )}
                </p>

                <div className="space-y-2">
                  <Label htmlFor="reason">Reason</Label>
                  <Textarea
                    id="reason"
                    rows={3}
                    maxLength={500}
                    placeholder="Briefly explain the reason for your leave"
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                  />
                </div>

                {sourceProblem || formError ? (
                  <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm">
                    <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
                    <span>{formError ?? sourceProblem}</span>
                  </div>
                ) : null}

                <Button type="submit" className="w-full sm:w-auto" disabled={!canSubmit || mutation.isPending}>
                  {mutation.isPending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                  {mutation.isPending ? "Submitting" : "Submit request"}
                </Button>
              </form>
            </CardContent>
          </Card>
        </Section>

        <Section title="Your requests" description="Newest first, with each decision and manager note.">
          {requestsQuery.isPending ? <LoadingState variant="table" count={4} /> : null}

          {requestsQuery.error ? (
            <ErrorState message={requestsQuery.error.message} onRetry={() => void requestsQuery.refetch()} />
          ) : null}

          {requestsQuery.data && requestsQuery.data.requests.length === 0 ? (
            <EmptyState
              icon={CalendarDays}
              title="No leave requests yet"
              description="Submit a request on the left and it will appear here with its status."
            />
          ) : null}

          {requestsQuery.data && requestsQuery.data.requests.length > 0 ? (
            <div className="overflow-hidden rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Leave</TableHead>
                    <TableHead>Dates</TableHead>
                    <TableHead className="text-right">Days</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {requestsQuery.data.requests.map((request) => (
                    <TableRow key={request.id}>
                      <TableCell className="align-top">
                        <p className="font-medium">{LEAVE_NAMES[request.leaveCode]}</p>
                        {request.sourceCode ? (
                          <p className="text-xs text-muted-foreground">Covered by {LEAVE_NAMES[request.sourceCode]}</p>
                        ) : null}
                        <p className="mt-1 text-xs text-muted-foreground">{request.reason}</p>
                      </TableCell>
                      <TableCell className="align-top text-sm">
                        {request.startDate === request.endDate ? formatDate(request.startDate) : `${formatDate(request.startDate)} – ${formatDate(request.endDate)}`}
                        {request.duration === "half" ? <p className="text-xs text-muted-foreground">Half day</p> : null}
                      </TableCell>
                      <TableCell className="text-right align-top tabular-nums">{request.days}</TableCell>
                      <TableCell className="align-top">
                        <Badge variant={STATUS_VARIANT[request.status]}>{STATUS_LABEL[request.status]}</Badge>
                        {request.status !== "pending" && request.decidedByName ? (
                          <p className="mt-1 text-xs text-muted-foreground">by {request.decidedByName}</p>
                        ) : null}
                        {request.status === "declined" && request.managerNote ? (
                          <p className="mt-1 text-xs text-muted-foreground">“{request.managerNote}”</p>
                        ) : null}
                      </TableCell>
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

export default Requests;
