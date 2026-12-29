import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { neon, Pool } from '@neondatabase/serverless';

export type Sql = ReturnType<typeof neon>;

export type Policy = {
  casualMonthly: number;
  plannedMonthly: number;
  compassionateDays: number;
  paternityDays: number;
  maternityDays: number;
  compOffExpiryDays: number;
};

export class DatabaseNotConnectedError extends Error {
  constructor() {
    super('The database is not connected. Add DATABASE_URL to the application settings.');
    this.name = 'DatabaseNotConnectedError';
  }
}

let client: Sql | null = null;
let ready: Promise<Sql> | null = null;

function getClient(): Sql {
  const url = process.env.DATABASE_URL;
  if (!url) throw new DatabaseNotConnectedError();
  client ??= neon(url);
  return client;
}

export function connect(): Promise<Sql> {
  ready ??= initialise().catch((error: unknown) => {
    ready = null;
    throw error;
  });
  return ready;
}

async function initialise(): Promise<Sql> {
  const sql = getClient();

  await sql`CREATE TABLE IF NOT EXISTS leave_types (
    code text PRIMARY KEY,
    name text NOT NULL,
    description text NOT NULL,
    has_balance boolean NOT NULL,
    paid boolean NOT NULL,
    resets_yearly boolean NOT NULL,
    sort_order integer NOT NULL
  )`;
  await sql`CREATE TABLE IF NOT EXISTS employees (
    id text PRIMARY KEY,
    name text NOT NULL,
    email text UNIQUE NOT NULL,
    password_hash text NOT NULL,
    gender text NOT NULL CHECK (gender IN ('male', 'female')),
    role text NOT NULL CHECK (role IN ('employee', 'manager')),
    department text NOT NULL,
    manager_id text REFERENCES employees(id),
    created_at timestamptz NOT NULL DEFAULT now()
  )`;
  await sql`CREATE TABLE IF NOT EXISTS settings (
    key text PRIMARY KEY,
    value text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`;
  await sql`CREATE TABLE IF NOT EXISTS leave_requests (
    id text PRIMARY KEY,
    employee_id text NOT NULL REFERENCES employees(id),
    leave_code text NOT NULL REFERENCES leave_types(code),
    source_code text REFERENCES leave_types(code),
    start_date date NOT NULL,
    end_date date NOT NULL,
    duration text NOT NULL CHECK (duration IN ('full', 'half')),
    days double precision NOT NULL,
    reason text NOT NULL,
    status text NOT NULL CHECK (status IN ('pending', 'approved', 'declined')),
    manager_note text,
    decided_by text REFERENCES employees(id),
    decided_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
  )`;
  await sql`CREATE TABLE IF NOT EXISTS leave_ledger (
    id bigserial PRIMARY KEY,
    employee_id text NOT NULL REFERENCES employees(id),
    leave_code text NOT NULL REFERENCES leave_types(code),
    entry_type text NOT NULL CHECK (entry_type IN ('credit', 'comp_off', 'deduction', 'expiry')),
    days double precision NOT NULL CHECK (days > 0),
    ref text,
    leave_year integer NOT NULL,
    work_date date,
    reason text,
    note text,
    request_id text REFERENCES leave_requests(id),
    created_by text REFERENCES employees(id),
    created_at timestamptz NOT NULL DEFAULT now()
  )`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS leave_ledger_ref_key ON leave_ledger (employee_id, leave_code, ref)`;
  await sql`CREATE TABLE IF NOT EXISTS sessions (
    token_hash text PRIMARY KEY,
    employee_id text NOT NULL REFERENCES employees(id),
    expires_at timestamptz NOT NULL
  )`;

  await seedReferenceData(sql);

  const { seedIfEmpty } = await import('./seed');
  await seedIfEmpty(sql);
  return sql;
}

async function seedReferenceData(sql: Sql) {
  const leaveTypes = [
    ['CL', 'Casual Leave', 'Accrues 1 day each month and lapses at the end of the calendar year.', true, true, true, 1],
    ['PL', 'Planned Leave (Annual)', 'Accrues 1.5 days each month and lapses at the end of the calendar year.', true, true, true, 2],
    ['SL', 'Sick Leave', 'No balance of its own. Covered by Casual, Planned or Unpaid Leave.', false, false, false, 3],
    ['UL', 'Unpaid Leave', 'Does not deduct from any paid balance.', false, false, false, 4],
    ['CO', 'Compensatory Off', 'Allocated by your manager for additional work. Expires 90 days after the work date.', true, true, false, 5],
    ['PAT', 'Paternity Leave', 'Entitlement for eligible male employees.', true, true, false, 6],
    ['MAT', 'Maternity Leave', 'Entitlement for eligible female employees.', true, true, false, 7],
    ['COMP', 'Compassionate Leave', 'Per eligible occasion, subject to manager approval.', true, true, false, 8],
  ] as const;
  for (const [code, name, description, hasBalance, paid, resetsYearly, sortOrder] of leaveTypes) {
    await sql`INSERT INTO leave_types (code, name, description, has_balance, paid, resets_yearly, sort_order)
      VALUES (${code}, ${name}, ${description}, ${hasBalance}, ${paid}, ${resetsYearly}, ${sortOrder})
      ON CONFLICT (code) DO NOTHING`;
  }

  const settings = [
    ['casual_monthly_days', '1'],
    ['planned_monthly_days', '1.5'],
    ['compassionate_days', '3'],
    ['paternity_days', '15'],
    ['maternity_days', '22'],
    ['comp_off_expiry_days', '90'],
  ];
  for (const [key, value] of settings) {
    await sql`INSERT INTO settings (key, value) VALUES (${key}, ${value}) ON CONFLICT (key) DO NOTHING`;
  }
}

export async function getPolicy(sql: Sql): Promise<Policy> {
  const rows = await sql`SELECT key, value FROM settings`;
  const values = new Map<string, string>(rows.map((row) => [row.key as string, row.value as string]));
  return {
    casualMonthly: Number(values.get('casual_monthly_days')),
    plannedMonthly: Number(values.get('planned_monthly_days')),
    compassionateDays: Number(values.get('compassionate_days')),
    paternityDays: Number(values.get('paternity_days')),
    maternityDays: Number(values.get('maternity_days')),
    compOffExpiryDays: Number(values.get('comp_off_expiry_days')),
  };
}

export async function withTransaction<T>(work: (tx: Sql) => Promise<T>): Promise<T> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new DatabaseNotConnectedError();
  await connect();
  const pool = new Pool({ connectionString: url });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const tx = ((strings: TemplateStringsArray, ...values: unknown[]) => {
      const text = strings.reduce((acc, part, i) => acc + part + (i < values.length ? `$${i + 1}` : ''), '');
      return client.query(text, values).then((result) => result.rows);
    }) as unknown as Sql;
    const result = await work(tx);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = scryptSync(password, salt, 64);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
