import type { LeaveCode } from '../src/lib/types';
import { currentUser } from './auth';
import { applyCreditsAndExpiry, todayIso } from './balances';
import { connect, DatabaseNotConnectedError, getPolicy } from './_db';

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

export async function GET(request: Request) {
  try {
    const user = await currentUser(request);
    if (!user) return json({ error: 'Sign in to see your history' }, 401);
    const sql = await connect();
    const policy = await getPolicy(sql);
    await applyCreditsAndExpiry(sql, policy, user, todayIso());

    const rows = await sql`SELECT * FROM (
        SELECT 'ledger-' || l.id::text AS key, l.entry_type AS kind, l.leave_code, l.days::float8 AS days,
          to_char(l.work_date, 'YYYY-MM-DD') AS work_date, l.reason, l.note, l.created_at AS at, c.name AS by_name,
          NULL AS status
        FROM leave_ledger l LEFT JOIN employees c ON c.id = l.created_by
        WHERE l.employee_id = ${user.id}
        UNION ALL
        SELECT r.id AS key, 'outcome' AS kind, r.leave_code, r.days::float8 AS days,
          NULL AS work_date, r.reason, r.manager_note AS note, r.decided_at AS at, d.name AS by_name, r.status AS status
        FROM leave_requests r LEFT JOIN employees d ON d.id = r.decided_by
        WHERE r.employee_id = ${user.id} AND r.status IN ('approved', 'declined') AND r.decided_at IS NOT NULL
      ) history
      ORDER BY at DESC, key DESC
      LIMIT 200`;

    return json({
      entries: rows.map((row) => ({
        id: row.key as string,
        kind: row.kind as 'credit' | 'comp_off' | 'deduction' | 'expiry' | 'outcome',
        leaveCode: row.leave_code as LeaveCode,
        days: row.days as number,
        workDate: (row.work_date as string | null) ?? null,
        reason: (row.reason as string | null) ?? null,
        note: (row.note as string | null) ?? null,
        byName: (row.by_name as string | null) ?? null,
        status: (row.status as 'approved' | 'declined' | null) ?? null,
        at: new Date(row.at as string).toISOString(),
      })),
    });
  } catch (error) {
    if (error instanceof DatabaseNotConnectedError) return json({ error: error.message, code: 'not_connected' }, 503);
    console.error(error);
    return json({ error: 'Could not load your history' }, 500);
  }
}
