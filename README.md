# ProxyIP Discord Selector

Local tool for collecting PROXYIP candidates from the same source used by EdgeTunnel, checking risk intelligence, and testing whether Discord can really be used through an isolated Docker mihomo path.

## Setup

```bash
cp .env.example .env
npm install
```

Edit `.env` and set `EDGETUNNEL_BASE_URL` to your own EdgeTunnel Pages/Workers URL. The default target countries are Japan, Singapore, and Taiwan:

```env
TARGET_COUNTRIES=Japan,Singapore,Taiwan
```

## Commands

```bash
npm run fetch
npm run check:candidates
npm run check:real-path
npm test
npm run serve
```

`fetch` uses the same PROXYIP source as the EdgeTunnel "获取更多 PROXYIP" frontend flow. It first tries `PROXYIP_SOURCE_URL` directly, then falls back to the authenticated EdgeTunnel `/admin/getADDAPI` path. It does not open a browser window.

`check:candidates` enriches candidates with `ipapi.is` risk/location data and Discord reachability checks, then writes `data/results.json`.

`check:real-path` starts an isolated Docker mihomo instance, rewrites the subscription locally with each candidate PROXYIP, chooses a low-latency node, checks the real exit IP/risk and Discord through that path, then writes `data/real-path-results.json`. It does not modify your desktop Clash Verge or system proxy.

`serve` starts a local web UI at `http://127.0.0.1:8787`. The page lets you select target countries and shows each candidate's node type, such as `datacenter`, `proxy`, `vpn`, `tor`, `mobile`, or `unknown`. It also shows the risk rating in the same style as the reference IP detail view, for example `9.05% 轻微风险`.

## Discord app usability

For `discord_app_usable`, the tool uses an isolated Playwright browser profile at `DISCORD_BROWSER_PROFILE`. The first time, run the browser check and log in manually. The tool never reads your daily browser cookies or exports Discord tokens.

Because a PROXYIP is not itself an HTTP/SOCKS proxy, fully automated candidate-by-candidate Discord app testing requires a local proxy client that can route through the candidate. If you already have one, set `DISCORD_BROWSER_PROXY` and optionally `CANDIDATE_PROXY_COMMAND`.
