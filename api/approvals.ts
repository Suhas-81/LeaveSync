import type { Gender, LeaveCode } from '../src/lib/types';
import { PAID_BALANCE_CODES, shortfallMessage } from '../src/lib/leaveRules';
import { currentUser } from './auth';
import { applyCreditsAndExpiry, loadBalances, todayIso } from './balances';
import { connect, DatabaseNotConnectedError, getPolicy, type Sql } from './_db';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

async function teamSummary(sql: Sql, managerId: string) {
  const policy = await getPolicy(sql);
  const today = todayIso();
  const reports = await sql`SELECT id, name, department, gender FROM employees WHERE manager_id = ${managerId} ORDER BY name`;
  const team = [];
  for (const report of reports) {
    const member = { id: report.id as string, gender: report.gender as Gender };
    await applyCreditsAndExpiry(sql, policy, member, today);
    const { balances } = await loadBalances(sql, policy, member, today);
    const remaining = (code: LeaveCode) => balances.find((item) => item.code === code)?.remaining ?? 0;
    team.push({
      id: member.id,
      name: report.name as string,
      department: report.department as string,
      casual: remaining('CL'),
      planned: remaining('PL'),
      compOff: remaining('CO'),
    });
  }
  return team;
}

async function pendingForManager(sql: Sql, managerId: string) {
  const rows = await sql`SELECT r.id, r.employee_id, e.name AS employee_name, e.department, r.leave_code, r.source_code,
      r.duration, r.reason, r.days::float8 AS days, r.created_at,
      to_char(r.start_date, 'YYYY-MM-DD') AS start_date, to_char(r.end_date, 'YYYY-MM-DD') AS end_date
    FROM leave_requests r JOIN employees e ON e.id = r.employee_id
    WHERE e.manager_id = ${managerId} AND r.status = 'pending'
    ORDER BY r.start_date, r.created_at`;
  return rows.map((row) => ({
    id: row.id as string,
    employeeName: row.employee_name as string,
    department: row.department as string,
    leaveCode: row.leave_code as LeaveCode,
    sourceCode: (row.source_code as LeaveCode | null) ?? null,
    startDate: row.start_date as string,
    endDate: row.end_date as string,
    duration: row.duration as 'full' | 'half',
    days: row.days as number,
    reason: row.reason as string,
    createdAt: new Date(row.created_at as string).toISOString(),
  }));
}

export async function GET(request: Request) {
  try {
    const user = await currentUser(request);
    if (!user) return json({ error: 'Sign in to continue' }, 401);
    if (user.role !== 'manager') return json({ error: 'Only managers can review leave requests' }, 403);
    const sql = await connect();
    return json({ pending: await pendingForManager(sql, user.id), team: await teamSummary(sql, user.id) });
  } catch (error) {
    if (error instanceof DatabaseNotConnectedError) return json({ error: error.message, code: 'not_connected' }, 503);
    console.error(error);
    return json({ error: 'Could not load leave requests' }, 500);
  }
}

export async function POST(request: Request) {
  try {
    const user = await currentUser(request);
    if (!user) return json({ error: 'Sign in to continue' }, 401);
    if (user.role !== 'manager') return json({ error: 'Only managers can decide leave requests' }, 403);

    const body = (await request.json().catch(() => null)) as { id?: unknown; decision?: unknown; note?: unknown } | null;
    if (!body || typeof body.id !== 'string') return json({ error: 'The request could not be read' }, 400);
    if (body.decision !== 'approve' && body.decision !== 'decline') return json({ error: 'Choose approve or decline' }, 400);
    const note = typeof body.note === 'string' ? body.note.trim() : '';
    if (note.length > 500) return json({ error: 'The note must be 500 characters or fewer' }, 400);
    if (body.decision === 'decline' && !note) return json({ error: 'Add a note explaining the decline' }, 400);

    const sql = await connect();
    const [row] = await sql`SELECT r.id, r.employee_id, r.leave_code, r.source_code, r.status, r.reason,
        r.days::float8 AS days, to_char(r.start_date, 'YYYY-MM-DD') AS start_date, e.gender, e.manager_id
      FROM leave_requests r JOIN employees e ON e.id = r.employee_id
      WHERE r.id = ${body.id}`;
    if (!row) return json({ error: 'That leave request no longer exists' }, 404);
    if (row.employee_id === user.id) return json({ error: 'You cannot approve or decline your own request' }, 403);
    if (row.manager_id !== user.id) return json({ error: 'Only the assigned manager can decide this request' }, 403);
    if (row.status !== 'pending') return json({ error: 'This request has already been decided' }, 409);

    const approved = body.decision === 'approve';
    const balanceCode = (row.source_code ?? row.leave_code) as LeaveCode;
    const days = row.days as number;
    const employee = { id: row.employee_id as string, gender: row.gender as Gender };
    const today = todayIso();

    if (approved && PAID_BALANCE_CODES.includes(balanceCode)) {
      const policy = await getPolicy(sql);
      await applyCreditsAndExpiry(sql, policy, employee, today);
      const { balances } = await loadBalances(sql, policy, employee, today);
      const remaining = balances.find((item) => item.code === balanceCode)?.remaining ?? 0;
      const problem = shortfallMessage(balanceCode, remaining, days);
      if (problem) return json({ error: `Cannot approve: ${problem}` }, 409);
    }

    const status = approved ? 'approved' : 'declined';
    const [updated] = await sql`UPDATE leave_requests
      SET status = ${status}, manager_note = ${note || null}, decided_by = ${user.id}, decided_at = now()
      WHERE id = ${row.id} AND status = 'pending'
      RETURNING id`;
    if (!updated) return json({ error: 'This request has already been decided' }, 409);

    if (approved && (PAID_BALANCE_CODES.includes(balanceCode) || balanceCode === 'UL')) {
      await sql`INSERT INTO leave_ledger (employee_id, leave_code, entry_type, days, ref, leave_year, reason, note, request_id, created_by)
        VALUES (${employee.id}, ${balanceCode}, 'deduction', ${days}, ${row.id}, ${Number(row.start_date.slice(0, 4))},
          ${row.reason}, ${note || null}, ${row.id}, ${user.id})
        ON CONFLICT (employee_id, leave_code, ref) DO NOTHING`;
    }
    return json({ status });
  } catch (error) {
    if (error instanceof DatabaseNotConnectedError) return json({ error: error.message, code: 'not_connected' }, 503);
    console.error(error);
    return json({ error: 'Could not save your decision. Try again.' }, 500);
  }
}
