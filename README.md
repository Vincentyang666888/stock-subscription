# 股票申購

顯示台股公開申購、溢價差與歷史中籤率的 iPhone 網頁 App。

- `scripts/fetch.py`：抓證交所與櫃買中心資料，寫入 `docs/data/data.json`
- `scripts/notify.py`：LINE 提醒（開始、截止、抽籤、中籤率公布）
- `docs/`：App 畫面
- `.github/workflows/update.yml`：平日定時更新、通知並發布

## 在電腦上執行

    python3 scripts/fetch.py
    python3 -m http.server 8123 --directory docs

## 放上 GitHub

1. 建立 repo 並推送到 `main`。
2. Settings → Pages → Source 選 **GitHub Actions**。
3. Settings → Secrets and variables → Actions，新增 `LINE_CHANNEL_ACCESS_TOKEN`（LINE 官方帳號的 Messaging API 金鑰）。
4. Actions → 更新資料並發布 → Run workflow。
5. iPhone 用 Safari 開啟網址 → 分享 → 加入主畫面。
