"""用 LINE 官方帳號廣播申購提醒給所有好友。沒有設定金鑰時只印出內容，不發送也不記錄。"""
import json
import os
import sys
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "docs" / "data" / "data.json"
API = "https://api.line.me/v2/bot/message/broadcast"
SENT = ROOT / "state" / "sent.json"
TAIPEI = timezone(timedelta(hours=8))


def describe(x, prices):
    cost = x["finalPrice"] or x["price"]
    line = f"{x['code']} {x['name']}　承銷 {cost:g}" if cost else f"{x['code']} {x['name']}"
    p = prices.get(x["code"])
    if p and cost:
        line += f"，市價 {p['value']:g}（{(p['value'] / cost - 1) * 100:+.1f}%）"
    return line


def build(data, now, sent):
    """回傳 (訊息, 這次通知的 key)。"""
    today = now.strftime("%Y-%m-%d")
    sections = {"今天開始申購": [], "今天截止申購": [], "今天抽籤": [], "中籤率公布": []}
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
    text = "\n\n".join(f"【{k}】\n" + "\n".join(v) for k, v in sections.items() if v)
    return text, keys


def send(token, text):
    body = json.dumps({"messages": [{"type": "text", "text": text[:5000]}]}).encode()
    req = urllib.request.Request(API, body, {"Content-Type": "application/json", "Authorization": f"Bearer {token}"})
    try:
        urllib.request.urlopen(req, timeout=30).close()
    except urllib.error.HTTPError as e:  # 401：金鑰錯誤；429：超過當月免費則數
        sys.exit(f"LINE 發送失敗：HTTP {e.code}")
    except OSError as e:
        sys.exit(f"LINE 發送失敗：{type(e).__name__}")


def main():
    data = json.loads(DATA.read_text("utf-8"))
    sent = json.loads(SENT.read_text("utf-8")) if SENT.exists() else []
    text, keys = build(data, datetime.now(TAIPEI), set(sent))
    if not text:
        print("沒有新的通知")
        return
    print(text)
    token = os.environ.get("LINE_CHANNEL_ACCESS_TOKEN", "").strip()
    if not token:
        print("\n（尚未設定 LINE，未發送）")
        return
    send(token, text)
    print("\n已用 LINE 發送")
    SENT.parent.mkdir(exist_ok=True)
    SENT.write_text(json.dumps((sent + keys)[-500:], indent=0), "utf-8")


if __name__ == "__main__":
    main()
