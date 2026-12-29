import type { Gender, LeaveCode } from './types';

export const LEAVE_NAMES: Record<LeaveCode, string> = {
  CL: 'Casual Leave',
  PL: 'Planned Leave',
  SL: 'Sick Leave',
  UL: 'Unpaid Leave',
  CO: 'Compensatory Off',
  PAT: 'Paternity Leave',
  MAT: 'Maternity Leave',
  COMP: 'Compassionate Leave',
};

/** Leave that is taken from a paid balance. Unpaid Leave never is. */
export const PAID_BALANCE_CODES: LeaveCode[] = ['CL', 'PL', 'CO', 'PAT', 'MAT'];

/** The only ways Sick Leave can be covered. */
export const SICK_SOURCE_CODES: LeaveCode[] = ['CL', 'PL', 'UL'];

export function leaveOptionsFor(gender: Gender): LeaveCode[] {
  return ['CL', 'PL', 'SL', 'UL', 'CO', 'COMP', gender === 'male' ? 'PAT' : 'MAT'];
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Working days (Monday to Friday) from start to end inclusive. A half day is 0.5 of one working day; anything else is 0. */
export function countRequestedDays(startDate: string, endDate: string, duration: 'full' | 'half'): number {
  if (!ISO_DATE.test(startDate) || !ISO_DATE.test(endDate) || endDate < startDate) return 0;
  let workingDays = 0;
  const cursor = new Date(`${startDate}T00:00:00Z`);
  const last = new Date(`${endDate}T00:00:00Z`);
  for (; cursor <= last; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
    const weekday = cursor.getUTCDay();
    if (weekday !== 0 && weekday !== 6) workingDays += 1;
  }
  if (duration === 'half') return startDate === endDate && workingDays === 1 ? 0.5 : 0;
  return workingDays;
}

/** Why a paid source cannot cover the days, or null when it can. Unpaid Leave is never blocked. */
export function shortfallMessage(code: LeaveCode, available: number, days: number): string | null {
  if (code === 'UL') return null;
  const name = LEAVE_NAMES[code];
  if (available <= 0) return `You have no ${name} days left.`;
  if (available < days) return `You have ${available} ${name} day${available === 1 ? '' : 's'} left, but this request needs ${days}.`;
  return null;
}
