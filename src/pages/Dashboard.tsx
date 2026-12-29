import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Baby, Briefcase, CalendarDays, CircleOff, HeartHandshake, Plane, Thermometer, Umbrella, type LucideIcon } from "lucide-react";
import { Cell, Pie, PieChart } from "recharts";

import { FadeIn, Stagger, StaggerItem } from "@/components/motion";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";
import { Section } from "@/components/layout/Section";
import { EmptyState } from "@/components/states/EmptyState";
import { ErrorState } from "@/components/states/ErrorState";
import { LoadingState } from "@/components/states/LoadingState";
import { Card, CardContent } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useUser } from "@/lib/auth";
import type { BalancesResponse, LeaveBalance, LeaveCode } from "@/lib/types";

class BalancesError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

async function loadBalances(): Promise<BalancesResponse> {
  const response = await fetch("/api/balances");
  const body = (await response.json().catch(() => ({}))) as BalancesResponse & { error?: string; code?: string };
  if (!response.ok) throw new BalancesError(body.error ?? "Could not load your leave balances.", body.code);
  return body;
}

const ICONS: Record<LeaveCode, LucideIcon> = {
  CL: Umbrella,
  PL: Plane,
  SL: Thermometer,
  UL: CircleOff,
  CO: Briefcase,
  PAT: Baby,
  MAT: Baby,
  COMP: HeartHandshake,
};

const Dashboard = () => {
  const user = useUser();
  const { data, error, isPending, refetch } = useQuery({
    queryKey: ["balances"],
    queryFn: loadBalances,
    retry: false,
  });

  const notConnected = error instanceof BalancesError && error.code === "not_connected";
  const policy = useQuery({ queryKey: ["settings"], queryFn: loadPolicy, retry: false });
  return (
    <PageContainer>
      <PageHeader title={user ? `Hello, ${user.name.split(" ")[0]}` : "Your leave"} description={data ? `Balances for ${data.year}` : undefined} />

      {isPending ? <LoadingState variant="cards" count={3} /> : null}

      {notConnected ? (
        <div role="alert" className="flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-4">
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-destructive" />
          <div className="space-y-1">
            <p className="font-medium">The database is not connected</p>
            <p className="text-sm text-muted-foreground">Add the DATABASE_URL value in the application settings, then refresh this page.</p>
          </div>
        </div>
      ) : null}

      {error && !notConnected ? <ErrorState message={error.message} onRetry={() => void refetch()} /> : null}

      {data && data.balances.length === 0 ? (
        <EmptyState icon={CalendarDays} title="No leave balances yet" description="Balances appear here once your leave entitlements are set up." />
      ) : null}

      {data && data.balances.length > 0 ? (
        <FadeIn>
          <Section title="Leave balances">
            <Stagger className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {data.balances.map((balance) => (
                <StaggerItem key={balance.code}>
                  <BalanceCard balance={balance} />
                </StaggerItem>
              ))}
            </Stagger>
          </Section>
        </FadeIn>
      ) : null}
      {user && policy.data ? (
        <FadeIn>
          <Section title="Company leave policy">
            <LeavePolicy policy={policy.data.policy} gender={user.gender} />
          </Section>
        </FadeIn>
      ) : null}
    </PageContainer>
  );
};

type Policy = {
  casualMonthly: number;
  plannedMonthly: number;
  compassionateDays: number;
  paternityDays: number;
  maternityDays: number;
  compOffExpiryDays: number;
};

async function loadPolicy(): Promise<{ policy: Policy }> {
  const response = await fetch("/api/settings");
  const body = (await response.json().catch(() => ({}))) as { policy?: Policy; error?: string };
  if (!response.ok || !body.policy) throw new Error(body.error ?? "Could not load the leave policy.");
  return { policy: body.policy };
}

function LeavePolicy({ policy, gender }: { policy: Policy; gender: string }) {
  const [open, setOpen] = useState(false);
  const rows = [
    { label: "Casual Leave", value: `${policy.casualMonthly} day a month` },
    { label: "Planned Leave", value: `${policy.plannedMonthly} days a month` },
    { label: "Compassionate Leave", value: `${policy.compassionateDays} days per occasion` },
    { label: "Compensatory Off", value: `Expires after ${policy.compOffExpiryDays} days` },
  ];
  const details = [
    "Sick Leave is covered by Casual, Planned or Unpaid Leave.",
    "Unpaid Leave never reduces a paid balance.",
    "Compensatory Off is allocated by your manager for extra work.",
    gender === "male"
      ? `Paternity Leave: ${policy.paternityDays} days.`
      : `Maternity Leave: ${policy.maternityDays} days.`,
  ];

  return (
    <Card>
      <CardContent className="p-4">
        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
          {rows.map((row) => (
            <div key={row.label} className="flex items-baseline justify-between gap-3 border-b pb-2">
              <dt className="text-sm text-muted-foreground">{row.label}</dt>
              <dd className="text-sm font-medium tabular-nums">{row.value}</dd>
            </div>
          ))}
        </dl>
        <Collapsible open={open} onOpenChange={setOpen} className="mt-3">
          <CollapsibleTrigger className="text-sm font-medium text-primary hover:underline">
            {open ? "Hide details" : "Show details"}
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              {details.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      </CardContent>
    </Card>
  );
}

const AVAILABLE_COLOR = "#31439b";
const USED_COLOR = "#e7e7ef";

function BalanceCard({ balance }: { balance: LeaveBalance }) {
  const Icon = ICONS[balance.code];
  const perOccasion = balance.perOccasion !== null;

  if (perOccasion) {
    return (
      <Card className="h-full">
        <CardContent className="flex h-full items-center gap-4 p-4">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#eceff8] text-[#31439b]">
            <Icon className="size-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{balance.name}</p>
            <p className="text-xl font-semibold">{balance.perOccasion} days</p>
            <p className="text-xs text-muted-foreground">per occasion</p>
          </div>
        </CardContent>
      </Card>
    );
  }

  const available = Math.max(0, balance.remaining ?? 0);
  const used = Math.max(0, balance.usedThisYear);
  const data = available + used > 0 ? [{ name: "Available", value: available }, { name: "Used", value: used }] : [{ name: "None", value: 1 }];

  return (
    <Card className="h-full">
      <CardContent className="flex h-full items-center gap-4 p-4">
        <div className="relative size-24 shrink-0">
          <PieChart width={96} height={96}>
            <Pie data={data} dataKey="value" innerRadius={32} outerRadius={44} startAngle={90} endAngle={-270} stroke="none" isAnimationActive>
              {data.map((slice) => (
                <Cell key={slice.name} fill={slice.name === "Available" ? AVAILABLE_COLOR : USED_COLOR} />
              ))}
            </Pie>
          </PieChart>
          <div className="absolute inset-0 flex items-center justify-center">
            <Icon className="size-5 text-[#31439b]" />
          </div>
        </div>
        <div className="min-w-0 space-y-1">
          <p className="truncate text-sm font-medium">{balance.name}</p>
          <p className="text-xl font-semibold tabular-nums">
            {available}
            <span className="ml-1 text-xs font-normal text-muted-foreground">left</span>
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">{used} used</p>
        </div>
      </CardContent>
    </Card>
  );
}

export default Dashboard;
