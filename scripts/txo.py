"""用期交所開放資料 API 算台指選擇權的預估結算區間，並累積命中紀錄到 docs/data/txo.json。只用標準函式庫。

API 只提供最近一個交易日，所以每天執行時把當天的預估併進舊紀錄；2014 年 12 月起的舊紀錄是用期交所歷年行情檔回補的。
"""
import json
import re
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from gifts import Blocked, fetch, load_calendar

OUT = Path(__file__).resolve().parent.parent / "docs" / "data" / "txo.json"
TAIPEI = timezone(timedelta(hours=8))
API = "https://openapi.taifex.com.tw/v1/"
FACTOR = 1.3  # 買權＋賣權價格的倍數，回測採用值
MAX_DAYS = 5  # 只回測過結算前 1 到 5 個交易日


def num(s):
    try:
        return float(s.replace(",", ""))
    except (ValueError, AttributeError):
        return None


def iso(s):
    return f"{s[:4]}-{s[4:6]}-{s[6:]}"


def is_open(day, closed):
    return day.weekday() < 5 and day.isoformat() not in closed


def expiry(cid, closed):
    """202612＝第三個週三，202612W4＝第四個週三，202612F4＝第四個週五；遇休市順延"""
    m = re.fullmatch(r"(\d{4})(\d{2})(?:([WF])(\d))?", cid)
    if not m:
        return None
    first, weekday, nth = date(int(m[1]), int(m[2]), 1), 4 if m[3] == "F" else 2, int(m[4] or 3)
    day = first + timedelta((weekday - first.weekday()) % 7 + 7 * (nth - 1))
    while not is_open(day, closed):
        day += timedelta(1)
    return day


def trading_days(a, b, closed):
    """a 之後到 b（含）的交易日數。颱風等臨時休市不在日曆內，會多算"""
    return sum(is_open(a + timedelta(i), closed) for i in range(1, (b - a).days + 1))


def estimate(strikes):
    """買權與賣權價格最接近的履約價，就是最接近指數的價位"""
    both = [(abs(v["買權"][0] - v["賣權"][0]), k, v["買權"][0], v["賣權"][0]) for k, v in strikes.items()
            if len(v) == 2 and v["買權"][0] and v["賣權"][0]]
    if not both:
        return None
    _, k, call, put = min(both)
    base, width = k + call - put, (call + put) * FACTOR
    return {"strike": k, "straddle": round(call + put, 1), "base": round(base), "low": round(base - width), "high": round(base + width)}


def wall(strikes, side):
    oi, k = max(((v[side][1], k) for k, v in strikes.items() if side in v), default=(0, 0))
    return {"strike": k, "oi": int(oi)} if oi else None


def build(quotes, settlements, closed, old):
    chains = {}
    rows = [r for r in quotes if r["Contract"] == "TXO" and r["TradingSession"] == "一般"]
    if not rows:
        raise RuntimeError("沒有台指選擇權行情")
    as_of = iso(max(r["Date"] for r in rows))
    for r in rows:
        if iso(r["Date"]) == as_of:
            chains.setdefault(r["ContractMonth(Week)"], {}).setdefault(float(r["StrikePrice"]), {})[r["CallPut"]] = (
                num(r["SettlementPrice"]), num(r["OpenInterest"]) or 0)
    history, contracts = {x["id"]: x for x in old}, []
    for cid, strikes in chains.items():
        end = expiry(cid, closed)
        days = trading_days(date.fromisoformat(as_of), end, closed) if end else 0
        est = estimate(strikes) if 1 <= days <= MAX_DAYS else None
        if not est:
            continue
        end = end.isoformat()
        contracts.append({"id": cid, "expiry": end, "days": days, **est,
                          "callWall": wall(strikes, "買權"), "putWall": wall(strikes, "賣權")})
        h = history.setdefault(cid, {"id": cid, "expiry": end, "settle": None, "est": {}})
        h["est"][str(days)] = [as_of, est["base"], est["low"], est["high"]]
    for r in settlements:
        h = history.get(r["ContractDeliveryMonth"]) if r["Contract"] == "TXO" else None
        if h and num(r["TheFinalSettlementPrice"]):
            h["expiry"], h["settle"] = iso(r["TheFinalSettlementDay"]), num(r["TheFinalSettlementPrice"])
    return {"updated": datetime.now(TAIPEI).isoformat(timespec="seconds"), "asOf": as_of,
            "contracts": sorted(contracts, key=lambda x: x["expiry"]),
            "history": sorted(history.values(), key=lambda x: x["expiry"], reverse=True)}


def main():
    today = datetime.now(TAIPEI).date()
    closed, settle_only, known = load_calendar([today.year, today.year + 1] if today.month == 12 else [today.year])
    if today.year not in known:
        raise RuntimeError("沒有休市日曆，無法算交易日數")
    data = build(json.loads(fetch(API + "DailyMarketReportOpt")), json.loads(fetch(API + "FinalSettlementPriceIndexOptions")),
                 closed | settle_only, json.loads(OUT.read_text(encoding="utf-8"))["history"])
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{data['asOf']}：{len(data['contracts'])} 個合約，紀錄 {len(data['history'])} 筆")


if __name__ == "__main__":
    try:
        main()
    except (Blocked, RuntimeError, OSError, ValueError, KeyError) as e:
        sys.exit(f"台指資料更新失敗，保留舊資料：{e}")
