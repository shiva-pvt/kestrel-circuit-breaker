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

test("CircuitBreaker caps concurrent HALF_OPEN probes, reopens on failure, and supports reset/snapshot", async () => {
  let now = 5000;
  const breaker = new CircuitBreaker({
    name: "inventory-rpc",
    failureThreshold: 1,
    cooldownMs: 200,
    halfOpenMaxCalls: 1,
    clock: () => now,
  });

  await assert.rejects(() => breaker.execute(async () => { throw new Error("down"); }));
  assert.equal(breaker.snapshot().state, "OPEN");

  now = 5200;
  let releaseProbe;
  const inflight = breaker.execute(
    () => new Promise((resolve) => { releaseProbe = resolve; })
  );

  await assert.rejects(() => breaker.execute(async () => "overflow"), CircuitOpenError);
  assert.equal(breaker.snapshot().metrics.rejected, 1);

  releaseProbe("recovered");
  assert.equal(await inflight, "recovered");
  assert.equal(breaker.snapshot().state, "CLOSED");

  // Reopen via failure and test manual reset()
  await assert.rejects(() => breaker.execute(async () => { throw new Error("boom"); }));
  assert.equal(breaker.state, "OPEN");
  breaker.reset();
  assert.equal(breaker.snapshot().state, "CLOSED");
  assert.equal(await breaker.execute(async () => "ok-after-reset"), "ok-after-reset");
});

test("CircuitBreaker validates constructor bounds", () => {
  assert.throws(() => new CircuitBreaker({ failureThreshold: 0 }), RangeError);
  assert.throws(() => new CircuitBreaker({ cooldownMs: -1 }), RangeError);
  assert.throws(() => new CircuitBreaker({ halfOpenMaxCalls: 0 }), RangeError);
});

test("CircuitBreaker emits onStateChange transitions", async () => {
  let now = 0;
  const events = [];
  const breaker = new CircuitBreaker({
    name: "auth-svc",
    failureThreshold: 1,
    cooldownMs: 100,
    halfOpenMaxCalls: 1,
    clock: () => now,
    onStateChange: (ev) => events.push(`${ev.from}->${ev.to}`),
  });

  await assert.rejects(() => breaker.execute(async () => { throw new Error("fail"); }));
  now = 150;
  await breaker.execute(async () => "ok");
  assert.deepEqual(events, ["CLOSED->OPEN", "OPEN->HALF_OPEN", "HALF_OPEN->CLOSED"]);

  breaker.trip();
  assert.equal(breaker.snapshot().state, "OPEN");
  await assert.rejects(() => breaker.execute(async () => "blocked"), CircuitOpenError);
});
