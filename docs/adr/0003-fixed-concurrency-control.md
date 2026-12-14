# 3. Fixed Concurrency Limit for Node Scanning

Date: 2026-07-09

## Status

Accepted

## Context

The Streaming Pipeline requires making thousands of potential requests to the candidate proxy IPs and the `ipapi.is` service to evaluate node risk and characteristics. However, external APIs (like `ipapi.is`) have strict rate limits. If we send hundreds of asynchronous requests simultaneously, we will trigger HTTP 429 errors or even get permanently banned.

## Decision

We will implement a fixed concurrency limit (e.g., 5-10 concurrent workers) for the checking phase.
As soon as one candidate completes its pipeline (either passing or failing the conditions), the next candidate in the pool immediately takes its slot.

## Consequences

- **Positive**: Extremely safe. Prevents rate limiting and avoids overwhelming the local network or external APIs.
- **Positive**: Implementation is straightforward using a simple worker pool or a `p-limit` style queue.
- **Negative**: Slower overall throughput compared to adaptive rate limiting, especially if one candidate request hangs until a timeout occurs (though this is mitigated by keeping timeouts relatively short).
