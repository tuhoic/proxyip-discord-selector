# Use the stable subscription as real-path input

Real-path checks consume the user's long-lived EdgeTunnel subscription URL as a fixed input. The tool rewrites the subscription only inside the isolated Docker mihomo config by replacing path-level `proxyip=` values for each candidate, and leaves the user's preferred subscription generator, EdgeTunnel saved config, desktop Clash Verge, and system proxy unchanged.
