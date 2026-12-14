# Ubiquitous Language / Domain Glossary

- **Streaming Pipeline**: The continuous process of fetching, checking, and filtering candidate ProxyIPs concurrently, pushing valid results to the frontend via SSE as soon as they pass the criteria, until a termination condition (timeout, target quantity, or pool exhaustion) is met.
- **Server-Sent Events (SSE)**: The real-time, one-way event stream protocol used to deliver valid nodes to the UI dynamically during a pipeline scan.
