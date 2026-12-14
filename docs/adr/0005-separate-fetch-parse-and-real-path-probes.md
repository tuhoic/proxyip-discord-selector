# ADR 0005: Separate Fetching, Parsing, Real-Path Orchestration, and Probes

## Status

Accepted.

## Context

The tool has two workflows that change for different reasons:

- PROXYIP acquisition: fetch candidate data from the configured public source or the authenticated EdgeTunnel `/admin/getADDAPI` fallback.
- PROXYIP parsing: normalize source-specific JSON and EdgeTunnel fallback output into candidate IP/domain records.
- Real-path orchestration: rewrite a subscription locally, start Docker mihomo, select a low-latency proxy, and collect results.
- Real-path probes: ask the selected mihomo path for exit IP, risk, Discord status, and download speed.

Keeping these responsibilities in one or two files made changes risky. For example, adding a new parser should not require editing Docker lifecycle code, and changing the speed probe should not touch subscription rewriting.

## Decision

Split the implementation into narrow modules:

- `proxyip-source.js` owns source fetching and EdgeTunnel authentication flow.
- `proxyip-parsers.js` owns pure parsing and target-country filtering helpers.
- `mihomo.js` owns mihomo config rewriting and controller interactions.
- `docker-mihomo.js` owns Docker container lifecycle for isolated mihomo checks.
- `real-path-probes.js` owns HTTP probes that run through the isolated mihomo proxy.
- `real-path.js` remains the orchestration layer that composes those pieces.

## Consequences

Tests can cover parsers and probe normalization without starting Docker or touching the network. The real-path flow remains easy to read because operational steps stay in one place while details live in focused modules. The tradeoff is a few more files, but each file now has a clearer reason to change.
