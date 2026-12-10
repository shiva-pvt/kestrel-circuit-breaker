import test from "node:test";
import assert from "node:assert/strict";
import { CircuitBreaker, CircuitOpenError } from "../src/index.mjs";

test("CircuitBreaker opens after threshold failures, serves fallback, and recovers via HALF_OPEN", async () => {
  let now = 1000;
  const breaker = new CircuitBreaker({
    name: "payments-upstream",
    failureThreshold: 2,
    cooldownMs: 500,
    halfOpenMaxCalls: 2,
    clock: () => now,
  });

  await assert.rejects(() => breaker.execute(async () => { throw new Error("timeout"); }));
  await assert.rejects(() => breaker.execute(async () => { throw new Error("timeout"); }));
  assert.equal(breaker.state, "OPEN");

  await assert.rejects(() => breaker.execute(async () => "ok"), CircuitOpenError);
  const fb = await breaker.execute(async () => "ok", () => "cached-fallback");
  assert.equal(fb, "cached-fallback");

  now = 1600;
  assert.equal(await breaker.execute(async () => "probe-1"), "probe-1");
  assert.equal(breaker.state, "HALF_OPEN");
  assert.equal(await breaker.execute(async () => "probe-2"), "probe-2");
  assert.equal(breaker.state, "CLOSED");
});
