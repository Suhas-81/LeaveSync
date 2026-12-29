import { currentUser } from './auth';
import { todayIso } from './balances';
import { connect, DatabaseNotConnectedError, getPolicy } from './_db';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function isoToMs(value: string): number {
  return new Date(`${value}T00:00:00Z`).getTime();
}

export async function GET(request: Request) {
  try {
    const user = await currentUser(request);
    if (!user) return json({ error: 'Sign in to continue' }, 401);
    if (user.role !== 'manager') return json({ error: 'Only managers can allocate Compensatory Off' }, 403);
    const sql = await connect();
    const policy = await getPolicy(sql);
    const rows = await sql`SELECT l.id, e.name AS employee_name, l.days::float8 AS days, l.reason, l.created_at,
        to_char(l.work_date, 'YYYY-MM-DD') AS work_date,
        to_char(l.work_date + ${policy.compOffExpiryDays}::int, 'YYYY-MM-DD') AS expires_on
      FROM leave_ledger l JOIN employees e ON e.id = l.employee_id
      WHERE l.created_by = ${user.id} AND l.leave_code = 'CO' AND l.entry_type = 'comp_off'
      ORDER BY l.created_at DESC, l.id DESC
      LIMIT 25`;
    return json({
      allocations: rows.map((row) => ({
        id: String(row.id),
        employeeName: row.employee_name as string,
        days: row.days as number,
        workDate: row.work_date as string,
        expiresOn: row.expires_on as string,
        reason: row.reason as string,
        createdAt: new Date(row.created_at as string).toISOString(),
      })),
    });
  } catch (error) {
    if (error instanceof DatabaseNotConnectedError) return json({ error: error.message, code: 'not_connected' }, 503);
    console.error(error);
    return json({ error: 'Could not load Compensatory Off allocations' }, 500);
  }
}

export async function POST(request: Request) {
  try {
    const user = await currentUser(request);
    if (!user) return json({ error: 'Sign in to continue' }, 401);
    if (user.role !== 'manager') return json({ error: 'Only managers can allocate Compensatory Off' }, 403);

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return json({ error: 'The allocation could not be read' }, 400);
    const employeeId = typeof body.employeeId === 'string' ? body.employeeId : '';
    const days = Number(body.days);
    const workDate = typeof body.workDate === 'string' ? body.workDate : '';
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';

    if (!employeeId) return json({ error: 'Choose the employee who worked the extra time' }, 400);
    if (!Number.isFinite(days) || days <= 0 || !Number.isInteger(days * 2)) {
      return json({ error: 'Enter the days in half-day steps, such as 1 or 1.5' }, 400);
    }
    if (!ISO_DATE.test(workDate) || Number.isNaN(isoToMs(workDate))) return json({ error: 'Enter the work date' }, 400);
    if (!reason) return json({ error: 'Enter the reason for the extra work' }, 400);
    if (reason.length > 500) return json({ error: 'The reason must be 500 characters or fewer' }, 400);

    const sql = await connect();
    const policy = await getPolicy(sql);
    const today = todayIso();
    if (isoToMs(workDate) > isoToMs(today)) return json({ error: 'The work date cannot be in the future' }, 400);

    const [report] = await sql`SELECT id FROM employees WHERE id = ${employeeId} AND manager_id = ${user.id}`;
    if (!report) return json({ error: 'You can only allocate Comp Off to your own reports' }, 403);

    if (isoToMs(workDate) + policy.compOffExpiryDays * DAY_MS < isoToMs(today)) {
      return json(
        { error: `This work date is more than ${policy.compOffExpiryDays} days ago, so the Comp Off would already have expired.` },
        400,
      );
    }

    const inserted = await sql`INSERT INTO leave_ledger (employee_id, leave_code, entry_type, days, ref, leave_year, work_date, reason, created_by)
      VALUES (${employeeId}, 'CO', 'comp_off', ${days}, ${`compoff:${workDate}`}, ${Number(today.slice(0, 4))}, ${workDate}, ${reason}, ${user.id})
      ON CONFLICT (employee_id, leave_code, ref) DO NOTHING
      RETURNING id`;
    if (inserted.length === 0) {
      return json({ error: 'Comp Off has already been allocated for that work date' }, 409);
    }
    return json({ id: String(inserted[0].id) }, 201);
  } catch (error) {
    if (error instanceof DatabaseNotConnectedError) return json({ error: error.message, code: 'not_connected' }, 503);
    console.error(error);
    return json({ error: 'Could not allocate Compensatory Off. Try again.' }, 500);
  }
}
