# Real-Path PROXYIP Check Plan

## Goal

Test each PROXYIP through the same kind of Clash path the user actually uses, without touching the user's desktop Clash Verge.

## Non-Goals

- Do not modify the preferred subscription generator.
- Do not modify the user's desktop Clash Verge state.
- Do not change the user's system proxy.
- Do not require a fixed country filter.

## Flow

1. Start an isolated Docker mihomo container.
2. For each candidate PROXYIP:
   - Fetch `SUBSCRIPTION_URL`.
   - Rewrite path-level `proxyip=` values only in the Docker-local mihomo config.
   - Run delay checks for nodes from the subscription.
   - Pick the lowest-latency available node.
   - Route checks through Docker mihomo's local HTTP proxy.
   - Check real exit IP and risk.
   - Check Discord through the real path.
   - Optionally run a lightweight download speed test.

## Config

```env
SUBSCRIPTION_URL=https://tuhoic.pages.dev/sub?token=...
REAL_PATH_NODE_LIMIT=10
REAL_PATH_MAX_CANDIDATES=3
REAL_PATH_DELAY_URL=https://www.gstatic.com/generate_204
REAL_PATH_PROXY_PORT=17897
REAL_PATH_CONTROLLER_PORT=19097
REAL_PATH_SPEEDTEST_URL=https://speed.cloudflare.com/__down?bytes=10000000
```

## Result Fields

- `proxyip`
- `bestNode`
- `clashLatencyMs`
- `realExitIp`
- `realExitRiskScore`
- `realExitRiskRating`
- `realExitNodeType`
- `discordRealPathUsable`
- `downloadMbps`
- `checkedAt`

## Simplest Useful Ranking

1. `discordRealPathUsable=true`
2. lower `realExitRiskScore`
3. acceptable `realExitNodeType`
4. lower `clashLatencyMs`
5. higher `downloadMbps`
