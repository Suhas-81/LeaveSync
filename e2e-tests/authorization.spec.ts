import { test, expect, request as playwrightRequest, type APIRequestContext } from "@playwright/test";

const baseURL = process.env.DYAD_TEST_BASE_URL || "http://localhost:32100";

async function asUser(email: string): Promise<APIRequestContext> {
  const context = await playwrightRequest.newContext({ baseURL });
  const response = await context.post("/api/auth", { data: { email, password: "welcome123" } });
  expect(response.status()).toBe(200);
  return context;
}

test("unauthenticated requests to the approvals API are refused [R1]", async () => {
  const context = await playwrightRequest.newContext({ baseURL });
  const list = await context.get("/api/approvals");
  expect(list.status()).toBe(401);
  const decide = await context.post("/api/approvals", { data: { id: "none", decision: "decline", note: "x" } });
  expect(decide.status()).toBe(401);
  await context.dispose();
});

test("an employee cannot open the manager queue [R8.3]", async () => {
  const employee = await asUser("aisha.khan@leavesync.example");
  const response = await employee.get("/api/approvals");
  expect(response.status()).toBe(403);
  await employee.dispose();
});

test("an employee cannot decide a request [R8.3]", async () => {
  const manager = await asUser("priya.raman@leavesync.example");
  const queue = await (await manager.get("/api/approvals")).json();
  expect(queue.pending.length).toBeGreaterThan(0);
  const employee = await asUser("aisha.khan@leavesync.example");
  const response = await employee.post("/api/approvals", {
    data: { id: queue.pending[0].id, decision: "decline", note: "Not allowed" },
  });
  expect(response.status()).toBe(403);
  await employee.dispose();
  await manager.dispose();
});

test("a manager cannot decide requests from another manager's team [R8.1]", async () => {
  const priya = await asUser("priya.raman@leavesync.example");
  const queue = await (await priya.get("/api/approvals")).json();
  expect(queue.pending.length).toBeGreaterThan(0);
  const daniel = await asUser("daniel.okafor@leavesync.example");
  const response = await daniel.post("/api/approvals", {
    data: { id: queue.pending[0].id, decision: "decline", note: "Not my team" },
  });
  expect(response.status()).toBe(403);
  await daniel.dispose();
  await priya.dispose();
});

test("two simultaneous decisions on one request: only one succeeds [R8.4]", async () => {
  const manager = await asUser("priya.raman@leavesync.example");
  const queue = await (await manager.get("/api/approvals")).json();
  expect(queue.pending.length).toBeGreaterThan(0);
  const id = queue.pending[0].id;
  const [first, second] = await Promise.all([
    manager.post("/api/approvals", { data: { id, decision: "decline", note: "Concurrent check" } }),
    manager.post("/api/approvals", { data: { id, decision: "decline", note: "Concurrent check" } }),
  ]);
  expect([first.status(), second.status()].sort()).toEqual([200, 409]);
  await manager.dispose();
});
