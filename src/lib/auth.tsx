/**
 * Sign-in for the planner. The server keeps the session in an HttpOnly cookie
 * and checks it on every API call; this file keeps the signed-in person's
 * details so screens can show them at once.
 *
 *   // src/App.tsx: the sign-in page is open to everyone, the rest needs a user
 *   <Route path="/login" element={<SignIn />} />
 *   <Route path="/" element={<RequireSignIn><Index /></RequireSignIn>} />
 *
 *   // the sign-in form
 *   await signIn(email, password);   // throws with the message to show
 *
 *   // anywhere: who is signed in (null when nobody is), and signing out
 *   const user = useUser();
 *   await signOut();
 */
import { useEffect, useState, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";

import { createStore } from "@/lib/store";
import type { Gender, Role } from "@/lib/types";

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  gender: Gender;
  department: string;
  managerId: string | null;
}

const session = createStore<User | null>("session", () => null);

/** Who is signed in, or null. Redraws when that changes. */
export function useUser(): User | null {
  return session.use();
}

export async function signIn(email: string, password: string): Promise<void> {
  let response: Response;
  try {
    response = await fetch("/api/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
  } catch {
    throw new Error("Could not reach the server. Check your connection and try again.");
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? "Could not sign in. Try again.");
  session.set(body.user as User);
}

export async function signOut(): Promise<void> {
  await fetch("/api/auth", { method: "DELETE" }).catch(() => undefined);
  session.set(null);
}

/**
 * Shows its content only to someone whose session the server accepts; sends
 * anyone else to /login. A saved sign-in the server no longer accepts (the
 * session expired) is cleared here.
 */
export function RequireSignIn({ children }: { children: ReactNode }) {
  const user = useUser();
  const location = useLocation();
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/auth")
      .then(async (response) => {
        if (!active) return;
        if (response.ok) {
          const body = await response.json();
          session.set(body.user as User);
        } else {
          session.set(null);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setChecked(true);
      });
    return () => {
      active = false;
    };
  }, []);

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  if (!checked) return null;
  return <>{children}</>;
}
