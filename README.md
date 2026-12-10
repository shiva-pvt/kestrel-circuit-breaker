# Kestrel Circuit Breaker

<p align="left">
  <img src="https://img.shields.io/badge/Domain-Distributed_Resilience-38BDF8?style=flat-square" alt="Resilience"/>
  <img src="https://img.shields.io/badge/Node.js-20%2B_ESM-339933?style=flat-square" alt="Node.js"/>
  <img src="https://img.shields.io/badge/License-MIT-10B981?style=flat-square" alt="MIT"/>
</p>

**Kestrel** prevents cascading microservice outages using a deterministic `CLOSED -> OPEN -> HALF_OPEN` circuit breaker with configurable cooldowns, probe quotas, and graceful fallbacks.

```mermaid
stateDiagram-v2
  [*] --> CLOSED
  CLOSED --> OPEN: consecutiveFailures >= threshold
  OPEN --> HALF_OPEN: cooldown elapsed
  HALF_OPEN --> CLOSED: halfOpenSuccesses >= maxCalls
  HALF_OPEN --> OPEN: probe fails
```

## Quickstart

```bash
npm test
```
