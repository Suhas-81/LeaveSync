import { test, expect, request as playwrightRequest, type APIRequestContext } from "@playwright/test";

const baseURL = process.env.DYAD_TEST_BASE_URL || "http://localhost:32100";

async function asUser(email: string): Promise<APIRequestContext> {
  const context = await playwrightRequest.newContext({ baseURL });
  const response = await context.post("/api/auth", { data: { email, password: "welcome123" } });
  expect(response.status()).toBe(200);
  return context;
}

async function casualRemaining(employee: APIRequestContext): Promise<number> {
  const { balances } = await (await employee.get("/api/balances")).json();
  return balances.find((item: { code: string }) => item.code === "CL").remaining as number;
}

/** A run of `days` working days in a far-future year, so it never overlaps real sample requests. */
function workingDayRange(days: number) {
  const cursor = new Date(Date.UTC(2040 + Math.floor(Math.random() * 25), 0, 1));
  cursor.setUTCDate(cursor.getUTCDate() + Math.floor(Math.random() * 300));
  while (cursor.getUTCDay() === 0 || cursor.getUTCDay() === 6) cursor.setUTCDate(cursor.getUTCDate() + 1);
  const start = cursor.toISOString().slice(0, 10);
  let counted = 0;
  for (;;) {
    const weekday = cursor.getUTCDay();
    if (weekday !== 0 && weekday !== 6) counted += 1;
    if (counted === days) break;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return { start, end: cursor.toISOString().slice(0, 10) };
}

async function submitCasual(employee: APIRequestContext, days: number) {
  const { start, end } = workingDayRange(days);
  const response = await employee.post("/api/requests", {
    data: { leaveCode: "CL", startDate: start, endDate: end, duration: "full", reason: "Automated check" },
  });
  expect(response.status(), await response.text()).toBe(201);
  return start;
}

async function pendingIdFor(manager: APIRequestContext, employeeName: string, startDate: string): Promise<string> {
  const queue = await (await manager.get("/api/approvals")).json();
  const match = queue.pending.find((item: { employeeName: string; startDate: string }) =>
    item.employeeName === employeeName && item.startDate === startDate);
  expect(match, `pending request starting ${startDate}`).toBeTruthy();
  return match.id as string;
}

test("a declined request leaves the balance unchanged [R8.2]", async () => {
  const employee = await asUser("aisha.khan@leavesync.example");
  const manager = await asUser("priya.raman@leavesync.example");
  const before = await casualRemaining(employee);
  const start = await submitCasual(employee, 1);
  const id = await pendingIdFor(manager, "Aisha Khan", start);

  const response = await manager.post("/api/approvals", { data: { id, decision: "decline", note: "Automated check" } });
  expect(response.status()).toBe(200);
  expect(await casualRemaining(employee)).toBe(before);

  await employee.dispose();
  await manager.dispose();
});

test("pending requests reserve the balance so a second overdrawing request is refused [R3.3]", async () => {
  const employee = await asUser("aisha.khan@leavesync.example");
  const manager = await asUser("priya.raman@leavesync.example");
  const remaining = await casualRemaining(employee);
  test.skip(remaining < 2, "Casual Leave balance is too low to test two requests");

  const each = Math.floor(remaining / 2) + 1;
  const firstStart = await submitCasual(employee, each);
  const { start: secondStart, end: secondEnd } = workingDayRange(each);
  const refused = await employee.post("/api/requests", {
    data: { leaveCode: "CL", startDate: secondStart, endDate: secondEnd, duration: "full", reason: "Automated check" },
  });
  expect(refused.status()).toBe(400);

  const firstId = await pendingIdFor(manager, "Aisha Khan", firstStart);
  const approved = await manager.post("/api/approvals", { data: { id: firstId, decision: "approve" } });
  expect(approved.status()).toBe(200);
  expect(await casualRemaining(employee)).toBeGreaterThanOrEqual(0);

  await employee.dispose();
  await manager.dispose();
});
