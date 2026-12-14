# 1. Use Server-Sent Events (SSE) for Streaming Pipeline

Date: 2026-07-09

## Status

Accepted

## Context

The system is transitioning from a static batch check (fetch 50 -> check 50 -> return all) to a dynamic, multi-condition "Streaming Pipeline" (fetch endlessly -> check concurrently -> filter -> return when target quantity or timeout is reached). 
This process can take up to 60 seconds (or more if conditions are extremely strict). If we use a standard HTTP POST with a single JSON response, the frontend will freeze for a minute, offering no feedback to the user and risking a browser connection timeout.

## Decision

We will use Server-Sent Events (SSE) to deliver results from the backend to the frontend.
The frontend will initiate an `EventSource` (or a chunked fetch reader) to `POST /api/check`. 
*Note: standard `EventSource` doesn't support POST bodies, so we will use the fetch API with `body.getReader()` to consume the chunked SSE stream.*

As soon as `checker.js` validates an IP that matches the user's strict criteria, the backend pushes an event payload for that single node. The frontend appends it to the table instantly.

## Consequences

- **Positive:** Excellent user experience. The user sees progress and results stream in in real-time.
- **Positive:** Bypasses proxy timeout limitations for long-polling requests.
- **Negative:** Requires refactoring the `/api/check` route in `server.js` to flush headers `Transfer-Encoding: chunked` and write string chunks, abandoning the simple `response.end(JSON.stringify(body))`.
- **Negative:** Requires replacing the simple `await fetch().json()` in `web-ui.js` with a ReadableStream consumer.
