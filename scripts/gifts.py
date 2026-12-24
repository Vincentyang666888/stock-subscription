"""抓取公開資訊觀測站的股東會公告與紀念品，輸出 docs/data/gifts.json。只用標準函式庫。

先用彙總表取得全市場股東會，再讀公告內文找紀念品。該網站會擋下密集的自動查詢，所以：
只讀還沒開會、而且是新的或更正過的公告；一次一個請求並間隔幾秒；一被擋就停止，下次排程再試。
"""
import html
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "docs" / "data" / "gifts.json"
TAIPEI = timezone(timedelta(hours=8))
FIRST_YEAR = 2026
MAX_READS = 40  # 每次最多讀幾場的內文
DELAY = 3  # 每個內文請求之間的秒數
LIST_URL = "https://mopsov.twse.com.tw/mops/web/ajax_t108sb31"
API_URL = "https://mops.twse.com.tw/mops/api/t108sb16_q1"
HOLIDAY_URL = "https://www.twse.com.tw/rwd/zh/holidaySchedule/holidaySchedule?response=json&date={}0101"
MARKETS = {"sii": "上市", "otc": "上櫃", "rotc": "興櫃"}


class Blocked(Exception):
    """網站拒絕自動查詢，應立刻停止，不要重試。"""


def fetch(url, body=None, ctype=None):
    headers = {"User-Agent": "Mozilla/5.0"}
    if ctype:
        headers["Content-Type"] = ctype
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, body, headers), timeout=40) as r:
                text = r.read().decode("utf-8", "replace")
            if "THIS PAGE CAN NOT BE ACCESSED" in text:
                raise Blocked(url[:60])
            return text
        except urllib.error.HTTPError as e:
            if e.code in (307, 403, 429):
                raise Blocked(f"HTTP {e.code} {url[:60]}") from e
            if attempt == 2:
                raise RuntimeError(f"{url[:80]}: {e}") from e
            time.sleep(3 * (attempt + 1))
        except OSError as e:
            if attempt == 2:
                raise RuntimeError(f"{url[:80]}: {e}") from e
            time.sleep(3 * (attempt + 1))


def iso(s):
    """116/01/27 -> 2027-01-27"""
    m = re.fullmatch(r"(\d{2,3})/(\d{2})/(\d{2})", s.strip())
    return f"{int(m[1]) + 1911}-{m[2]}-{m[3]}" if m else None


def cells(tr):
    return [html.unescape(re.sub(r"<[^>]+>|\s+", " ", c)).strip() for c in re.findall(r"<t[dh][^>]*>(.*?)</t[dh]>", tr, re.S | re.I)]


def parse_list(text, market):
    """每場股東會佔兩列：第一列是主要欄位，第二列是停止過戶起訖日。"""
    rows = [cells(tr) for tr in re.findall(r"<tr[^>]*>(.*?)</tr>", text, re.S | re.I)]
    out = []
    for i, r in enumerate(rows):
        if len(r) != 20 or not re.fullmatch(r"\d{4}\w*", r[0]) or not iso(r[4]):
            continue
        after = rows[i + 1] if i + 1 < len(rows) else []
        out.append({
            "code": r[0], "name": r[1], "market": market, "type": "常會" if r[3] == "常會" else "臨時會",
            "date": iso(r[4]), "place": r[8], "agent": r[12], "agentTel": r[13],
            "vote": [iso("/".join(d)) for d in re.findall(r"(\d{2,3})年(\d{2})月(\d{2})日", r[14])],
            "stop": iso(after[0]) if len(after) == 2 else None,
            "stamp": f"{r[18]} {r[19]}",
        })
    return out


def fetch_list(year):
    out = {}
    for kind, market in MARKETS.items():
        body = urllib.parse.urlencode({
            "encodeURIComponent": 1, "step": 1, "firstin": "true", "TYPEK": kind, "co_id1": "", "co_id2": "",
            "YEAR": year - 1911, "MONTH": "all", "SDAY": "", "EDAY": "", "SK": 1}).encode()
        rows = parse_list(fetch(LIST_URL, body, "application/x-www-form-urlencoded"), market)
        print(year, market, len(rows), "場")
        for x in rows:
            key = f"{x['code']}-{x['date']}"
            if key not in out or x["stamp"] > out[key]["stamp"]:
                out[key] = x
    return out


def plain(text):
    text = re.sub(r"<script.*?</script>|<style.*?</style>", " ", text, flags=re.S | re.I)
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", text)))


def parse_gift(text):
    """回傳 (紀念品, 領取原則)。不發放時紀念品是空字串，公告沒寫則是 None。"""
    m = re.search(r"本次股東(?:常|臨時)?會紀念品為[：:]\s*(.*?)\s*(?:\(一\)\s*本公司股東會紀念品發放原則[：:]?\s*(.*?)\s*\(二\)|＊|$)", text)
    if m and m[1]:
        gift = m[1][:200]
        if re.fullmatch(r"(無|不發放|未發放|本次)*(紀念品)?[。.]?", gift):
            return "", None
        return gift, (m[2] or "")[:400] or None
    if re.search(r"本次股東(?:常|臨時)?會(?:未|不)發放紀念品", text):
        return "", None
    return None, None


def fetch_gift(x):
    announced = iso(x["stamp"].split()[0])
    y, m, d = x["date"].split("-")
    when = f"{int(y) - 1911}年{int(m)}月{int(d)}日"
    # 查詢結果的日期是董事會決議日，會等於或早於公告日；年初公告的可能要往前一年找
    for year in (int(announced[:4]), int(announced[:4]) - 1):
        body = json.dumps({"companyId": x["code"], "dataType": "2", "year": str(year - 1911),
                           "month": "all", "firstDay": "", "lastDay": ""}).encode()
        time.sleep(DELAY)
        result = json.loads(fetch(API_URL, body, "application/json")).get("result") or {}
        group = result.get("regularMeeting" if x["type"] == "常會" else "extraordinaryMeeting") or {}
        rows = sorted((r for r in group.get("data", []) if (iso(r[0]) or "9") <= announced),
                      key=lambda r: (iso(r[0]), int(r[1])), reverse=True)
        for r in rows:  # 從最新的開始，找開會日期相符的
            if re.search("撤銷|取消", r[2]) or not r[-1].startswith("https://mopsov.twse.com.tw/"):
                continue
            time.sleep(DELAY)
            text = plain(fetch(r[-1]))
            if when in text:
                gift, rule = parse_gift(text)
                return {"gift": gift, "rule": rule}
    raise RuntimeError("找不到對應的公告內文")


def load_calendar(years):
    """回傳 (休市日, 僅交割日, 有資料的年份)。"""
    closed, settle_only, known = set(), set(), set()
    for y in years:
        try:
            d = json.loads(fetch(HOLIDAY_URL.format(y)))
        except (Blocked, RuntimeError, ValueError) as e:
            print("警告：休市日曆失敗", e, file=sys.stderr)
            continue
        if d.get("queryYear") != y or not d.get("data"):
            continue
        known.add(y)
        for day, name, _ in d["data"]:
            if "僅辦理結算交割" in name:
                settle_only.add(day)
            elif "交易日" not in name:
                closed.add(day)
    return closed, settle_only, known


def last_buy(stop, calendar):
    """最後買進日：T+2 交割，且交割日要早於停止過戶起日。"""
    closed, settle_only, known = calendar
    if not stop:
        return None
    day, settled = date.fromisoformat(stop), 0
    for _ in range(40):
        day -= timedelta(days=1)
        if day.year not in known:
            return None
        s = day.isoformat()
        if day.weekday() >= 5 or s in closed:
            continue
        if settled >= 2 and s not in settle_only:
            return s
        settled += 1
    return None


def main():
    now = datetime.now(TAIPEI)
    today = now.strftime("%Y-%m-%d")
    old = {x["id"]: x for x in json.loads(OUT.read_text("utf-8"))["items"]} if OUT.exists() else {}
    have = {int(x["date"][:4]) for x in old.values()}
    items = dict(old)
    for y in sorted({now.year, now.year + 1} | {y for y in range(FIRST_YEAR, now.year) if y not in have}):
        rows = fetch_list(y)
        if not rows:
            continue  # 明年還沒有公告，或來源暫時沒資料時保留舊紀錄
        items = {k: v for k, v in items.items() if v["date"][:4] != str(y)}
        for k, x in rows.items():
            prev = old.get(k)
            if prev and prev["stamp"] == x["stamp"] and "gift" in prev:
                x.update(gift=prev["gift"], rule=prev["rule"])
            items[k] = {"id": k, **x}
    if not items:
        sys.exit("沒有任何股東會資料，不寫入")

    # 快開會的優先；已開過的不補讀
    todo = sorted((x for x in items.values() if "gift" not in x and x["date"] >= today), key=lambda x: x["date"])
    read, blocked = 0, None
    for x in todo[:MAX_READS]:
        try:
            x.update(fetch_gift(x))
            read += 1
        except Blocked as e:
            blocked = e
            break
        except (RuntimeError, ValueError, KeyError, IndexError) as e:
            print("警告：", x["id"], x["name"], e, file=sys.stderr)
    calendar = load_calendar(range(FIRST_YEAR - 1, now.year + 2))
    for x in items.values():
        x["lastBuy"] = last_buy(x["stop"], calendar)
    out = {"updated": now.isoformat(timespec="minutes"),
           "items": sorted(items.values(), key=lambda x: (x["date"], x["code"]), reverse=True)}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), "utf-8")
    print(f"共 {len(items)} 場，這次讀了 {read} 場，還有 {len(todo) - read} 場未讀")
    if blocked:
        print("警告：網站拒絕查詢，已停止，下次再試：", blocked, file=sys.stderr)


if __name__ == "__main__":
    main()
