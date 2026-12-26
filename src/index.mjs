export class CircuitOpenError extends Error {
  constructor(name) {
    super(`Circuit breaker '${name}' is OPEN`);
    this.name = "CircuitOpenError";
  }
}

/**
 * Distributed resilience circuit breaker supporting CLOSED, OPEN, and HALF_OPEN states.
 */
export class CircuitBreaker {
  constructor({
    name = "default",
    failureThreshold = 3,
    cooldownMs = 5000,
    halfOpenMaxCalls = 2,
    clock = () => Date.now(),
    onStateChange = null,
  } = {}) {
    if (!Number.isInteger(failureThreshold) || failureThreshold < 1) {
      throw new RangeError("failureThreshold must be a positive integer");
    }
    if (!Number.isFinite(cooldownMs) || cooldownMs < 0) {
      throw new RangeError("cooldownMs must be a non-negative number");
    }
    if (!Number.isInteger(halfOpenMaxCalls) || halfOpenMaxCalls < 1) {
      throw new RangeError("halfOpenMaxCalls must be a positive integer");
    }

    this.name = name;
    this.failureThreshold = failureThreshold;
    this.cooldownMs = cooldownMs;
    this.halfOpenMaxCalls = halfOpenMaxCalls;
    this.clock = clock;
    this.onStateChange = typeof onStateChange === "function" ? onStateChange : null;

    this.state = "CLOSED";
    this.consecutiveFailures = 0;
    this.openedAt = 0;
    this.halfOpenSuccesses = 0;
    this.halfOpenInFlight = 0;
    this.metrics = { total: 0, successes: 0, failures: 0, rejected: 0 };
  }

  #setState(nextState) {
    if (this.state !== nextState) {
      const prev = this.state;
      this.state = nextState;
      if (this.onStateChange) {
        this.onStateChange({ name: this.name, from: prev, to: nextState });
      }
    }
  }

  #refreshState() {
    if (this.state === "OPEN" && this.clock() - this.openedAt >= this.cooldownMs) {
      this.#setState("HALF_OPEN");
      this.halfOpenSuccesses = 0;
      this.halfOpenInFlight = 0;
    }
  }

  reset() {
    this.#setState("CLOSED");
    this.consecutiveFailures = 0;
    this.openedAt = 0;
    this.halfOpenSuccesses = 0;
    this.halfOpenInFlight = 0;
  }

  trip() {
    this.#setState("OPEN");
    this.openedAt = this.clock();
    this.halfOpenSuccesses = 0;
    this.halfOpenInFlight = 0;
  }

  snapshot() {
    this.#refreshState();
    return {
      name: this.name,
      state: this.state,
      consecutiveFailures: this.consecutiveFailures,
      halfOpenInFlight: this.halfOpenInFlight,
      metrics: { ...this.metrics },
    };
  }

  async execute(fn, fallback = null) {
    this.#refreshState();
    this.metrics.total += 1;

    const halfOpenSaturated =
      this.state === "HALF_OPEN" &&
      this.halfOpenSuccesses + this.halfOpenInFlight >= this.halfOpenMaxCalls;

    if (this.state === "OPEN" || halfOpenSaturated) {
      this.metrics.rejected += 1;
      if (fallback) {
        return fallback();
      }
      throw new CircuitOpenError(this.name);
    }

    const enteredHalfOpen = this.state === "HALF_OPEN";
    if (enteredHalfOpen) {
      this.halfOpenInFlight += 1;
    }

    try {
      const result = await fn();
      this.metrics.successes += 1;
      if (this.state === "HALF_OPEN") {
        this.halfOpenSuccesses += 1;
        if (this.halfOpenSuccesses >= this.halfOpenMaxCalls) {
          this.#setState("CLOSED");
          this.consecutiveFailures = 0;
        }
      } else {
        this.consecutiveFailures = 0;
      }
      return result;
    } catch (error) {
      this.metrics.failures += 1;
      this.consecutiveFailures += 1;
      if (this.state === "HALF_OPEN" || this.consecutiveFailures >= this.failureThreshold) {
        this.#setState("OPEN");
        this.openedAt = this.clock();
      }
      if (fallback) {
        return fallback(error);
      }
      throw error;
    } finally {
      if (enteredHalfOpen && this.halfOpenInFlight > 0) {
        this.halfOpenInFlight -= 1;
      }
    }
  }
}
