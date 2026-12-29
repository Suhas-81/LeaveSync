import type { LeaveCode } from '../src/lib/types';
import { currentUser } from './auth';
import { connect, DatabaseNotConnectedError } from './_db';

const MAX_RANGE_DAYS = 62;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function isValidDate(value: string | null): value is string {
  if (!value || !DATE_PATTERN.test(value)) return false;
  return !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

export async function GET(request: Request) {
  try {
    const user = await currentUser(request);
    if (!user) return json({ error: 'Sign in to see the shared calendar' }, 401);

    const url = new URL(request.url);
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    if (!isValidDate(from) || !isValidDate(to)) return json({ error: 'Choose a valid date range' }, 400);
    const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
    if (days < 0) return json({ error: 'The end date must be after the start date' }, 400);
    if (days > MAX_RANGE_DAYS) return json({ error: 'Choose a shorter date range' }, 400);

    const sql = await connect();
    const rows = await sql`
      SELECT r.id, r.employee_id, e.name AS employee_name, e.department, r.leave_code,
        r.duration, r.days::float8 AS days,
        to_char(r.start_date, 'YYYY-MM-DD') AS start_date, to_char(r.end_date, 'YYYY-MM-DD') AS end_date
      FROM leave_requests r
      JOIN employees e ON e.id = r.employee_id
      WHERE r.status = 'approved'
        AND r.start_date <= ${to}::date
        AND r.end_date >= ${from}::date
      ORDER BY r.start_date, e.name`;

    return json({
      entries: rows.map((row) => ({
        id: row.id as string,
        employeeId: row.employee_id as string,
        employeeName: row.employee_name as string,
        department: row.department as string,
        leaveCode: row.leave_code as LeaveCode,
        duration: row.duration as 'full' | 'half',
        days: row.days as number,
        startDate: row.start_date as string,
        endDate: row.end_date as string,
      })),
    });
  } catch (error) {
    if (error instanceof DatabaseNotConnectedError) return json({ error: error.message, code: 'not_connected' }, 503);
    console.error(error);
    return json({ error: 'Could not load the shared calendar' }, 500);
  }
}
