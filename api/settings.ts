import { connect, DatabaseNotConnectedError, getPolicy, type Policy, type Sql } from './_db';
import { currentUser } from './auth';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function failure(error: unknown, message: string) {
  if (error instanceof DatabaseNotConnectedError) return json({ error: error.message, code: 'not_connected' }, 503);
  console.error(error);
  return json({ error: message }, 500);
}

async function saveCompassionateDays(sql: Sql, days: number) {
  await sql`INSERT INTO settings (key, value, updated_at)
    VALUES ('compassionate_days', ${String(days)}, now())
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;
}

export async function GET(request: Request) {
  try {
    const user = await currentUser(request);
    if (!user) return json({ error: 'Sign in to see the settings' }, 401);
    const sql = await connect();
    const policy: Policy = await getPolicy(sql);
    return json({ connected: true, canEdit: user.role === 'manager', policy });
  } catch (error) {
    return failure(error, 'Could not load the settings');
  }
}

export async function PUT(request: Request) {
  try {
    const user = await currentUser(request);
    if (!user) return json({ error: 'Sign in to change the settings' }, 401);
    if (user.role !== 'manager') return json({ error: 'Only managers can change the leave settings' }, 403);

    const body = (await request.json().catch(() => ({}))) as { compassionateDays?: unknown };
    const days = typeof body.compassionateDays === 'number' ? body.compassionateDays : Number.NaN;
    const valid = Number.isFinite(days) && days >= 0.5 && days <= 365 && Number.isInteger(days * 2);
    if (!valid) {
      return json({ error: 'Enter a number of days between 0.5 and 365, in half-day steps' }, 400);
    }

    const sql = await connect();
    await saveCompassionateDays(sql, days);
    return json({ connected: true, canEdit: true, policy: await getPolicy(sql) });
  } catch (error) {
    return failure(error, 'Could not save the settings');
  }
}
