import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Database } from "lucide-react";
import { toast } from "sonner";

import { FadeIn } from "@/components/motion";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader } from "@/components/layout/PageHeader";
import { Section } from "@/components/layout/Section";
import { ErrorState } from "@/components/states/ErrorState";
import { LoadingState } from "@/components/states/LoadingState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AlertTriangle, Loader2, Save } from "@/lib/icons";

type Policy = {
  casualMonthly: number;
  plannedMonthly: number;
  compassionateDays: number;
  paternityDays: number;
  maternityDays: number;
  compOffExpiryDays: number;
};

type SettingsResponse = { connected: boolean; canEdit: boolean; policy: Policy };

class SettingsError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

async function readJson(response: Response) {
  return (await response.json().catch(() => ({}))) as { error?: string; code?: string };
}

async function loadSettings(): Promise<SettingsResponse> {
  const response = await fetch("/api/settings");
  const body = await readJson(response);
  if (!response.ok) {
    throw new SettingsError(body.error ?? "Could not load the settings.", body.code);
  }
  return body as unknown as SettingsResponse;
}

async function saveCompassionateDays(compassionateDays: number): Promise<SettingsResponse> {
  const response = await fetch("/api/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ compassionateDays }),
  });
  const body = await readJson(response);
  if (!response.ok) throw new SettingsError(body.error ?? "Could not save the settings.", body.code);
  return body as unknown as SettingsResponse;
}

const Settings = () => {
  const queryClient = useQueryClient();
  const { data, error, isPending, refetch } = useQuery({
    queryKey: ["settings"],
    queryFn: loadSettings,
    retry: false,
  });

  const notConnected = error instanceof SettingsError && error.code === "not_connected";

  return (
    <PageContainer>
      <PageHeader
        title="Settings"
        description="Database connection and the leave policy the planner uses."
      />

      {isPending ? <LoadingState variant="list" count={3} /> : null}

      {error && !notConnected ? (
        <ErrorState message={error.message} onRetry={() => void refetch()} />
      ) : null}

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

      {data ? (
        <FadeIn className="space-y-10">
          <Section title="Database">
            <div className="flex items-center gap-3 rounded-lg border px-4 py-4">
              <Database className="size-5 text-primary" />
              <div className="flex-1">
                <p className="font-medium">Neon Postgres</p>
                <p className="text-sm text-muted-foreground">
                  Leave records, balances and sign-in details are stored here.
                </p>
              </div>
              <Badge variant="secondary">Connected</Badge>
            </div>
          </Section>

          <Section
            title="Compassionate Leave"
            description="Days granted per eligible occasion. Requests still need manager approval."
          >
            <CompassionateForm
              key={data.policy.compassionateDays}
              initialDays={data.policy.compassionateDays}
              canEdit={data.canEdit}
              onSaved={(next) => queryClient.setQueryData(["settings"], next)}
            />
          </Section>

          <Section
            title="Company leave policy"
            description="Fixed values set by company policy and statute."
          >
            <dl className="divide-y rounded-lg border">
              <PolicyRow label="Casual Leave credited each month" value={`${data.policy.casualMonthly} day`} />
              <PolicyRow label="Planned Leave credited each month" value={`${data.policy.plannedMonthly} days`} />
              <PolicyRow label="Paternity Leave entitlement" value={`${data.policy.paternityDays} days`} />
              <PolicyRow label="Maternity Leave entitlement" value={`${data.policy.maternityDays} days`} />
              <PolicyRow label="Compensatory Off expires after" value={`${data.policy.compOffExpiryDays} days`} />
            </dl>
          </Section>
        </FadeIn>
      ) : null}
    </PageContainer>
  );
};

function PolicyRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium">{value}</dd>
    </div>
  );
}

function CompassionateForm({
  initialDays,
  canEdit,
  onSaved,
}: {
  initialDays: number;
  canEdit: boolean;
  onSaved: (next: SettingsResponse) => void;
}) {
  const [value, setValue] = useState(String(initialDays));
  const [message, setMessage] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: saveCompassionateDays,
    onSuccess: (next) => {
      onSaved(next);
      setMessage(null);
      toast.success("Compassionate Leave entitlement saved");
    },
    onError: (caught) => setMessage(caught.message),
  });

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const days = Number(value);
    const valid = value.trim() !== "" && Number.isFinite(days) && days >= 0.5 && days <= 365 && Number.isInteger(days * 2);
    if (!valid) {
      setMessage("Enter a number of days between 0.5 and 365, in half-day steps.");
      return;
    }
    setMessage(null);
    save.mutate(days);
  };

  if (!canEdit) {
    return (
      <p className="rounded-lg border px-4 py-3 text-sm">
        <span className="font-medium">{initialDays} days</span> per occasion. Only managers can change this value.
      </p>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4 rounded-lg border p-4 sm:flex-row sm:items-end">
      <div className="space-y-2 sm:w-48">
        <Label htmlFor="compassionate-days">Days per occasion</Label>
        <Input
          id="compassionate-days"
          inputMode="decimal"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          className="shadow-[var(--shadow-field)]"
        />
      </div>
      <Button type="submit" disabled={save.isPending} className="shadow-[var(--shadow-action)]">
        {save.isPending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
        Save entitlement
      </Button>
      {message ? (
        <p role="alert" className="text-sm text-destructive sm:basis-full">
          {message}
        </p>
      ) : null}
    </form>
  );
}

export default Settings;
