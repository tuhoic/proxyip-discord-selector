import { execFile } from "node:child_process";
import { promisify } from "node:util";
import https from "node:https";

const execFileAsync = promisify(execFile);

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

export async function checkDiscordReachability(proxyip) {
  return new Promise((resolve) => {
    const started = Date.now();
    const target = extractIpAddress(proxyip);
    const req = https.request({
      hostname: target,
      port: 443,
      path: '/cdn-cgi/trace',
      headers: { Host: 'discord.com' },
      servername: 'discord.com',
      method: 'GET',
      timeout: 10000
    }, (res) => {
      resolve({
        ok: res.statusCode === 200,
        status: res.statusCode,
        latencyMs: Date.now() - started
      });
    });
    req.on('error', (e) => {
      resolve({ ok: false, status: 0, latencyMs: Date.now() - started, error: e.message });
    });
    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, status: 0, latencyMs: Date.now() - started, error: 'timeout' });
    });
    req.end();
  });
}

export async function checkDiscordAppUsability(config, candidate) {
  if (!config.discordServerUrl) {
    return { ok: null, reason: "DISCORD_SERVER_URL is not configured" };
  }
  if (config.candidateProxyCommand) {
    await runCandidateProxyCommand(config.candidateProxyCommand, candidate);
  }

  const { chromium } = await import("playwright");
  const launchOptions = {};
  if (config.discordBrowserProxy) {
    launchOptions.proxy = { server: config.discordBrowserProxy };
  }
  const context = await chromium.launchPersistentContext(config.discordBrowserProfile, {
    ...launchOptions,
    headless: false
  });
  const page = await context.newPage();
  const started = Date.now();
  try {
    await page.goto(config.discordServerUrl, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForSelector('[data-list-id="channels"], [aria-label*="Channels"], [aria-label*="频道"]', {
      timeout: 90000
    });
    const channelCount = await page
      .locator('[data-list-id="channels"] a, [aria-label*="Channels"] a, [aria-label*="频道"] a')
      .count();
    await context.close();
    return { ok: channelCount > 0, channelCount, latencyMs: Date.now() - started };
  } catch (error) {
    await context.close();
    return { ok: false, error: error.message, latencyMs: Date.now() - started };
  }
}

async function runCandidateProxyCommand(template, candidate) {
  const command = template.replaceAll("{proxyip}", candidate);
  const [file, ...args] = command.match(/(?:[^\s"]+|"[^"]*")+/g).map((part) => part.replace(/^"|"$/g, ""));
  await execFileAsync(file, args, { timeout: 30000 });
}

async function fetchWithTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal, redirect: "manual" });
  } finally {
    clearTimeout(timeout);
  }
}
