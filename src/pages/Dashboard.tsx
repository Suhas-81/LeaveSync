import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CalendarDays, Clock } from "lucide-react";

import { FadeIn, Stagger, StaggerItem } from "@/components/motion";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";
import { Section } from "@/components/layout/Section";
import { EmptyState } from "@/components/states/EmptyState";
import { ErrorState } from "@/components/states/ErrorState";
import { LoadingState } from "@/components/states/LoadingState";
import { Card, CardContent } from "@/components/ui/card";
import { useUser } from "@/lib/auth";
import type { BalancesResponse, LeaveBalance } from "@/lib/types";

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

const Dashboard = () => {
  const user = useUser();
  const { data, error, isPending, refetch } = useQuery({
    queryKey: ["balances"],
    queryFn: loadBalances,
    retry: false,
  });

  const notConnected = error instanceof BalancesError && error.code === "not_connected";
  return (
    <PageContainer>
      <PageHeader
        title={user ? `Hello, ${user.name.split(" ")[0]}` : "Your leave"}
        description={data ? `Your leave balances for ${data.year}. Monthly credits are added automatically.` : "Your leave balances."}
      />

      {isPending ? <LoadingState variant="cards" count={3} /> : null}

      {notConnected ? (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-4"
        >
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-destructive" />
          <div className="space-y-1">
            <p className="font-medium">The database is not connected</p>
            <p className="text-sm text-muted-foreground">
              Add the DATABASE_URL value in the application settings, then refresh this page.
            </p>
          </div>
        </div>
      ) : null}

      {error && !notConnected ? (
        <ErrorState message={error.message} onRetry={() => void refetch()} />
      ) : null}

      {data && data.balances.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title="No leave balances yet"
          description="Balances appear here once your leave entitlements are set up."
        />
      ) : null}

      {data && data.balances.length > 0 ? (
        <FadeIn className="space-y-10">
          <Section title="Leave balances" description="Days you can use for approved leave.">
            <Stagger className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {data.balances.map((balance) => (
                <StaggerItem key={balance.code}>
                  <BalanceCard balance={balance} />
                </StaggerItem>
              ))}
            </Stagger>
          </Section>
        </FadeIn>
      ) : null}
    </PageContainer>
  );
};

function BalanceCard({ balance }: { balance: LeaveBalance }) {
  const perOccasion = balance.perOccasion !== null;
  return (
    <Card className="h-full">
      <CardContent className="flex h-full flex-col gap-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <p className="font-medium">{balance.name}</p>
            <p className="text-xs text-muted-foreground">{balance.description}</p>
          </div>
        </div>

        {perOccasion ? (
          <div className="mt-auto space-y-1">
            <p className="text-3xl font-semibold tracking-tight">{balance.perOccasion} days</p>
            <p className="text-xs text-muted-foreground">Per eligible occasion, no annual limit</p>
          </div>
        ) : (
          <div className="mt-auto flex items-end justify-between gap-4">
            <div>
              <p className="text-3xl font-semibold tracking-tight">{balance.remaining ?? 0}</p>
              <p className="text-xs text-muted-foreground">days remaining</p>
            </div>
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Clock className="size-3.5" />
              {balance.usedThisYear} used this year
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default Dashboard;
