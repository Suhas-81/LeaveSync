import { useState, type FormEvent } from "react";
import { AlertCircle, ArrowRight, CalendarCheck, Loader2 } from "lucide-react";
import { Navigate, useLocation } from "react-router-dom";

import { FadeIn } from "@/components/motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signIn, useUser } from "@/lib/auth";
import { cn } from "@/lib/utils";

const CALENDAR_CELLS = Array.from({ length: 35 }, (_, index) => index);
const LEAVE_CELLS = new Set([3, 4, 5, 10, 11, 17, 18, 19, 24, 31]);

const SignIn = () => {
  const user = useUser();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const from = (location.state as { from?: string } | null)?.from ?? "/";
  if (user) return <Navigate to={from} replace />;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      await signIn(email.trim(), password);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not sign in. Try again.");
      setPending(false);
    }
  };

  return (
    <div className="grid min-h-svh bg-background lg:grid-cols-[1.1fr_1fr]">
      <aside className="hidden flex-col justify-between border-r p-12 lg:flex">
        <div className="flex items-center gap-2 font-semibold text-primary">
          <CalendarCheck className="size-6" />
          <span className="text-lg">LeaveSync</span>
        </div>
        <div className="max-w-md">
          <h2 className="text-4xl font-semibold leading-tight tracking-tight text-foreground">
            Plan time away with your whole team in one calendar.
          </h2>
          <p className="mt-4 text-base text-muted-foreground">
            Request leave, see your balances at a glance, and keep every approval on record.
          </p>
        </div>
        <div className="grid w-full max-w-xs grid-cols-7 gap-2" aria-hidden="true">
          {CALENDAR_CELLS.map((cell) => (
            <div
              key={cell}
              className={cn(
                "aspect-square rounded-[4px]",
                LEAVE_CELLS.has(cell) ? "bg-primary" : "bg-muted",
              )}
            />
          ))}
        </div>
      </aside>

      <main className="flex items-center justify-center px-6 py-12">
        <FadeIn className="w-full max-w-sm">
          <div className="mb-10 flex items-center gap-2 font-semibold text-primary lg:hidden">
            <CalendarCheck className="size-6" />
            <span className="text-lg">LeaveSync</span>
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-foreground">Sign in</h1>
          <p className="mt-2 text-sm text-muted-foreground">Use your work email and password.</p>

          <form onSubmit={handleSubmit} className="mt-8 space-y-5">
            <div className="space-y-2">
              <Label htmlFor="email">Work email</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="shadow-[var(--shadow-field)]"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="shadow-[var(--shadow-field)]"
              />
            </div>

            {error ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>{error}</span>
              </div>
            ) : null}

            <Button
              type="submit"
              className="w-full shadow-[var(--shadow-action)]"
              disabled={pending}
            >
              {pending ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Signing in
                </>
              ) : (
                <>
                  Sign in
                  <ArrowRight className="size-4" />
                </>
              )}
            </Button>
          </form>
        </FadeIn>
      </main>
    </div>
  );
};

export default SignIn;
