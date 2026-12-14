import path from "node:path";
import { readJson, writeJson } from "./io.js";
import { checkOneCandidate } from "./checker.js";
import { tryFetchProxyipSource, loadProxySources } from "./proxyip-source.js";

export class BackgroundScanner {
  constructor(config) {
    this.config = config;
    this.resultsFile = path.join(config.dataDir, "results.json");
    this.stateFile = path.join(config.dataDir, "scanner_state.json");
    
    this.isRunning = false;
    this.isPaused = false;
    this.pool = [];
    this.currentIndex = 0;
    this.results = [];
    
    this.intervalMs = 2000; // 2 seconds between checks to respect rate limits
  }
  
  async start() {
    if (this.isRunning) return;
    this.isRunning = true;
    
    // Load existing results
    this.results = await readJson(this.resultsFile, []);
    
    // Load state
    const state = await readJson(this.stateFile, { currentIndex: 0 });
    this.currentIndex = state.currentIndex || 0;
    
    // Load pool (force all)
    console.log(`[Scanner] Loading full pool...`);
    try {
      this.pool = await this.buildPool();
      console.log(`[Scanner] Loaded ${this.pool.length} candidates (${countProxyList(this.pool)} proxy-list, ${countAllJson(this.pool)} all.json).`);
    } catch (e) {
      console.error(`[Scanner] Failed to load pool on startup:`, e.message);
      this.pool = [];
    }
    
    if (this.pool.length > 0 && this.currentIndex >= this.pool.length) {
      this.currentIndex = 0;
      this.isPaused = false;
      console.log(`[Scanner] Pool refreshed, resetting index to 0.`);
    }

    if (this.pool.length > 0) {
      const poolSet = new Set(this.pool);
      const before = this.results.length;
      this.results = this.results.filter((r) => poolSet.has(r.proxyip));
      if (this.results.length !== before) {
        console.log(`[Scanner] Pruned ${before - this.results.length} stale results not in current pool.`);
        await writeJson(this.resultsFile, this.results);
      }
    }

    this.loop();
  }

  async buildPool(noCache = false) {
    const proxyEntries = await loadProxySources(this.config, { noCache });
    const proxyList = proxyEntries.map((entry) => `${entry.ip}:${entry.port}`);
    const allJson = await tryFetchProxyipSource(this.config, null, true);
    return [...proxyList, ...allJson];
  }
  
  async loop() {
    const batchSize = 24;
    let consecutiveErrors = 0;
    while (this.isRunning) {
      try {
        if (this.isPaused || this.pool.length === 0) {
          await new Promise(r => setTimeout(r, 1000));
          consecutiveErrors = 0;
          continue;
        }
        
        if (this.currentIndex >= this.pool.length) {
          // Pool exhausted, wait a bit and restart or just wait for refresh
          console.log(`[Scanner] Reached end of pool (${this.pool.length}). Pausing until refresh.`);
          this.isPaused = true;
          consecutiveErrors = 0;
          continue;
        }
        
        const batch = this.pool.slice(this.currentIndex, this.currentIndex + batchSize);
        const batchPromise = Promise.all(
          batch.map(proxyip => checkOneCandidate(this.config, proxyip, { appCheck: false }))
        );
        let timerHandle;
        const timeoutPromise = new Promise((resolve) => {
          timerHandle = setTimeout(() => resolve(null), 40000);
        });
        let results = await Promise.race([batchPromise, timeoutPromise]);
        clearTimeout(timerHandle);
        if (!results) {
          console.warn(`[Scanner] Batch ${this.currentIndex} slow (>40s), waiting for checks to finish.`);
          results = await batchPromise;
        }
        
        let added = 0;
        for (const result of results) {
          // Keep results with a valid risk score, or with a confirmed usable protocol
          if (!result.riskError || result.proxyProtocol) {
            const existingIdx = this.results.findIndex(r => r.proxyip === result.proxyip);
            if (existingIdx !== -1) {
              this.results[existingIdx] = result;
            } else {
              this.results.push(result);
              added++;
            }
          }
        }
        
        this.currentIndex += batch.length;
        await writeJson(this.stateFile, { currentIndex: this.currentIndex });
        await writeJson(this.resultsFile, this.results);
        consecutiveErrors = 0;
        
        console.log(`[Scanner] Progress ${this.currentIndex}/${this.pool.length} (+${added} retained)`);
        await new Promise(r => setTimeout(r, 500));
      } catch (error) {
        consecutiveErrors++;
        console.error(`[Scanner] Batch error ${consecutiveErrors}x: ${error.message}`);
        if (consecutiveErrors >= 10) {
          console.error(`[Scanner] Skipping batch to recover loop.`);
          this.currentIndex += 1;
          consecutiveErrors = 0;
        }
        await new Promise(r => setTimeout(r, 1000));
      }
    }
  }
  
  stop() {
    this.isRunning = false;
  }
  
  pause() {
    this.isPaused = true;
  }
  
  resume() {
    this.isPaused = false;
  }
  
  getStatus() {
    return {
      running: this.isRunning,
      paused: this.isPaused,
      poolSize: this.pool.length,
      currentIndex: this.currentIndex,
      resultsCount: this.results.length
    };
  }
  
  async forceRefreshPool() {
    this.pool = await this.buildPool(true);
    this.currentIndex = 0;
    this.results = [];
    this.isPaused = false;
    await writeJson(this.stateFile, { currentIndex: this.currentIndex });
    await writeJson(this.resultsFile, this.results);
    console.log(`[Scanner] Pool refreshed and results cleared. New size: ${this.pool.length}`);
  }
}

function countProxyList(pool) {
  return pool.filter((item) => /^[^:]+:\d+$/.test(item)).length;
}

function countAllJson(pool) {
  return pool.length - countProxyList(pool);
}
