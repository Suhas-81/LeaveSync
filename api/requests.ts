import { randomBytes } from 'node:crypto';
import type { LeaveCode } from '../src/lib/types';
import { countRequestedDays, leaveOptionsFor, PAID_BALANCE_CODES, SICK_SOURCE_CODES, shortfallMessage } from '../src/lib/leaveRules';
import { currentUser, type SessionUser } from './auth';
import { applyCreditsAndExpiry, loadBalances, todayIso } from './balances';
import { connect, DatabaseNotConnectedError, getPolicy, type Sql } from './_db';

const LEAVE_CODES: LeaveCode[] = ['CL', 'PL', 'SL', 'UL', 'CO', 'COMP', 'PAT', 'MAT'];
const DURATIONS = ['full', 'half'] as const;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function isLeaveCode(value: unknown): value is LeaveCode {
  return typeof value === 'string' && (LEAVE_CODES as string[]).includes(value);
}

function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

/** Days still waiting for a decision, grouped by the balance they would be taken from. */
async function pendingDaysBySource(sql: Sql, employeeId: string): Promise<Record<string, number>> {
  const rows = await sql`SELECT COALESCE(source_code, leave_code) AS code, SUM(days)::float8 AS days
    FROM leave_requests WHERE employee_id = ${employeeId} AND status = 'pending'
    GROUP BY 1`;
  return Object.fromEntries(rows.map((row) => [row.code as string, row.days as number]));
}

async function listRequests(sql: Sql, employeeId: string) {
  const rows = await sql`SELECT r.id, r.leave_code, r.source_code, r.duration, r.reason, r.status, r.manager_note,
      to_char(r.start_date, 'YYYY-MM-DD') AS start_date, to_char(r.end_date, 'YYYY-MM-DD') AS end_date,
      r.days::float8 AS days, r.decided_at, r.created_at, d.name AS decided_by_name
    FROM leave_requests r
    LEFT JOIN employees d ON d.id = r.decided_by
    WHERE r.employee_id = ${employeeId}
    ORDER BY r.created_at DESC, r.id DESC`;
  return rows.map((row) => ({
    id: row.id as string,
    leaveCode: row.leave_code as LeaveCode,
    sourceCode: (row.source_code as LeaveCode | null) ?? null,
    startDate: row.start_date as string,
    endDate: row.end_date as string,
    duration: row.duration as 'full' | 'half',
    days: row.days as number,
    reason: row.reason as string,
    status: row.status as 'pending' | 'approved' | 'declined',
    managerNote: (row.manager_note as string | null) ?? null,
    decidedByName: (row.decided_by_name as string | null) ?? null,
    decidedAt: row.decided_at ? new Date(row.decided_at as string).toISOString() : null,
    createdAt: new Date(row.created_at as string).toISOString(),
  }));
}

type NewRequest = {
  leaveCode: LeaveCode;
  sourceCode: LeaveCode | null;
  startDate: string;
  endDate: string;
  duration: 'full' | 'half';
  reason: string;
};

function parseBody(body: Record<string, unknown>): NewRequest | string {
  const { leaveCode, sourceCode, startDate, endDate, duration, reason } = body;
  if (!isLeaveCode(leaveCode)) return 'Choose a leave type';
  if (!isIsoDate(startDate) || !isIsoDate(endDate)) return 'Enter a start and end date';
  if (endDate < startDate) return 'The end date is before the start date';
  if (!DURATIONS.includes(duration as (typeof DURATIONS)[number])) return 'Choose a full day or a half day';
  const reasonText = typeof reason === 'string' ? reason.trim() : '';
  if (!reasonText) return 'Enter a reason for your leave';
  if (reasonText.length > 500) return 'The reason must be 500 characters or fewer';

  let source: LeaveCode | null = null;
  if (leaveCode === 'SL') {
    if (!SICK_SOURCE_CODES.includes(sourceCode as LeaveCode)) return 'Choose Casual, Planned or Unpaid Leave to cover Sick Leave';
    source = sourceCode as LeaveCode;
  }
  return {
    leaveCode,
    sourceCode: source,
    startDate,
    endDate,
    duration: duration as 'full' | 'half',
    reason: reasonText,
  };
}

async function createRequest(sql: Sql, employee: SessionUser, input: NewRequest): Promise<{ id: string } | { error: string }> {
  if (!leaveOptionsFor(employee.gender).includes(input.leaveCode)) {
    return { error: 'This leave type is not available to you' };
  }
  const days = countRequestedDays(input.startDate, input.endDate, input.duration);
  if (days === 0) return { error: 'The selected dates contain no working days for this kind of leave' };

  const overlap = await sql`SELECT id FROM leave_requests
    WHERE employee_id = ${employee.id} AND status IN ('pending', 'approved')
      AND start_date <= ${input.endDate}::date AND end_date >= ${input.startDate}::date
    LIMIT 1`;
  if (overlap.length > 0) {
    return { error: `These dates overlap another pending or approved request (${overlap[0].id}).` };
  }

  const policy = await getPolicy(sql);
  const today = todayIso();
  if (input.leaveCode === 'COMP' && days > policy.compassionateDays) {
    return { error: `Compassionate Leave is granted up to ${policy.compassionateDays} days per occasion.` };
  }

  const balanceCode = input.sourceCode ?? input.leaveCode;
  if (PAID_BALANCE_CODES.includes(balanceCode)) {
    await applyCreditsAndExpiry(sql, policy, employee, today);
    const { balances } = await loadBalances(sql, policy, employee, today);
    const balance = balances.find((item) => item.code === balanceCode);
    const pending = (await pendingDaysBySource(sql, employee.id))[balanceCode] ?? 0;
    const available = (balance?.remaining ?? 0) - pending;
    const problem = shortfallMessage(balanceCode, available, days);
    if (problem) return { error: problem };
  }

  const id = `REQ-${randomBytes(4).toString('hex').toUpperCase()}`;
  await sql`INSERT INTO leave_requests
    (id, employee_id, leave_code, source_code, start_date, end_date, duration, days, reason, status)
    VALUES (${id}, ${employee.id}, ${input.leaveCode}, ${input.sourceCode}, ${input.startDate}::date, ${input.endDate}::date,
      ${input.duration}, ${days}, ${input.reason}, 'pending')`;
  return { id };
}

export async function GET(request: Request) {
  try {
    const employee = await currentUser(request);
    if (!employee) return json({ error: 'Sign in to see your leave requests' }, 401);
    const sql = await connect();
    return json({
      requests: await listRequests(sql, employee.id),
      pendingDays: await pendingDaysBySource(sql, employee.id),
    });
  } catch (error) {
    if (error instanceof DatabaseNotConnectedError) return json({ error: error.message, code: 'not_connected' }, 503);
    console.error(error);
    return json({ error: 'Could not load your leave requests' }, 500);
  }
}

export async function POST(request: Request) {
  try {
    const employee = await currentUser(request);
    if (!employee) return json({ error: 'Sign in to request leave' }, 401);
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return json({ error: 'The request could not be read' }, 400);

    const parsed = parseBody(body);
    if (typeof parsed === 'string') return json({ error: parsed }, 400);

    const sql = await connect();
    const result = await createRequest(sql, employee, parsed);
    if ('error' in result) return json({ error: result.error }, 400);
    return json({ id: result.id }, 201);
  } catch (error) {
    if (error instanceof DatabaseNotConnectedError) return json({ error: error.message, code: 'not_connected' }, 503);
    console.error(error);
    return json({ error: 'Could not submit your leave request. Try again.' }, 500);
  }
}
