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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useUser } from "@/lib/auth";
import { AlertCircle, Check, Inbox, Loader2, Plus, X } from "@/lib/icons";
import { LEAVE_NAMES } from "@/lib/leaveRules";
import type { LeaveCode } from "@/lib/types";

type PendingRequest = {
  id: string;
  employeeName: string;
  department: string;
  leaveCode: LeaveCode;
  sourceCode: LeaveCode | null;
  startDate: string;
  endDate: string;
  duration: "full" | "half";
  days: number;
  reason: string;
  createdAt: string;
};

type TeamMember = {
  id: string;
  name: string;
  department: string;
  casual: number;
  planned: number;
  compOff: number;
};

type ApprovalsResponse = { pending: PendingRequest[]; team: TeamMember[] };

type Allocation = {
  id: string;
  employeeName: string;
  days: number;
  workDate: string;
  expiresOn: string;
  reason: string;
  createdAt: string;
};

async function readJson<T>(response: Response): Promise<T & { error?: string }> {
  return (await response.json().catch(() => ({}))) as T & { error?: string };
}

async function loadApprovals(): Promise<ApprovalsResponse> {
  const response = await fetch("/api/approvals");
  const body = await readJson<ApprovalsResponse>(response);
  if (!response.ok) throw new Error(body.error ?? "Could not load leave requests.");
  return body;
}

async function loadAllocations(): Promise<{ allocations: Allocation[] }> {
  const response = await fetch("/api/compoff");
  const body = await readJson<{ allocations: Allocation[] }>(response);
  if (!response.ok) throw new Error(body.error ?? "Could not load Compensatory Off allocations.");
  return body;
}

type DecisionInput = { id: string; decision: "approve" | "decline"; note?: string };

async function decideRequest(input: DecisionInput): Promise<void> {
  const response = await fetch("/api/approvals", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const body = await readJson<{ status?: string }>(response);
  if (!response.ok) throw new Error(body.error ?? "Could not save your decision.");
}

type CompOffInput = { employeeId: string; days: number; workDate: string; reason: string };

async function allocateCompOff(input: CompOffInput): Promise<void> {
  const response = await fetch("/api/compoff", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const body = await readJson<{ id?: string }>(response);
  if (!response.ok) throw new Error(body.error ?? "Could not allocate Compensatory Off.");
}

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

const Approvals = () => {
  const user = useUser();
  const queryClient = useQueryClient();
  const isManager = user?.role === "manager";
  const approvalsQuery = useQuery({
    queryKey: ["approvals"],
    queryFn: loadApprovals,
    retry: false,
    enabled: isManager,
  });
  const allocationsQuery = useQuery({
    queryKey: ["compoff-allocations"],
    queryFn: loadAllocations,
    retry: false,
    enabled: isManager,
  });

  const [declining, setDeclining] = useState<PendingRequest | null>(null);
  const [declineNote, setDeclineNote] = useState("");
  const [decisionError, setDecisionError] = useState<string | null>(null);

  const [employeeId, setEmployeeId] = useState("");
  const [days, setDays] = useState("1");
  const [workDate, setWorkDate] = useState("");
  const [reason, setReason] = useState("");
  const [allocateError, setAllocateError] = useState<string | null>(null);

  const decisionMutation = useMutation({
    mutationFn: decideRequest,
    onSuccess: (_data, variables) => {
      toast.success(variables.decision === "approve" ? "Leave approved" : "Leave declined", {
        description: "The employee's balances and history are updated.",
      });
      setDeclining(null);
      setDeclineNote("");
      setDecisionError(null);
      void queryClient.invalidateQueries({ queryKey: ["approvals"] });
    },
    onError: (error: Error) => {
      toast.error(error.message);
      setDecisionError(error.message);
    },
  });

  const allocateMutation = useMutation({
    mutationFn: allocateCompOff,
    onSuccess: () => {
      toast.success("Compensatory Off allocated");
      setEmployeeId("");
      setDays("1");
      setWorkDate("");
      setReason("");
      setAllocateError(null);
      void queryClient.invalidateQueries({ queryKey: ["compoff-allocations"] });
      void queryClient.invalidateQueries({ queryKey: ["approvals"] });
    },
    onError: (error: Error) => setAllocateError(error.message),
  });

  const closeDecline = () => {
    setDeclining(null);
    setDeclineNote("");
    setDecisionError(null);
  };

  const submitDecline = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!declining || !declineNote.trim()) return;
    decisionMutation.mutate({ id: declining.id, decision: "decline", note: declineNote.trim() });
  };

  const submitAllocation = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAllocateError(null);
    allocateMutation.mutate({ employeeId, days: Number(days), workDate, reason: reason.trim() });
  };

  const pending = approvalsQuery.data?.pending ?? [];
  const team = approvalsQuery.data?.team ?? [];
  const allocations = allocationsQuery.data?.allocations ?? [];
  const today = new Date().toISOString().slice(0, 10);

  return (
    <PageContainer>
      <PageHeader
        title="Approvals"
        description="Review leave from your team, see their balances and allocate Compensatory Off for extra work."
      />

      {!isManager ? (
        <EmptyState
          icon={Inbox}
          title="Managers only"
          description="Only managers review leave requests and allocate Compensatory Off."
        />
      ) : (
        <FadeIn className="space-y-10">
          <Section
            title="Pending requests"
            description="Approve or decline leave from your reports. Balances change only when you approve."
          >
            {approvalsQuery.isPending ? <LoadingState variant="table" count={3} /> : null}

            {approvalsQuery.error ? (
              <ErrorState message={approvalsQuery.error.message} onRetry={() => void approvalsQuery.refetch()} />
            ) : null}

            {approvalsQuery.data && pending.length === 0 ? (
              <EmptyState
                icon={Inbox}
                title="No requests waiting"
                description="When someone in your team asks for leave, it appears here for your decision."
              />
            ) : null}

            {pending.length > 0 ? (
              <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Employee</TableHead>
                      <TableHead>Leave</TableHead>
                      <TableHead>Dates</TableHead>
                      <TableHead className="text-right">Days</TableHead>
                      <TableHead className="text-right">Decision</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pending.map((request) => {
                      const busy = decisionMutation.isPending && decisionMutation.variables?.id === request.id;
                      return (
                        <TableRow key={request.id}>
                          <TableCell className="align-top">
                            <p className="font-medium">{request.employeeName}</p>
                            <p className="text-xs text-muted-foreground">{request.department}</p>
                            <p className="mt-1 text-xs text-muted-foreground">“{request.reason}”</p>
                          </TableCell>
                          <TableCell className="align-top">
                            <p>{LEAVE_NAMES[request.leaveCode]}</p>
                            {request.sourceCode ? (
                              <p className="text-xs text-muted-foreground">Covered by {LEAVE_NAMES[request.sourceCode]}</p>
                            ) : null}
                          </TableCell>
                          <TableCell className="align-top text-sm">
                            {request.startDate === request.endDate
                              ? formatDate(request.startDate)
                              : `${formatDate(request.startDate)} – ${formatDate(request.endDate)}`}
                            {request.duration === "half" ? (
                              <p className="text-xs text-muted-foreground">Half day</p>
                            ) : null}
                          </TableCell>
                          <TableCell className="text-right align-top tabular-nums">{formatDays(request.days)}</TableCell>
                          <TableCell className="align-top">
                            <div className="flex justify-end gap-2">
                              <Button
                                size="sm"
                                disabled={decisionMutation.isPending}
                                onClick={() => decisionMutation.mutate({ id: request.id, decision: "approve" })}
                              >
                                {busy ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
                                Approve
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={decisionMutation.isPending}
                                onClick={() => {
                                  setDecisionError(null);
                                  setDeclineNote("");
                                  setDeclining(request);
                                }}
                              >
                                <X className="size-4" />
                                Decline
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            ) : null}
          </Section>

          <div className="grid gap-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start">
            <Section title="Team balances" description="Days remaining for each report this year.">
              {approvalsQuery.isPending ? <LoadingState variant="table" count={3} /> : null}

              {approvalsQuery.data && team.length === 0 ? (
                <EmptyState
                  icon={Inbox}
                  title="No reports yet"
                  description="Employees assigned to you appear here with their balances."
                />
              ) : null}

              {team.length > 0 ? (
                <div className="overflow-x-auto rounded-lg border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Employee</TableHead>
                        <TableHead className="text-right">Casual</TableHead>
                        <TableHead className="text-right">Planned</TableHead>
                        <TableHead className="text-right">Comp Off</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {team.map((member) => (
                        <TableRow key={member.id}>
                          <TableCell>
                            <p className="font-medium">{member.name}</p>
                            <p className="text-xs text-muted-foreground">{member.department}</p>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{member.casual}</TableCell>
                          <TableCell className="text-right tabular-nums">{member.planned}</TableCell>
                          <TableCell className="text-right tabular-nums">{member.compOff}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : null}
            </Section>

            <Section
              title="Allocate Compensatory Off"
              description="Record the extra days a report worked. Each work date can be credited once."
            >
              <Card>
                <CardContent className="p-5 sm:p-6">
                  <form onSubmit={submitAllocation} className="space-y-5" noValidate>
                    <div className="space-y-2">
                      <Label htmlFor="comp-employee">Employee</Label>
                      <Select value={employeeId} onValueChange={setEmployeeId}>
                        <SelectTrigger id="comp-employee" className="w-full">
                          <SelectValue placeholder="Choose a report" />
                        </SelectTrigger>
                        <SelectContent>
                          {team.map((member) => (
                            <SelectItem key={member.id} value={member.id}>
                              {member.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor="comp-days">Days</Label>
                        <Input
                          id="comp-days"
                          type="number"
                          min={0.5}
                          step={0.5}
                          value={days}
                          onChange={(event) => setDays(event.target.value)}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="comp-work-date">Work date</Label>
                        <Input
                          id="comp-work-date"
                          type="date"
                          max={today}
                          value={workDate}
                          onChange={(event) => setWorkDate(event.target.value)}
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="comp-reason">Reason for the extra work</Label>
                      <Textarea
                        id="comp-reason"
                        rows={3}
                        maxLength={500}
                        placeholder="For example, weekend release support"
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                      />
                    </div>

                    {allocateError ? (
                      <div
                        role="alert"
                        className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm"
                      >
                        <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
                        <span>{allocateError}</span>
                      </div>
                    ) : null}

                    <Button
                      type="submit"
                      className="w-full sm:w-auto"
                      disabled={!employeeId || !workDate || !reason.trim() || allocateMutation.isPending}
                    >
                      {allocateMutation.isPending ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
                      {allocateMutation.isPending ? "Allocating" : "Allocate Comp Off"}
                    </Button>
                  </form>
                </CardContent>
              </Card>
            </Section>
          </div>

          <Section title="Recent allocations" description="Compensatory Off you have allocated, newest first.">
            {allocationsQuery.isPending ? <LoadingState variant="table" count={3} /> : null}

            {allocationsQuery.error ? (
              <ErrorState message={allocationsQuery.error.message} onRetry={() => void allocationsQuery.refetch()} />
            ) : null}

            {allocationsQuery.data && allocations.length === 0 ? (
              <EmptyState
                icon={Inbox}
                title="No Comp Off allocated yet"
                description="Allocations you record for extra work appear here."
              />
            ) : null}

            {allocations.length > 0 ? (
              <div className="overflow-x-auto rounded-lg border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Employee</TableHead>
                      <TableHead className="text-right">Days</TableHead>
                      <TableHead>Work date</TableHead>
                      <TableHead>Expires</TableHead>
                      <TableHead>Reason</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {allocations.map((allocation) => (
                      <TableRow key={allocation.id}>
                        <TableCell className="font-medium">{allocation.employeeName}</TableCell>
                        <TableCell className="text-right tabular-nums">{allocation.days}</TableCell>
                        <TableCell className="text-sm">{formatDate(allocation.workDate)}</TableCell>
                        <TableCell className="text-sm">
                          <Badge variant="secondary">{formatDate(allocation.expiresOn)}</Badge>
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">{allocation.reason}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : null}
          </Section>
        </FadeIn>
      )}

      <Dialog open={declining !== null} onOpenChange={(open) => !open && closeDecline()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Decline leave request</DialogTitle>
            <DialogDescription>
              {declining ? `${declining.employeeName} · ${LEAVE_NAMES[declining.leaveCode]}` : ""}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submitDecline} className="space-y-4" noValidate>
            <div className="space-y-2">
              <Label htmlFor="decline-note">Note for the employee</Label>
              <Textarea
                id="decline-note"
                rows={3}
                maxLength={500}
                placeholder="Explain why this request is declined"
                value={declineNote}
                onChange={(event) => setDeclineNote(event.target.value)}
              />
            </div>
            {decisionError ? (
              <p role="alert" className="text-sm text-destructive">
                {decisionError}
              </p>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={closeDecline}>
                Cancel
              </Button>
              <Button type="submit" variant="destructive" disabled={!declineNote.trim() || decisionMutation.isPending}>
                {decisionMutation.isPending ? <Loader2 className="size-4 animate-spin" /> : <X className="size-4" />}
                Decline request
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
};

export default Approvals;
