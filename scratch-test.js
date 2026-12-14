import { loadConfig } from "./src/config.js";

function extractIpAddress(candidate) {
  let host = candidate.trim();
  if (host.startsWith("[")) {
    const end = host.indexOf("]");
    if (end !== -1) {
      return host.slice(1, end);
    }
  }
  const parts = host.split(":");
  if (parts.length === 2) {
    const port = Number(parts[1]);
    if (Number.isInteger(port) && port >= 0 && port <= 65535) {
      return parts[0];
    }
  }
  return host;
}

const candidate = "2407:3640:2273:6215::1";
const target = extractIpAddress(candidate);

try {
  console.log("Requesting target:", target);
  const response = await fetch(`https://api.ipapi.is/?q=${encodeURIComponent(target)}`);
  const data = await response.json();
  console.log("Result:", JSON.stringify(data, null, 2));
} catch (err) {
  console.error("Error:", err.message);
}
