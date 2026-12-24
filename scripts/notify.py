"""用網頁推播把申購與紀念品提醒傳到 App。沒有設定金鑰時只印出內容，不發送也不記錄。"""
import json
import os
import sys
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "docs" / "data" / "data.json"
API_FILE = ROOT / "docs" / "push-api.txt"
GIFTS = ROOT / "docs" / "data" / "gifts.json"
SITE = "https://vincentyang666888.github.io"  # 推播規格要求附上的發送者網址
MAX_LINES = 8  # 每則通知最多列幾檔，推播內容有 4KB 上限
SENT = ROOT / "state" / "sent.json"
TAIPEI = timezone(timedelta(hours=8))


def describe(x, prices):
    cost = x["finalPrice"] or x["price"]
    line = f"{x['code']} {x['name']}　承銷 {cost:g}" if cost else f"{x['code']} {x['name']}"
    p = prices.get(x["code"])
    if p and cost:
        line += f"，市價 {p['value']:g}（{(p['value'] / cost - 1) * 100:+.1f}%）"
    return line


def short(d):
    return f"{int(d[5:7])}/{int(d[8:])}"


def build(data, gifts, now, sent):
    """回傳 (通知清單, 這次通知的 key)。"""
    today = now.strftime("%Y-%m-%d")
    sections = {"今天開始申購": [], "今天截止申購": [], "今天抽籤": [], "中籤率公布": [], "新的股東會紀念品": []}
    keys = []

    def add(section, x, event, line):
        key = f"{x['id']}:{event}"
        if key not in sent:
            sections[section].append(line)
            keys.append(key)

    for x in data["items"]:
        if x["cancelled"]:
            continue
        if now.hour < 14:  # 下午才跑到的話，提醒申購已經沒有意義
            if x["start"] == today:
                add("今天開始申購", x, "start", describe(x, data["prices"]) + f"，{x['end'][5:].replace('-', '/')} 截止")
            if x["end"] == today:
                add("今天截止申購", x, "end", describe(x, data["prices"]))
            if x["draw"] == today and x["rate"] is None:
                add("今天抽籤", x, "draw", f"{x['code']} {x['name']}")
        if x["draw"] == today and x["rate"] is not None:
            add("中籤率公布", x, "rate", f"{x['code']} {x['name']}　{x['rate']:g}%")
    # key 含紀念品內容，公司更正紀念品時會再通知一次
    for x in sorted(gifts, key=lambda x: x["date"]):
        if x.get("gift") and x["date"] >= today:
            buy = x.get("lastBuy")
            when = "" if not buy else f"（{short(buy)} 前買進）" if buy >= today else "（已過買進日）"
            add("新的股東會紀念品", x, "gift:" + x["gift"], f"{x['code']} {x['name']}　{x['gift'][:40]}{when}")
    messages = []
    for title, lines in sections.items():
        if lines:
            more = [f"…共 {len(lines)} 檔，打開 App 看全部"] if len(lines) > MAX_LINES else []
            messages.append({"title": title, "body": "\n".join(lines[:MAX_LINES] + more),
                             "tab": "gifts" if "紀念品" in title else "now"})
    return messages, keys


def send(subscriptions, key, messages, forget):
    """傳給每個裝置，回傳有沒有至少一個裝置全部收到。失效的裝置交給 forget 移除。"""
    from pywebpush import WebPushException, webpush  # 只有真的要發送時才需要這個套件

    delivered = False
    for i, sub in enumerate(subscriptions, 1):
        try:
            for m in messages:
                webpush(sub, json.dumps(m, ensure_ascii=False), vapid_private_key=key,
                        vapid_claims={"sub": SITE}, ttl=12 * 3600, timeout=30)
            delivered = True
            print(f"裝置 {i}：已發送 {len(messages)} 則")
        except WebPushException as e:
            code = e.response.status_code if e.response is not None else "連線失敗"
            print(f"警告：裝置 {i} 發送失敗：{code}", file=sys.stderr)
            if code in (404, 410):  # 已刪除 App 或關閉通知
                try:
                    forget(sub)
                    print(f"裝置 {i}：已失效，從清單移除")
                except (OSError, ValueError) as e:
                    print(f"警告：裝置 {i} 移除失敗：{type(e).__name__}", file=sys.stderr)
        except Exception as e:  # 不印內容，避免把裝置網址寫進公開的執行紀錄
            print(f"警告：裝置 {i} 發送失敗：{type(e).__name__}", file=sys.stderr)
    return delivered


def call_api(api, token, path, body=None):
    headers = {"User-Agent": "stock-subscription", "Content-Type": "application/json", "Authorization": f"Bearer {token}"}
    req = urllib.request.Request(api + path, json.dumps(body).encode() if body else None, headers)
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def main():
    data = json.loads(DATA.read_text("utf-8"))
    gifts = json.loads(GIFTS.read_text("utf-8"))["items"] if GIFTS.exists() else []
    sent = json.loads(SENT.read_text("utf-8")) if SENT.exists() else []
    messages, keys = build(data, gifts, datetime.now(TAIPEI), set(sent))
    if not messages:
        print("沒有新的通知")
        return
    for m in messages:
        print(f"【{m['title']}】\n{m['body']}\n")
    key = os.environ.get("VAPID_PRIVATE_KEY", "").strip()
    token = os.environ.get("PUSH_API_TOKEN", "").strip()
    api = API_FILE.read_text("utf-8").strip() if API_FILE.exists() else ""
    if not key or not token or not api:
        print("（尚未設定 App 通知，未發送）")
        return
    try:
        subscriptions = call_api(api, token, "/devices")
    except (OSError, ValueError) as e:  # HTTPError 401：兩邊的 PUSH_API_TOKEN 不一致
        sys.exit(f"讀取裝置清單失敗：{getattr(e, 'code', type(e).__name__)}")
    if not subscriptions:
        print("（還沒有裝置開啟通知，未發送）")
        return
    if not send(subscriptions, key, messages, lambda s: call_api(api, token, "/unsubscribe", {"endpoint": s["endpoint"]})):
        sys.exit("所有裝置都發送失敗，下次再試")
    SENT.parent.mkdir(exist_ok=True)
    SENT.write_text(json.dumps((sent + keys)[-5000:], ensure_ascii=False, indent=0), "utf-8")


if __name__ == "__main__":
    main()
