import test from "node:test";
import assert from "node:assert/strict";

const API_BASE = process.env.API_BASE || "http://127.0.0.1:8000";

test("GET /health.php returns ok and db: true", async () => {
  const res = await fetch(`${API_BASE}/health.php`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.db, true);
});

test("POST /auth.php?action=admin-login authenticates seeded super admin", async () => {
  const res = await fetch(`${API_BASE}/auth.php?action=admin-login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "admin", password: "admin12345" }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.user.role, "super");
});

test("POST /sync.php handles empty batch gracefully", async () => {
  const res = await fetch(`${API_BASE}/sync.php`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ batch: [] }),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.deepEqual(body.syncedIds, []);
});

test("GET /leaderboard.php returns valid JSON structure", async () => {
  const res = await fetch(`${API_BASE}/leaderboard.php`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.ok(Array.isArray(body.leaderboard));
});
