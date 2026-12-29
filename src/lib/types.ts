export type LeaveCode = 'CL' | 'PL' | 'SL' | 'UL' | 'CO' | 'PAT' | 'MAT' | 'COMP';

export type Gender = 'male' | 'female';

export type Role = 'employee' | 'manager';

export type LeaveStatus = 'pending' | 'approved' | 'declined';

export type LeaveBalance = {
  code: LeaveCode;
  name: string;
  description: string;
  /** Days left to use. Null for Compassionate Leave, which is granted per occasion. */
  remaining: number | null;
  usedThisYear: number;
  /** Days granted per eligible occasion (Compassionate Leave only). */
  perOccasion: number | null;
};

export type BalancesResponse = {
  year: number;
  balances: LeaveBalance[];
};
