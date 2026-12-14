const statusMsg = document.querySelector("#status");
const rowsContainer = document.querySelector("#rows");
const countryContainer = document.querySelector("#countryContainer");

window.onerror = function(msg, src, lineno, colno, error) {
  if (statusMsg) {
    statusMsg.innerHTML = `<span style="color: #f43f5e">JS Error: ${msg} (Line ${lineno})</span>`;
    statusMsg.className = "status-msg bad";
  }
};
window.addEventListener("unhandledrejection", function(e) {
  if (statusMsg) {
    statusMsg.innerHTML = `<span style="color: #f43f5e">Promise Error: ${e.reason && e.reason.message || e.reason}</span>`;
    statusMsg.className = "status-msg bad";
  }
});

let loadedCountries = [];
let allCountries = [];
let allResults = [];
let currentSort = { key: '', order: 'asc' };
const PAGE_SIZE = 50;
let currentPage = 1;
let totalItems = 0;
let totalPages = 1;
let realPathMap = new Map();
const selectedItems = new Map();

const COUNTRY_ALIASES = new Map([
  ["japan", "jp"],
  ["singapore", "sg"],
  ["taiwan", "tw"]
]);

function countryCodeByName() {
  const map = new Map();
  for (const c of allCountries) {
    if (c && c.name && c.code) map.set(c.name.toLowerCase(), c.code.toLowerCase());
  }
  return map;
}

function countryMatches(target, country, countryCode) {
  const t = String(target || '').toLowerCase();
  const c = String(country || '').toLowerCase();
  const cc = String(countryCode || '').toLowerCase();
  const code = countryCodeByName().get(t) || COUNTRY_ALIASES.get(t);
  if (code && cc === code) return true;
  if (c === t) return true;
  const stripThe = (s) => s.replace(/^the\s+/, '').trim();
  if (stripThe(c) === stripThe(t)) return true;
  if (COUNTRY_ALIASES.get(t) === c || COUNTRY_ALIASES.get(t) === cc) return true;
  return false;
}

async function init() {
  try {
    const saved = localStorage.getItem("selected_countries");
    if (saved) loadedCountries = JSON.parse(saved);
  } catch(e) {}
  
  
  if (!Array.isArray(loadedCountries)) {
    loadedCountries = ["Japan", "Singapore", "Taiwan", "United States", "Hong Kong", "South Korea", "United Kingdom"];
  }
  
  initCountries();
  loadStats();
  loadRealPath();
  loadResults();
    
  setInterval(pollScannerStatus, 2000);
  pollScannerStatus();
}

async function initCountries() {
  try {
    const res = await fetch("/api/countries");
    const data = await res.json();
    if (data.countries && data.countries.length > 0) {
      allCountries = data.countries;
    }
  } catch (err) {
    console.error("Failed to fetch countries", err);
  }
  renderCountries();
}

window.toggleCountry = function(c) {
  if (loadedCountries.includes(c)) {
    loadedCountries = loadedCountries.filter(x => x !== c);
  } else {
    loadedCountries.push(c);
  }
  localStorage.setItem("selected_countries", JSON.stringify(loadedCountries));
  renderCountries();
  resetPage();
  loadResults();
};

window.filterCountries = function(query) {
  const q = query.toLowerCase();
  document.querySelectorAll('.unselected-country').forEach(label => {
    const name = label.getAttribute('data-name').toLowerCase();
    label.style.display = name.includes(q) ? 'inline-flex' : 'none';
  });
};

window.setProxyip = async function(ip, btn) {
  const originalHtml = btn.innerHTML;
  btn.innerHTML = '<span class="spinner" style="width:12px;height:12px;border-width:2px;margin-right:4px;"></span> 设置中...';
  btn.disabled = true;
  try {
    const res = await fetch("/api/set-proxyip", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ proxyip: ip })
    });
    const data = await res.json();
    if (data.error) throw new Error(data.error);
    
    if (data.warning) {
      alert(data.warning);
    }
    
    btn.innerHTML = '✅ 已生效';
    btn.style.background = '#10b981';
    btn.style.color = '#fff';
    setTimeout(() => { btn.innerHTML = originalHtml; btn.style = ''; btn.disabled = false; }, 3000);
  } catch (err) {
    console.error(err);
    alert("设置失败: " + err.message);
    btn.innerHTML = '❌ 失败';
    btn.style.background = '#f43f5e';
    setTimeout(() => { btn.innerHTML = originalHtml; btn.style = ''; btn.disabled = false; }, 3000);
  }
};

function renderCountries() {
  const list = allCountries.length > 0 ? allCountries.map(c => c.name) : ["Japan", "Singapore", "Taiwan", "United States", "Hong Kong", "South Korea", "United Kingdom"];
  
  // Sort alphabetically
  list.sort((a,b) => a.localeCompare(b));
  
  let html = `<div style="display: flex; gap: 12px; flex-wrap: wrap; margin-bottom: 12px;">`;
  
  const isGlobal = Array.isArray(loadedCountries) && loadedCountries.includes("GLOBAL_RANDOM");
  
  // Global Random toggle
  html += `
    <label class="country-label" style="background: ${isGlobal ? 'rgba(16, 185, 129, 0.15)' : 'rgba(255,255,255,0.03)'}; border-color: ${isGlobal ? '#10b981' : 'var(--border)'}; color: ${isGlobal ? '#34d399' : ''}">
      <input type="checkbox" style="display:none;" onchange="toggleCountry('GLOBAL_RANDOM')" ${isGlobal ? 'checked' : ''}>
      🌍 全球随机拉取
    </label>
  `;

  if (Array.isArray(loadedCountries)) {
    for (const c of loadedCountries) {
      if (c === "GLOBAL_RANDOM") continue;
      html += `
        <label class="country-label" style="background: rgba(245, 158, 11, 0.15); border-color: #f59e0b; color: #fbbf24;">
          <input type="checkbox" style="display:none;" onchange="toggleCountry('${c}')" checked>
          ${c} <span style="font-size:0.8rem; margin-left:4px;">✖</span>
        </label>
      `;
    }
  }
  
  html += `
    <button type="button" class="secondary-btn" style="padding: 6px 12px; font-size: 0.85rem;" onclick="const e=document.getElementById('otherCountries'); e.style.display = e.style.display==='none' ? 'block' : 'none';">➕ 添加国家 ▾</button>
  </div>`;
  
  html += `<div id="otherCountries" style="display: none; border-top: 1px solid rgba(255,255,255,0.05); padding-top: 12px;">
    <input type="text" placeholder="🔍 搜索国家..." oninput="filterCountries(this.value)" style="width: 100%; max-width: 300px; padding: 8px 12px; border-radius: 8px; border: 1px solid var(--border); background: rgba(0,0,0,0.2); color: #fff; margin-bottom: 12px; outline: none;">
    <div style="display: flex; gap: 12px; flex-wrap: wrap; max-height: 250px; overflow-y: auto;">
  `;
  
  for (const c of list) {
    if (loadedCountries.includes(c)) continue;
    html += `
      <label class="country-label unselected-country" data-name="${escapeHtml(c)}">
        <input type="checkbox" style="display:none;" onchange="toggleCountry('${escapeHtml(c)}')">
        ${escapeHtml(c)}
      </label>
    `;
  }
  html += `</div></div>`;
  countryContainer.style.display = 'block';
  countryContainer.innerHTML = html;
}

let currentCheckAbortController = null;

document.querySelector("#refreshAll").onclick = async () => {
  showSpinner("正在强制刷新上游源并重置后台巡检进度...");
  try {
    const response = await fetch("/api/refresh-all", { method: "POST" });
    const data = await response.json();
    if (data.success) {
      showStatus("✅ 上游数据刷新成功！正在重新加载...");
      setTimeout(() => window.location.reload(), 1500);
    } else {
      showStatus("❌ 刷新失败", true);
    }
  } catch (err) {
    showStatus("❌ 请求发生异常", true);
  }
};

document.querySelector("#pauseScanner").onclick = async () => {
  try {
    await fetch("/api/scanner/pause", { method: "POST" });
    pollScannerStatus();
  } catch(e) {}
};

document.querySelector("#resumeScanner").onclick = async () => {
  try {
    await fetch("/api/scanner/resume", { method: "POST" });
    pollScannerStatus();
  } catch(e) {}
};

async function loadResults() {
  const params = new URLSearchParams({
    page: String(currentPage),
    pageSize: String(PAGE_SIZE)
  });
  if (currentSort.key) {
    params.set("sort", currentSort.key);
    params.set("order", currentSort.order);
  }
  const q = document.getElementById("filterQuery").value.trim();
  if (q) params.set("q", q);
  const nodeType = document.getElementById("filterNodeType").value;
  if (nodeType !== "any") params.set("nodeType", nodeType);
  const protocol = document.getElementById("filterProxyProtocol").value;
  if (protocol !== "any") params.set("protocol", protocol);
  const maxRisk = document.getElementById("filterMaxRisk").value;
  if (maxRisk && maxRisk !== "100") params.set("maxRisk", maxRisk);
  if (loadedCountries.length > 0 && !loadedCountries.includes("GLOBAL_RANDOM")) {
    const codes = loadedCountries.map(c => {
      const found = allCountries.find(x => x.name.toLowerCase() === c.toLowerCase());
      return found ? found.code : c;
    });
    params.set("country", codes.join(","));
  }

  try {
    const res = await fetch(`/api/results?${params}`);
    const data = await res.json();
    allResults = data.results || [];
    totalItems = data.total || 0;
    totalPages = data.totalPages || 1;
    if (currentPage > totalPages) {
      currentPage = totalPages;
      return loadResults();
    }
    render();
  } catch (err) {
    showStatus("❌ 获取结果发生异常", true);
  }
}

async function loadStats() {
  try {
    const res = await fetch("/api/stats");
    const d = await res.json();
    const set = (id, value) => { const el = document.getElementById(id); if (el) el.textContent = value; };
    set("statAll", d.total);
    set("statUsable", d.usable);
    set("statGeoUnknown", d.geoUnknown);
    set("statRiskUnknown", d.riskUnknown);
    set("statRiskLow", d.riskLow);
    set("statRiskMed", d.riskMed);
    set("statRiskHigh", d.riskHigh);
    const pct = n => d.total ? (n / d.total * 100).toFixed(1) + '%' : '0%';
    const barLow = document.getElementById("barRiskLow");
    const barMed = document.getElementById("barRiskMed");
    const barHigh = document.getElementById("barRiskHigh");
    const barUnknown = document.getElementById("barRiskUnknown");
    if (barLow) { barLow.style.width = pct(d.riskLow); barMed.style.width = pct(d.riskMed); barHigh.style.width = pct(d.riskHigh); barUnknown.style.width = pct(d.riskUnknown); }
    const chips = document.getElementById("topCountries");
    if (chips) {
      chips.innerHTML = (d.topCountries || []).map(t =>
        `<span class="country-chip">${escapeHtml(t.name)}<span class="chip-count">${t.count}</span></span>`
      ).join('');
    }
  } catch (e) {}
}

async function loadRealPath() {
  try {
    const res = await fetch("/api/real-path");
    const d = await res.json();
    realPathMap = new Map((d.results || []).map(item => [String(item.proxyip), item]));
    render();
  } catch (e) {}
}

let debounceTimer = null;
function debouncedLoad() {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => loadResults(), 300);
}

window.fetchResults = loadResults;

async function pollScannerStatus() {
  try {
    const res = await fetch("/api/scanner/status");
    if (!res.ok) return;
    const status = await res.json();
    
    const badge = document.getElementById("scannerStatusBadge");
    const statTotal = document.getElementById("statTotalNodes");
    const statChecked = document.getElementById("statCheckedNodes");
    const statValid = document.getElementById("statValidNodes");
    const bar = document.getElementById("scannerProgressBar");
    const pauseBtn = document.getElementById("pauseScanner");
    const resumeBtn = document.getElementById("resumeScanner");
    
    if (status.poolSize === 0) {
      badge.textContent = "未启动";
      badge.className = "badge badge-bad";
      statTotal.textContent = "0";
      statChecked.textContent = "0";
      statValid.textContent = "0";
      bar.style.width = "0%";
      pauseBtn.style.display = "none";
      resumeBtn.style.display = "none";
      return;
    }
    
    statTotal.textContent = status.poolSize;
    statChecked.textContent = status.currentIndex;
    statValid.textContent = status.resultsCount;
    
    const percent = Math.min(100, Math.round((status.currentIndex / status.poolSize) * 1000) / 10);
    bar.style.width = percent + "%";
    
    if (status.paused) {
      badge.textContent = "⏸ 已暂停";
      badge.className = "badge badge-bad";
      pauseBtn.style.display = "none";
      resumeBtn.style.display = "inline-flex";
    } else {
      badge.textContent = "▶ 运行中";
      badge.className = "badge badge-ok";
      pauseBtn.style.display = "inline-flex";
      resumeBtn.style.display = "none";
    }
    
    // Auto-update table if new results arrived and we are on the first page
    if (status.resultsCount > totalItems && currentPage === 1) {
      loadResults().catch(()=>{});
      loadStats().catch(()=>{});
    }
    
  } catch (e) {
    // silently ignore polling errors
  }
}

function showSpinner(text) {
  statusMsg.innerHTML = `<span class="spinner"></span> <span>${text}</span>`;
  statusMsg.className = "status-msg";
}


function showStatus(text, isError = false) {
  statusMsg.textContent = text;
  statusMsg.className = "status-msg " + (isError ? "bad" : "ok");
}

function renderSkeletons(count) {
  let html = "";
  for (let i = 0; i < count; i++) {
    html += `
      <tr class="skeleton-row">
        <td><div class="skeleton-bar"></div></td>
        <td><div class="skeleton-bar" style="width: 70%"></div></td>
        <td><div class="skeleton-bar" style="width: 50%"></div></td>
        <td><div class="skeleton-bar" style="width: 90%"></div></td>
        <td><div class="skeleton-bar" style="width: 60%"></div></td>
        <td><div class="skeleton-bar" style="width: 40%"></div></td>
        <td><div class="skeleton-bar" style="width: 50%"></div></td>
        <td><div class="skeleton-bar" style="width: 30%"></div></td>
      </tr>
    `;
  }
  rowsContainer.innerHTML = html;
}

function render() {
  const results = allResults;
  
  if (results.length === 0) {
    rowsContainer.innerHTML = '<tr><td colspan="11" class="muted" style="text-align:center;">没有匹配的检测结果。请调整筛选条件。</td></tr>';
    renderPagination();
    updateBulkBar();
    return;
  }

  document.querySelectorAll('th.sortable').forEach(th => {
    th.classList.remove('sort-asc', 'sort-desc');
    const icon = th.querySelector('.sort-icon');
    if (icon) icon.textContent = '↕';
    if (currentSort.key && th.getAttribute('onclick').includes(currentSort.key)) {
      th.classList.add(currentSort.order === 'asc' ? 'sort-asc' : 'sort-desc');
      if (icon) icon.textContent = currentSort.order === 'asc' ? '▲' : '▼';
    }
  });
  
  rowsContainer.innerHTML = results.map(item => {
    const riskRating = formatRisk(item);
    
    const lowRiskBadge = item.lowRisk 
      ? '<span class="badge badge-ok">安全</span>' 
      : (item.riskScore == null
        ? '<span class="badge" style="background: rgba(98,114,164,0.15); color: #6272a4; border: 1px solid rgba(98,114,164,0.3);">未知</span>'
        : '<span class="badge badge-bad">高风险</span>');

    const ip = String(item.proxyip || '');
    const checked = selectedItems.has(ip) ? 'checked' : '';
    const rp = realPathMap.get(ip);
    const realPathCell = rp
      ? `<span title="${escapeHtml(rp.realExitIp || '')} ${escapeHtml(rp.realExitOrg || '')}" class="badge ${rp.discordRealPathUsable ? 'badge-ok' : 'badge-bad'}" style="cursor: help;">
           ${escapeHtml(rp.realExitCountry || '未知')}
           ${rp.discordRealPathUsable ? '✓' : '✗'}
         </span>`
      : '<span class="muted">--</span>';
      
    return `<tr>
      <td><input type="checkbox" class="row-select" value="${escapeHtml(ip)}" ${checked} onchange="toggleSelect(this)"></td>
      <td><span class="proxyip-text" onclick="copyProxy('${escapeHtml(ip)}', '${escapeHtml(item.proxyProtocol || '')}', this)" title="点击一键复制">${escapeHtml(ip)}</span></td>
      <td>${escapeHtml(item.country || item.countryCode || '未知')}${item.geoSource === 'ip-api.com' ? '<span class="muted" title="通过 ip-api.com 回退补充"> *</span>' : ''}</td>
      <td>${escapeHtml(item.nodeType || 'unknown')}</td>
      <td>${proxyProtocolBadge(item)}</td>
      <td><span class="muted">${escapeHtml((item.asn || '') + ' ' + (item.org || ''))}</span></td>
      <td class="${riskClass(item.riskScore)}">${escapeHtml(riskRating)}</td>
      <td>${lowRiskBadge}</td>
      <td><span class="latency-badge">${item.latencyMs != null ? item.latencyMs + 'ms' : '--'}</span></td>
      <td>${realPathCell}</td>
      <td>
        <div style="display:flex; gap:4px; align-items:center; flex-wrap:wrap;">
          <button class="secondary-btn btn-copy-row" style="padding: 4px 8px; font-size: 0.7rem; border-radius: 6px;" onclick="copyProxy('${escapeHtml(ip)}', '${escapeHtml(item.proxyProtocol || '')}', this)" title="一键复制节点地址">📋 复制</button>
          <button class="secondary-btn" style="padding: 4px 8px; font-size: 0.7rem; border-radius: 6px;" onclick="setProxyip('${escapeHtml(ip)}', this)">✨ 设为优选</button>
          <button class="report-btn report-ok" title="真实使用成功" onclick="reportResult('${escapeHtml(ip)}', 'success', this)">✅</button>
          <button class="report-btn report-captcha" title="遇到验证码" onclick="reportResult('${escapeHtml(ip)}', 'captcha', this)">🤖</button>
          <button class="report-btn report-blocked" title="被封禁" onclick="reportResult('${escapeHtml(ip)}', 'blocked', this)">⛔</button>
        </div>
      </td>
    </tr>`;
  }).join('');
  renderPagination();
  const selectAll = document.getElementById("selectAll");
  if (selectAll) {
    const pageRows = document.querySelectorAll('.row-select');
    selectAll.checked = pageRows.length > 0 && Array.from(pageRows).every(cb => cb.checked);
  }
  updateBulkBar();
}

function renderPagination() {
  const container = document.getElementById("pagination");
  if (!container) return;
  if (totalItems === 0) {
    container.innerHTML = '';
    return;
  }
  const from = (currentPage - 1) * PAGE_SIZE + 1;
  const to = Math.min(currentPage * PAGE_SIZE, totalItems);
  let html = '';
  html += `<button class="page-btn" onclick="changePage(${currentPage - 1})" ${currentPage <= 1 ? 'disabled' : ''}>‹ 上一页</button>`;
  html += `<span class="page-info">第 ${currentPage} / ${totalPages} 页 · ${from}-${to} / ${totalItems} 条</span>`;
  html += `<button class="page-btn" onclick="changePage(${currentPage + 1})" ${currentPage >= totalPages ? 'disabled' : ''}>下一页 ›</button>`;
  container.innerHTML = html;
}

window.changePage = function(page) {
  if (page < 1 || page > totalPages) return;
  currentPage = page;
  loadResults();
  const table = document.querySelector('.table-container');
  if (table) table.scrollIntoView({ behavior: 'smooth', block: 'start' });
};

function resetPage() {
  currentPage = 1;
}

window.toggleSelect = function(checkbox) {
  const ip = checkbox.value;
  if (checkbox.checked) {
    const item = allResults.find(i => String(i.proxyip) === ip);
    selectedItems.set(ip, item || { proxyip: ip });
  } else {
    selectedItems.delete(ip);
  }
  updateBulkBar();
};

window.toggleSelectAll = function(checkbox) {
  document.querySelectorAll('.row-select').forEach(cb => {
    cb.checked = checkbox.checked;
    const ip = cb.value;
    if (checkbox.checked) {
      const item = allResults.find(i => String(i.proxyip) === ip);
      selectedItems.set(ip, item || { proxyip: ip });
    } else {
      selectedItems.delete(ip);
    }
  });
  updateBulkBar();
};

function clearSelection() {
  selectedItems.clear();
  document.querySelectorAll('.row-select').forEach(cb => cb.checked = false);
  const selectAll = document.getElementById("selectAll");
  if (selectAll) selectAll.checked = false;
  updateBulkBar();
}

function updateBulkBar() {
  const bar = document.getElementById("bulkBar");
  if (!bar) return;
  const count = selectedItems.size;
  bar.style.display = count > 0 ? 'flex' : 'none';
  const label = document.getElementById("selectedCount");
  if (label) label.textContent = String(count);
}

window.copySelected = async function(format) {
  const items = Array.from(selectedItems.values());
  if (items.length === 0) return;
  let text;
  if (format === 'yaml') {
    text = items.map(item => {
      const host = String(item.proxyip);
      const [server, port] = host.split(':');
      const type = item.proxyProtocol === 'http' ? 'http' : 'socks5';
      const name = host.replace(/[^\w.-]/g, '_');
      return `  - name: "${name}"\n    type: ${type}\n    server: ${server}\n    port: ${port}`;
    }).join('\n');
    text = 'proxies:\n' + text;
  } else {
    text = items.map(item => {
      const proto = item.proxyProtocol || 'socks5';
      return `${proto}://${item.proxyip}`;
    }).join('\n');
  }
  try {
    await navigator.clipboard.writeText(text);
    showStatus(`✅ 已复制 ${items.length} 个 IP`);
  } catch {
    showStatus("❌ 复制失败", true);
  }
};

window.reportResult = async function(proxyip, result, btn) {
  const original = btn.innerHTML;
  btn.disabled = true;
  try {
    const res = await fetch("/api/report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ host: proxyip, result })
    });
    const data = await res.json();
    if (data.success) {
      btn.innerHTML = '✓';
      btn.style.opacity = '0.5';
      showStatus(`✅ 已上报 ${proxyip} → ${result}`);
    } else {
      showStatus("❌ 上报失败", true);
      btn.innerHTML = original;
    }
  } catch (e) {
    showStatus("❌ 上报异常", true);
    btn.innerHTML = original;
  } finally {
    setTimeout(() => { btn.disabled = false; btn.innerHTML = original; btn.style.opacity = ''; }, 1500);
  }
};

window.copyProxy = function(ip, protocol, el) {
  const url = protocol ? `${protocol}://${ip}` : ip;
  const isButton = el && el.tagName === 'BUTTON';
  const original = el ? el.innerHTML : '';
  
  const onSuccess = () => {
    if (el) {
      if (isButton) {
        el.innerHTML = '✅ 已复制';
        el.style.background = '#10b981';
        el.style.color = '#fff';
        setTimeout(() => { el.innerHTML = original; el.style = ''; }, 2000);
      } else {
        el.innerHTML = `${escapeHtml(ip)} <span style="font-size:0.75rem; color:#10b981;">✓ 已复制</span>`;
        setTimeout(() => { el.innerHTML = original; }, 2000);
      }
    }
    showStatus(`✅ 已复制节点: ${url}`);
  };

  const onError = () => {
    if (el) {
      el.innerHTML = isButton ? '❌ 复制失败' : `${escapeHtml(ip)} ❌`;
      setTimeout(() => { el.innerHTML = original; }, 2000);
    }
    showStatus('❌ 复制失败，请检查浏览器权限', true);
  };

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(url).then(onSuccess).catch(() => {
      fallbackCopy(url, onSuccess, onError);
    });
  } else {
    fallbackCopy(url, onSuccess, onError);
  }
};

function fallbackCopy(text, onSuccess, onError) {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    if (ok) onSuccess();
    else onError();
  } catch {
    onError();
  }
}

function proxyProtocolBadge(item) {
  if (!item.proxyProtocol) {
    return '<span class="badge" style="background: rgba(255,255,255,0.06); color: var(--text-muted);">反代IP</span>';
  }
  const isSocks5 = item.proxyProtocol === 'socks5';
  return `<span class="badge" style="background: ${isSocks5 ? 'rgba(80, 250, 123, 0.15)' : 'rgba(189, 147, 249, 0.15)'}; color: ${isSocks5 ? '#50fa7b' : '#bd93f9'};">${item.proxyProtocol.toUpperCase()}</span>`;
}

window.handleSort = function(key) {
  if (currentSort.key === key) {
    currentSort.order = currentSort.order === 'asc' ? 'desc' : 'asc';
  } else {
    currentSort.key = key;
    currentSort.order = 'asc';
  }
  resetPage();
  loadResults();
}

function formatRisk(item) {
  if (item.riskRating) return item.riskRating;
  if (item.riskScore == null) return '未知';
  const score = Number(item.riskScore);
  const label = score < 20 ? '轻微风险' : score < 60 ? '中等风险' : '高风险';
  return score.toFixed(2) + '% ' + label;
}

function riskClass(score) {
  const value = Number(score);
  if (!Number.isFinite(value)) return 'muted';
  if (value < 20) return 'risk-low';
  if (value < 60) return 'risk-medium';
  return 'risk-high';
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Start app
init();
