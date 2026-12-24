"""抓取證交所公開申購資料與最新股價，輸出 docs/data/data.json。只用標準函式庫。"""
import json
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "docs" / "data" / "data.json"
TAIPEI = timezone(timedelta(hours=8))
FIRST_YEAR = 2020
IPO_URL = "https://www.twse.com.tw/rwd/zh/announcement/publicForm?response=json&date={}0101"
# (市場, 網址, 代號欄位, 依序嘗試的價格欄位)
PRICE_SOURCES = [
    ("上市", "https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL", "Code", ["ClosingPrice"]),
    ("上櫃", "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes", "SecuritiesCompanyCode", ["Close"]),
    ("興櫃", "https://www.tpex.org.tw/openapi/v1/tpex_esb_latest_statistics", "SecuritiesCompanyCode",
     ["LatestPrice", "PreviousAveragePrice"]),
]


def get_json(url):
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=40) as r:
                return json.load(r)
        except (OSError, ValueError) as e:
            if attempt == 2:
                raise RuntimeError(f"{url}: {e}") from e
            time.sleep(5 * (attempt + 1))


def num(s):
    try:
        return float(str(s).replace(",", "").strip())
    except ValueError:
        return None


def roc_date(s):
    """115/12/24 或 1151224 -> 2026-12-24"""
    s = s.strip().replace("/", "")
    if len(s) < 6 or not s.isdigit():
        return None
    return f"{int(s[:-4]) + 1911}-{s[-4:-2]}-{s[-2:]}"


def parse(row, idx):
    def f(name):
        return row[idx[name]].strip()

    applicants = int(num(f("總合格件")) or 0)
    return {
        "id": f("證券代號") + "-" + (roc_date(f("抽籤日期")) or ""),
        "code": f("證券代號"),
        "name": f("證券名稱"),
        "market": f("發行市場"),
        "start": roc_date(f("申購開始日")),
        "end": roc_date(f("申購結束日")),
        "draw": roc_date(f("抽籤日期")),
        "listing": next((roc_date(row[i]) for n, i in idx.items() if n.startswith("撥券日期")), None),
        "price": num(f("承銷價(元)")),
        "finalPrice": num(f("實際承銷價(元)")),
        "shares": int(num(f("實際承銷股數")) or num(f("承銷股數")) or 0),
        "unit": int(num(f("申購股數")) or 1000),
        "broker": f("主辦券商"),
        "applicants": applicants or None,
        "rate": num(f("中籤率(%)")) if applicants else None,
        "cancelled": bool(f("取消公開抽籤")),
    }


def fetch_year(year):
    d = get_json(IPO_URL.format(year))
    if d.get("stat") != "OK" or not d.get("data"):
        return []
    idx = {name.strip(): i for i, name in enumerate(d["fields"])}
    items = [parse(r, idx) for r in d["data"]]
    return [x for x in items if x["market"] != "中央登錄公債" and x["start"] and x["end"] and x["draw"]]


def fetch_prices(codes, old):
    prices, failed = {}, []
    for market, url, code_key, fields in PRICE_SOURCES:
        try:
            rows = get_json(url)
        except RuntimeError as e:
            print("警告：股價來源失敗", e, file=sys.stderr)
            failed.append(market)
            continue
        for r in rows:
            code = r.get(code_key)
            if code not in codes or code in prices:
                continue
            value = next((v for v in (num(r.get(k)) for k in fields) if v), None)
            if value:
                prices[code] = {"value": value, "date": roc_date(r["Date"]), "market": market}
    # 只有來源故障時才沿用舊價格（畫面會顯示價格日期）
    for code in codes - prices.keys():
        if code in old and old[code]["market"] in failed:
            prices[code] = old[code]
    return prices


def main():
    now = datetime.now(TAIPEI)
    old = json.loads(OUT.read_text("utf-8")) if OUT.exists() else {"items": [], "prices": {}}
    items = {x["id"]: x for x in old["items"]}
    have = {int(x["draw"][:4]) for x in old["items"]}
    # 今年必抓；過去年份缺了才補；年初與年底多抓相鄰年份
    years = {now.year} | {y for y in range(FIRST_YEAR, now.year) if y not in have}
    if now.month == 1:
        years.add(now.year - 1)
    if now.month == 12:
        years.add(now.year + 1)
    for y in sorted(years):
        rows = fetch_year(y)
        print(y, len(rows), "筆")
        if y == now.year and not rows and now.month > 1:
            sys.exit("今年資料是空的，保留舊檔不覆寫")
        if rows:  # 整年替換，避免改期後留下舊紀錄
            items = {k: v for k, v in items.items() if v["draw"][:4] != str(y)}
            items.update((x["id"], x) for x in rows)
        time.sleep(2)

    recent = (now - timedelta(days=30)).strftime("%Y-%m-%d")
    codes = {x["code"] for x in items.values() if x["draw"] >= recent and not x["cancelled"]}
    out = {
        "updated": now.isoformat(timespec="minutes"),
        "prices": fetch_prices(codes, old["prices"]),
        "items": sorted(items.values(), key=lambda x: (x["draw"], x["code"]), reverse=True),
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), "utf-8")
    print("共", len(items), "筆，股價", len(out["prices"]), "/", len(codes))


if __name__ == "__main__":
    main()
