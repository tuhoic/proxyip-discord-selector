# Use a configured EdgeTunnel deployment

The tool gets PROXYIP candidates through the same request path used by the EdgeTunnel frontend's "get more PROXYIP" feature. We configure this with `EDGETUNNEL_BASE_URL` instead of hard-coding a public site, because each deployment can have different tokens, environment variables, PROXYIP sources, and frontend behavior.
