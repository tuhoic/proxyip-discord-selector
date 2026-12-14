#!/usr/bin/env python3
"""
OpenAI 可用性后端海选（第二层 Worker path 后端质检维度）

对 CDN 型候选逐个测试：经 edge0805 Worker 的 /proxyip=<候选> 访问
chatgpt.com/api/auth/csrf：
  - 200 且含 csrfToken        → gold    （可直接用于登录）
  - 403/challenge             → flagged （活但被 OpenAI 风控标记）
  - 连接失败/超时             → dead
结果回写 data/results.json 对应行字段：
  openaiVerdict / openaiExitIp / openaiCheckedAt
另存 gold 名单到 data/openai-gold.json

前置：oai-sweep 容器已启动（见文件尾部注释），edge0805-test mihomo 未被占用端口。
用法：
  python3 scripts/openai-backend-sweep.py --limit 40 [--country US,JP] [--force]
"""
import argparse
import json
import os
import subprocess
import sys
import time
import urllib.request

import yaml

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
RESULTS = os.path.join(ROOT, "data", "results.json")
GOLD_OUT = os.path.join(ROOT, "data", "openai-gold.json")
CFG_DIR = os.path.join(ROOT, "data", "openai-sweep")
CFG_FILE = os.path.join(CFG_DIR, "config.yaml")
CTRL = "http://127.0.0.1:9095"
PROXY = "http://127.0.0.1:17899"
UUID_FILE = "/tmp/opencode/edge0805/new_uuid.txt"


def load_uuid():
    if os.path.exists(UUID_FILE):
        return open(UUID_FILE).read().strip()
    meta = json.load(open(os.path.join(ROOT, "..", "edge0805", "meta3.json"))) if os.path.exists(
        os.path.join(ROOT, "..", "edge0805", "meta3.json")) else None
    raise SystemExit("缺少 uuid 文件，请先写入 " + UUID_FILE)


def curl(url, timeout=14):
    r = subprocess.run(["curl", "-sS", "--max-time", str(timeout), "-x", PROXY, url],
                       capture_output=True, text=True)
    return r.returncode, r.stdout


def set_path(cand, uuid):
    d = yaml.safe_load(open(CFG_FILE)) or {}
    d["proxies"][0]["ws-opts"]["path"] = "/proxyip=" + cand
    d["proxies"][0]["uuid"] = uuid
    yaml.safe_dump(d, open(CFG_FILE, "w"), allow_unicode=True, sort_keys=False)
    req = urllib.request.Request(CTRL + "/configs?force=true", method="PUT",
                                 data=json.dumps({"path": "/root/.config/mihomo/config.yaml"}).encode(),
                                 headers={"Content-Type": "application/json"})
    urllib.request.urlopen(req, timeout=6).read()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int, default=40)
    ap.add_argument("--countries", default="", help="逗号分隔 exitCountryCode 过滤，空=不限")
    ap.add_argument("--force", action="store_true", help="重测已有结论的候选")
    args = ap.parse_args()

    uuid = load_uuid()
    os.makedirs(CFG_DIR, exist_ok=True)
    rows = json.load(open(RESULTS))

    cdn = [r for r in rows if not r.get("proxyProtocol") and r.get("proxyip")]
    # 后端形态过滤：proxyip 需具备 SNI 中继能力——无端口(默认443)或 443/8443/2053 等 CF 端口型；
    # 带 8080/3128 等端口的普通开放代理不具备该能力（实测全灭）
    GOOD_PORTS = {"443", "2053", "8443", "2083", "2087", "2096"}

    def is_relay_capable(r):
        v = str(r["proxyip"])
        if ":" not in v:
            return True
        return v.rsplit(":", 1)[-1] in GOOD_PORTS

    cdn = [r for r in cdn if is_relay_capable(r)]
    countries = [c.strip().upper() for c in args.countries.split(",") if c.strip()]
    if countries:
        cdn = [r for r in cdn if (r.get("exitCountryCode") or "").upper() in countries]

    def verdict(r):
        return r.get("openaiVerdict") or ""

    todo = [r for r in cdn if args.force or verdict(r) != "gold"]
    # 已知 flag 的排后面；未测的按风险分升序
    todo.sort(key=lambda r: (verdict(r) == "flagged", r.get("riskScore") if r.get("riskScore") is not None else 99))
    todo = todo[: args.limit]
    print(f"[sweep] 待测 {len(todo)} / CDN 候选 {len(cdn)}")

    gold_list = []
    idx_by_ip = {r.get("proxyip"): r for r in rows}
    now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

    for i, cand in enumerate(todo):
        ip_value = cand["proxyip"]
        try:
            set_path(ip_value, uuid)
        except Exception as e:
            print(f"[{i+1}/{len(todo)}] {ip_value:<26} reload-fail {e}")
            continue
        time.sleep(0.6)

        rc_tr, tr = curl("https://www.cloudflare.com/cdn-cgi/trace")
        exit_ip = ""
        if rc_tr == 0 and "ip=" in tr:
            exit_ip = [l[3:] for l in tr.splitlines() if l.startswith("ip=")][0]

        rc_csrf, body = curl("https://chatgpt.com/api/auth/csrf")
        if rc_csrf == 0 and "csrfToken" in body:
            v = "gold"
        elif rc_csrf == 0:
            v = "flagged"
        else:
            v = "dead"

        row = idx_by_ip.get(ip_value)
        if row is not None:
            row["openaiVerdict"] = v
            row["openaiExitIp"] = exit_ip
            row["openaiCheckedAt"] = now
        if v == "gold":
            gold_list.append({"proxyip": ip_value, "exit": exit_ip})
        print(f"[{i+1}/{len(todo)}] {ip_value:<26} 连通={exit_ip or 'DEAD':<20} {v}")

    json.dump(rows, open(RESULTS, "w"), ensure_ascii=False)
    old_gold = []
    if os.path.exists(GOLD_OUT):
        try:
            old_gold = json.load(open(GOLD_OUT))
        except Exception:
            old_gold = []
    merged = {g["proxyip"]: g for g in old_gold}
    for g in gold_list:
        merged[g["proxyip"]] = g
    json.dump(list(merged.values()), open(GOLD_OUT, "w"), ensure_ascii=False, indent=1)
    print(f"[sweep] DONE gold={len(gold_list)} 累计gold={len(merged)}")


if __name__ == "__main__":
    main()

# ── oai-sweep 容器启动方式（一次性）──────────────────────────────
# mkdir -p data/openai-sweep && 首次先放一个含 proxies[0] 的最小 config.yaml
# docker run -d --name oai-sweep --network host \
#   -v $(pwd)/data/openai-sweep:/root/.config/mihomo metacubex/mihomo:latest
# 控制器 9095 / mixed 17899（host 网络）
