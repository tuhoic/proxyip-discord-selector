# 2. In-Memory Candidate Pool Management

Date: 2026-07-09

## Status

Accepted

## Context

During a dynamic "Streaming Pipeline" run, the `checker.js` needs a continuous supply of untested PROXYIP candidates to test against the user's strict criteria (e.g., 20 Residential IPs). We must decide how to feed these candidates to the concurrent checker.

## Decision

We will load the entire filtered candidate list into memory upfront (**Option A**).
When the user clicks "Check", `proxyip-source.js` will read the cached `all.json` (which contains thousands of IPs), filter it immediately by the requested Target Countries, and return this potentially large array (e.g., 1000~5000 strings) to `checker.js`.
`checker.js` will then consume this in-memory array using an async generator or a pointer, spinning up tests concurrently until the stream naturally halts (timeout, quantity met, or array exhausted).

## Consequences

- **Positive**: Extremely simple architecture. Avoids writing complex asynchronous pagination or producer/consumer queues.
- **Positive**: Blazing fast candidate dispensing to the checker.
- **Neutral**: Slightly higher memory usage per request (a few MBs for the array of IP strings), which is completely negligible for a local Node.js process.
