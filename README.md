# 股票申購

顯示台股公開申購、溢價差、歷史中籤率與股東會紀念品的 iPhone 網頁 App。

- `scripts/fetch.py`：抓證交所與櫃買中心資料，寫入 `docs/data/data.json`
- `scripts/gifts.py`：抓公開資訊觀測站的股東會與紀念品，寫入 `docs/data/gifts.json`
- `scripts/txo.py`：抓期交所台指選擇權，算預估結算區間與命中紀錄，寫入 `docs/data/txo.json`
- `scripts/notify.py`：App 推播提醒（開始、截止、抽籤、中籤率公布、新的股東會紀念品）
- `scripts/make_push_key.py`：產生推播金鑰，只需執行一次
- `worker/`：Cloudflare Worker，記錄哪些裝置要收通知；網址寫在 `docs/push-api.txt`
- `docs/`：App 畫面
- `.github/workflows/update.yml`：平日定時更新、通知並發布

## 在電腦上執行

    python3 scripts/fetch.py
    python3 -m http.server 8123 --directory docs

## 放上 GitHub

1. 建立 repo 並推送到 `main`。
2. Settings → Pages → Source 選 **GitHub Actions**。
3. Settings → Secrets and variables → Actions，新增 `VAPID_PRIVATE_KEY`（執行 `make_push_key.py` 後在剪貼簿）和 `PUSH_API_TOKEN`（與雲端服務的 `ADMIN_TOKEN` 相同）。
4. Actions → 更新資料並發布 → Run workflow。
5. iPhone 用 Safari 開啟網址 → 分享 → 加入主畫面。
