import { createHash, randomBytes } from 'node:crypto';
import type { Gender, Role } from '../src/lib/types';
import { connect, DatabaseNotConnectedError, verifyPassword } from './_db';

const COOKIE_NAME = 'leavesync_session';
const SESSION_DAYS = 7;

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
  gender: Gender;
  department: string;
  managerId: string | null;
};

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

function failure(error: unknown, message: string) {
  if (error instanceof DatabaseNotConnectedError) return json({ error: error.message, code: 'not_connected' }, 503);
  console.error(error);
  return json({ error: message }, 500);
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function tokenFrom(request: Request): string | null {
  const cookies = request.headers.get('cookie') ?? '';
  for (const part of cookies.split(';')) {
    const [name, ...value] = part.trim().split('=');
    if (name === COOKIE_NAME) return value.join('=');
  }
  return null;
}

function sessionCookie(value: string, maxAgeSeconds: number, request: Request): string {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${COOKIE_NAME}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
}

function toUser(row: Record<string, unknown>): SessionUser {
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    role: row.role as Role,
    gender: row.gender as Gender,
    department: String(row.department),
    managerId: row.manager_id ? String(row.manager_id) : null,
  };
}

/** The person whose session cookie this request carries, or null. Other API routes call this to check who is asking. */
export async function currentUser(request: Request): Promise<SessionUser | null> {
  const token = tokenFrom(request);
  if (!token) return null;
  const sql = await connect();
  const [row] = await sql`SELECT e.id, e.name, e.email, e.role, e.gender, e.department, e.manager_id
    FROM sessions s JOIN employees e ON e.id = s.employee_id
    WHERE s.token_hash = ${hashToken(token)} AND s.expires_at > now()`;
  return row ? toUser(row) : null;
}

export async function GET(request: Request) {
  try {
    const user = await currentUser(request);
    if (!user) return json({ error: 'Sign in to continue' }, 401);
    return json({ user });
  } catch (error) {
    return failure(error, 'Could not check your sign-in');
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as { email?: unknown; password?: unknown };
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!email || !password) return json({ error: 'Enter your email and password' }, 400);

    const sql = await connect();
    const [employee] = await sql`SELECT id, name, email, role, gender, department, manager_id, password_hash
      FROM employees WHERE email = ${email}`;
    if (!employee || !verifyPassword(password, employee.password_hash)) {
      return json({ error: 'Email or password is incorrect' }, 401);
    }

    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000).toISOString();
    await sql`DELETE FROM sessions WHERE expires_at <= now()`;
    await sql`INSERT INTO sessions (token_hash, employee_id, expires_at)
      VALUES (${hashToken(token)}, ${employee.id}, ${expiresAt}::timestamptz)`;

    return json({ user: toUser(employee) }, 200, {
      'Set-Cookie': sessionCookie(token, SESSION_DAYS * 86_400, request),
    });
  } catch (error) {
    return failure(error, 'Could not sign in. Try again.');
  }
}

export async function DELETE(request: Request) {
  try {
    const token = tokenFrom(request);
    if (token) {
      const sql = await connect();
      await sql`DELETE FROM sessions WHERE token_hash = ${hashToken(token)}`;
    }
    return new Response(null, { status: 204, headers: { 'Set-Cookie': sessionCookie('', 0, request) } });
  } catch (error) {
    return failure(error, 'Could not sign out');
  }
}
