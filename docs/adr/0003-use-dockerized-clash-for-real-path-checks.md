# Use dockerized Clash for real-path checks

Real-path PROXYIP checks run in an isolated Docker container with its own mihomo/Clash config and controller instead of modifying the user's desktop Clash Verge. This keeps normal browsing and the user's current proxy selection untouched while allowing the tool to update EdgeTunnel PROXYIP, refresh a subscription, select a test node, and measure Discord usability through the same kind of Clash path the user would actually use.
