import type { BalancesResponse, Gender } from '../src/lib/types';
import { currentUser } from './auth';
import { connect, DatabaseNotConnectedError, getPolicy, type Policy, type Sql } from './_db';

export type EmployeeRef = { id: string; gender: Gender };

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

async function creditMonthly(sql: Sql, policy: Policy, employeeId: string, today: string) {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  await sql`INSERT INTO leave_ledger (employee_id, leave_code, entry_type, days, ref, leave_year, note)
    SELECT ${employeeId}, c.code, 'credit', c.days, to_char(m.month_start, 'YYYY-MM'), ${year}, c.note
    FROM generate_series(make_date(${year}::int, 1, 1), make_date(${year}::int, ${month}::int, 1), interval '1 month') AS m(month_start)
    CROSS JOIN (VALUES
      ('CL', ${policy.casualMonthly}::float8, 'Monthly casual leave credit'),
      ('PL', ${policy.plannedMonthly}::float8, 'Monthly planned leave credit')
    ) AS c(code, days, note)
    ON CONFLICT (employee_id, leave_code, ref) DO NOTHING`;
}

async function creditEntitlement(sql: Sql, policy: Policy, employee: EmployeeRef, today: string) {
  const year = Number(today.slice(0, 4));
  const male = employee.gender === 'male';
  const code = male ? 'PAT' : 'MAT';
  const days = male ? policy.paternityDays : policy.maternityDays;
  const note = male ? 'Paternity leave entitlement' : 'Maternity leave entitlement';
  await sql`INSERT INTO leave_ledger (employee_id, leave_code, entry_type, days, ref, leave_year, note)
    VALUES (${employee.id}, ${code}, 'credit', ${days}, 'entitlement', ${year}, ${note})
    ON CONFLICT (employee_id, leave_code, ref) DO NOTHING`;
}

async function expireCompOff(sql: Sql, policy: Policy, employeeId: string, today: string) {
  const [row] = await sql`
    SELECT
      COALESCE(SUM(CASE WHEN entry_type = 'comp_off' AND work_date + ${policy.compOffExpiryDays}::int < ${today}::date THEN days ELSE 0 END), 0)::float8 AS expired_credit,
      COALESCE(SUM(CASE WHEN entry_type = 'deduction' THEN days ELSE 0 END), 0)::float8 AS used,
      COALESCE(SUM(CASE WHEN entry_type = 'expiry' THEN days ELSE 0 END), 0)::float8 AS expired,
      COALESCE(SUM(CASE WHEN entry_type = 'comp_off' THEN days WHEN entry_type IN ('deduction', 'expiry') THEN -days ELSE 0 END), 0)::float8 AS available
    FROM leave_ledger
    WHERE employee_id = ${employeeId} AND leave_code = 'CO'`;
  const toExpire = Math.min(Math.max(0, row.expired_credit - row.used - row.expired), row.available);
  if (toExpire <= 0) return;
  await sql`INSERT INTO leave_ledger (employee_id, leave_code, entry_type, days, leave_year, note)
    VALUES (${employeeId}, 'CO', 'expiry', ${toExpire}, ${Number(today.slice(0, 4))}, 'Compensatory Off expired after the allowed period')`;
}

/** Adds this year's missing monthly credits, the one-off entitlement and any expired Comp Off. Safe to run repeatedly. */
export async function applyCreditsAndExpiry(sql: Sql, policy: Policy, employee: EmployeeRef, today: string) {
  await creditMonthly(sql, policy, employee.id, today);
  await creditEntitlement(sql, policy, employee, today);
  await expireCompOff(sql, policy, employee.id, today);
}

export async function loadBalances(sql: Sql, policy: Policy, employee: EmployeeRef, today: string): Promise<BalancesResponse> {
  const year = Number(today.slice(0, 4));
  const rows = await sql`
    SELECT lt.code, lt.name, lt.description, lt.sort_order,
      COALESCE(SUM(CASE WHEN l.entry_type IN ('credit', 'comp_off') THEN l.days
                        WHEN l.entry_type IN ('deduction', 'expiry') THEN -l.days
                        ELSE 0 END), 0)::float8 AS remaining,
      COALESCE(SUM(CASE WHEN l.entry_type = 'deduction' AND l.leave_year = ${year} THEN l.days ELSE 0 END), 0)::float8 AS used_this_year
    FROM leave_types lt
    LEFT JOIN leave_ledger l
      ON l.leave_code = lt.code
      AND l.employee_id = ${employee.id}
      AND (NOT lt.resets_yearly OR l.leave_year = ${year})
    WHERE lt.has_balance
    GROUP BY lt.code, lt.name, lt.description, lt.sort_order
    ORDER BY lt.sort_order`;

  const male = employee.gender === 'male';
  const balances = rows
    .filter((row) => row.code !== 'PAT' || male)
    .filter((row) => row.code !== 'MAT' || !male)
    .map((row) => {
      const compassionate = row.code === 'COMP';
      return {
        code: row.code,
        name: row.name,
        description: row.description,
        remaining: compassionate ? null : row.remaining,
        usedThisYear: row.used_this_year,
        perOccasion: compassionate ? policy.compassionateDays : null,
      };
    });
  return { year, balances };
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

export async function GET(request: Request) {
  try {
    const employee = await currentUser(request);
    if (!employee) return json({ error: 'Sign in to see your leave balances' }, 401);
    const sql = await connect();
    const policy = await getPolicy(sql);
    const today = todayIso();
    await applyCreditsAndExpiry(sql, policy, employee, today);
    return json(await loadBalances(sql, policy, employee, today));
  } catch (error) {
    if (error instanceof DatabaseNotConnectedError) return json({ error: error.message, code: 'not_connected' }, 503);
    console.error(error);
    return json({ error: 'Could not load leave balances' }, 500);
  }
}
