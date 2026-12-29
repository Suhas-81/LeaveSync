import type { Gender, LeaveCode, LeaveStatus, Role } from '../src/lib/types';
import { getPolicy, hashPassword, type Sql } from './_db';
import { applyCreditsAndExpiry, todayIso } from './balances';

const SAMPLE_PASSWORD = 'welcome123';

type Person = {
  id: string;
  name: string;
  email: string;
  gender: Gender;
  role: Role;
  department: string;
  managerId: string | null;
};

const PEOPLE: Person[] = [
  { id: 'emp-priya', name: 'Priya Raman', email: 'priya.raman@leavesync.example', gender: 'female', role: 'manager', department: 'Engineering', managerId: null },
  { id: 'emp-daniel', name: 'Daniel Okafor', email: 'daniel.okafor@leavesync.example', gender: 'male', role: 'manager', department: 'Operations', managerId: null },
  { id: 'emp-aisha', name: 'Aisha Khan', email: 'aisha.khan@leavesync.example', gender: 'female', role: 'employee', department: 'Engineering', managerId: 'emp-priya' },
  { id: 'emp-liam', name: 'Liam Brennan', email: 'liam.brennan@leavesync.example', gender: 'male', role: 'employee', department: 'Engineering', managerId: 'emp-priya' },
  { id: 'emp-mei', name: 'Mei Lin', email: 'mei.lin@leavesync.example', gender: 'female', role: 'employee', department: 'Engineering', managerId: 'emp-priya' },
  { id: 'emp-tomas', name: 'Tomas Novak', email: 'tomas.novak@leavesync.example', gender: 'male', role: 'employee', department: 'Engineering', managerId: 'emp-priya' },
  { id: 'emp-grace', name: 'Grace Adeyemi', email: 'grace.adeyemi@leavesync.example', gender: 'female', role: 'employee', department: 'Engineering', managerId: 'emp-priya' },
  { id: 'emp-ethan', name: 'Ethan Walsh', email: 'ethan.walsh@leavesync.example', gender: 'male', role: 'employee', department: 'Operations', managerId: 'emp-daniel' },
  { id: 'emp-sofia', name: 'Sofia Marin', email: 'sofia.marin@leavesync.example', gender: 'female', role: 'employee', department: 'Operations', managerId: 'emp-daniel' },
  { id: 'emp-ravi', name: 'Ravi Patel', email: 'ravi.patel@leavesync.example', gender: 'male', role: 'employee', department: 'Operations', managerId: 'emp-daniel' },
  { id: 'emp-hannah', name: 'Hannah Schmidt', email: 'hannah.schmidt@leavesync.example', gender: 'female', role: 'employee', department: 'Operations', managerId: 'emp-daniel' },
  { id: 'emp-omar', name: 'Omar Haddad', email: 'omar.haddad@leavesync.example', gender: 'male', role: 'employee', department: 'Operations', managerId: 'emp-daniel' },
];

type SeedRequest = {
  id: string;
  employeeId: string;
  leaveCode: LeaveCode;
  sourceCode?: LeaveCode;
  startOffset: number;
  endOffset: number;
  duration: 'full' | 'half';
  days: number;
  reason: string;
  status: LeaveStatus;
  decidedBy?: string;
  managerNote?: string;
};

const REQUESTS: SeedRequest[] = [
  { id: 'REQ-1001', employeeId: 'emp-aisha', leaveCode: 'CL', startOffset: -45, endOffset: -45, duration: 'full', days: 1, reason: 'Family wedding', status: 'approved', decidedBy: 'emp-priya' },
  { id: 'REQ-1002', employeeId: 'emp-aisha', leaveCode: 'PL', startOffset: 10, endOffset: 12, duration: 'full', days: 3, reason: 'Family trip to the coast', status: 'pending' },
  { id: 'REQ-1003', employeeId: 'emp-liam', leaveCode: 'SL', sourceCode: 'PL', startOffset: -20, endOffset: -20, duration: 'full', days: 1, reason: 'Flu, doctor advised rest', status: 'approved', decidedBy: 'emp-priya' },
  { id: 'REQ-1004', employeeId: 'emp-liam', leaveCode: 'PL', startOffset: 5, endOffset: 6, duration: 'full', days: 2, reason: 'Visiting relatives', status: 'declined', decidedBy: 'emp-priya', managerNote: 'Release freeze during the sprint review' },
  { id: 'REQ-1005', employeeId: 'emp-ethan', leaveCode: 'PAT', startOffset: -30, endOffset: -26, duration: 'full', days: 5, reason: 'Birth of a child', status: 'approved', decidedBy: 'emp-daniel' },
  { id: 'REQ-1006', employeeId: 'emp-tomas', leaveCode: 'CO', startOffset: -15, endOffset: -15, duration: 'full', days: 1, reason: 'Comp Off for weekend release support', status: 'approved', decidedBy: 'emp-priya' },
  { id: 'REQ-1007', employeeId: 'emp-sofia', leaveCode: 'COMP', startOffset: -10, endOffset: -9, duration: 'full', days: 2, reason: 'Family bereavement', status: 'approved', decidedBy: 'emp-daniel' },
  { id: 'REQ-1008', employeeId: 'emp-omar', leaveCode: 'UL', startOffset: -8, endOffset: -7, duration: 'full', days: 2, reason: 'Moving house', status: 'approved', decidedBy: 'emp-daniel' },
  { id: 'REQ-1009', employeeId: 'emp-ravi', leaveCode: 'CL', startOffset: 3, endOffset: 3, duration: 'half', days: 0.5, reason: 'Dentist appointment', status: 'pending' },
  { id: 'REQ-1010', employeeId: 'emp-grace', leaveCode: 'SL', sourceCode: 'CL', startOffset: 18, endOffset: 18, duration: 'full', days: 1, reason: 'Migraine', status: 'pending' },
  { id: 'REQ-1011', employeeId: 'emp-hannah', leaveCode: 'PL', startOffset: -50, endOffset: -48, duration: 'full', days: 3, reason: 'Family holiday', status: 'approved', decidedBy: 'emp-daniel' },
  { id: 'REQ-1012', employeeId: 'emp-mei', leaveCode: 'CL', startOffset: 25, endOffset: 26, duration: 'full', days: 2, reason: 'Personal errands', status: 'declined', decidedBy: 'emp-priya', managerNote: 'Team coverage needed for the audit' },
];

const COMP_OFF_CREDITS = [
  { employeeId: 'emp-tomas', days: 2, workOffset: -30, reason: 'Weekend data migration', createdBy: 'emp-priya' },
];

function shift(base: string, offset: number): string {
  const date = new Date(`${base}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

async function insertRequest(sql: Sql, request: SeedRequest, today: string) {
  const startDate = shift(today, request.startOffset);
  const endDate = shift(today, request.endOffset);
  const decidedAt = request.status === 'pending' ? null : new Date().toISOString();
  const inserted = await sql`INSERT INTO leave_requests
    (id, employee_id, leave_code, source_code, start_date, end_date, duration, days, reason, status, manager_note, decided_by, decided_at)
    VALUES (${request.id}, ${request.employeeId}, ${request.leaveCode}, ${request.sourceCode ?? null}, ${startDate}, ${endDate},
      ${request.duration}, ${request.days}, ${request.reason}, ${request.status}, ${request.managerNote ?? null},
      ${request.decidedBy ?? null}, ${decidedAt})
    ON CONFLICT (id) DO NOTHING
    RETURNING id`;
  if (inserted.length === 0 || request.status !== 'approved') return;
  await sql`INSERT INTO leave_ledger (employee_id, leave_code, entry_type, days, leave_year, request_id, reason, created_by)
    VALUES (${request.employeeId}, ${request.sourceCode ?? request.leaveCode}, 'deduction', ${request.days},
      ${Number(startDate.slice(0, 4))}, ${request.id}, ${request.reason}, ${request.decidedBy ?? null})`;
}

export async function seedIfEmpty(sql: Sql) {
  const [{ count }] = await sql`SELECT COUNT(*)::int AS count FROM employees`;
  if (count > 0) return;

  const today = todayIso();
  const passwordHash = hashPassword(SAMPLE_PASSWORD);
  for (const person of PEOPLE) {
    await sql`INSERT INTO employees (id, name, email, password_hash, gender, role, department, manager_id)
      VALUES (${person.id}, ${person.name}, ${person.email}, ${passwordHash}, ${person.gender}, ${person.role}, ${person.department}, ${person.managerId})
      ON CONFLICT (id) DO NOTHING`;
  }

  const policy = await getPolicy(sql);
  for (const person of PEOPLE) {
    await applyCreditsAndExpiry(sql, policy, person, today);
  }

  for (const credit of COMP_OFF_CREDITS) {
    const workDate = shift(today, credit.workOffset);
    await sql`INSERT INTO leave_ledger (employee_id, leave_code, entry_type, days, ref, leave_year, work_date, reason, created_by)
      VALUES (${credit.employeeId}, 'CO', 'comp_off', ${credit.days}, ${`compoff:${workDate}`}, ${Number(workDate.slice(0, 4))},
        ${workDate}, ${credit.reason}, ${credit.createdBy})
      ON CONFLICT (employee_id, leave_code, ref) DO NOTHING`;
  }

  for (const request of REQUESTS) {
    await insertRequest(sql, request, today);
  }
}
