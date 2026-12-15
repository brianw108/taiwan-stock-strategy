# 設定 LINE 推播與 Cloudflare 雲端同步

這兩項都要用你自己的帳號建立，程式已經寫好，照下面步驟做完就會啟用。
沒設定也不影響網站：沒有 LINE 金鑰就不推播，沒有雲端就只存在這台裝置。

---

## 一、Cloudflare 雲端同步（手機與電腦共用模擬交易／持股紀錄）

Worker 程式在 `worker/`，提供：

| 路徑 | 用途 |
|---|---|
| `GET /book`、`PUT /book` | 讀寫帳本（存在 KV），要帶密語 |
| `GET /quote?codes=2330,6488` | 台股盤中報價（代理證交所 mis 網站，上市、上櫃都可以） |

免費方案每天 10 萬次請求、KV 每天 1000 次寫入，個人使用綽綽有餘。

### 1. 註冊 Cloudflare

到 https://dash.cloudflare.com/sign-up 用 email 註冊（免費，不用綁信用卡）。

### 2. 安裝與登入

在終端機執行：

```bash
cd ~/Documents/Claude/選股/taiwan-stock-strategy/worker
```

```bash
npm install
```

```bash
npx wrangler login
```

會跳出瀏覽器，按「Allow」授權。

### 3. 建立 KV（存帳本的地方）

```bash
npx wrangler kv namespace create BOOK
```

畫面會印出一段像這樣的設定：

```
[[kv_namespaces]]
binding = "BOOK"
id = "a1b2c3d4e5f6..."
```

把那串 `id` 複製，貼到 `worker/wrangler.toml` 裡取代 `REPLACE_WITH_KV_ID`。

### 4. 設定密語

密語就像密碼，手機和電腦要填一樣的。請自己想一串**夠長、別人猜不到**的字（建議 20 字以上英數混合），不要用你其他網站的密碼。

```bash
npx wrangler secret put BOOK_KEY
```

依提示貼上密語後按 Enter。密語只存在 Cloudflare，不會出現在程式碼或 GitHub。

### 5. 部署

```bash
npx wrangler deploy
```

成功後會印出網址，例如 `https://stock-signal-worker.你的帳號.workers.dev`。

### 6. 在網站填入

打開網站 →「部位」頁 → 最下面「雲端同步」，填入：

- **網址**：上一步的 workers.dev 網址
- **密語**：第 4 步設的密語

按「儲存並同步」後顯示「已同步」就完成。手機（加到主畫面的 App）和電腦都要各填一次。

### 檢查與排錯

- 測試報價（不需密語）：瀏覽器打開 `你的網址/quote?codes=2330`，看到台積電的價格就代表 Worker 正常。
- 顯示「密語錯誤」：兩邊密語不一致，重新執行第 4 步或改網站上填的密語。
- 顯示「HTTP 404」以外的錯誤：確認 `wrangler.toml` 的 KV `id` 有換掉。
- 網站網址如果不是 `https://brianw108.github.io`，要改 `wrangler.toml` 的 `ALLOW_ORIGIN` 再部署一次。
- 想在本機測試：在 `worker/` 建立 `.dev.vars`，內容寫 `BOOK_KEY=任意測試密語`，再執行 `npm run dev`，網址用 `http://localhost:8787`。

---

## 二、LINE 推播（每天收盤後推送進場標的）

LINE Notify 已於 2025 年 3 月停止服務，改用 LINE 官方帳號的 Messaging API。
免費方案每月 200 則，本工具一天最多推 2 則（台股、美股各一），夠用。

### 1. 建立 LINE 官方帳號與 Messaging API channel

1. 到 https://developers.line.biz/console/ 用你的 LINE 帳號登入。
2. 建立 Provider（名稱隨意，例如「好球帶」）。
3. 在 Provider 底下建立 **Messaging API** channel（依指示會順便建立一個 LINE 官方帳號）。

### 2. 取得 Channel access token

channel 頁面 →「Messaging API」分頁 → 最下面「Channel access token (long-lived)」→ 按「Issue」，複製那串很長的字。

### 3. 取得你的 User ID

channel 頁面 →「Basic settings」分頁 → 最下面「Your user ID」（U 開頭、33 個字元），複製。

### 4. 加官方帳號為好友

「Messaging API」分頁上方有 QR Code，用手機 LINE 掃描加好友。**沒加好友收不到推播。**

### 5. 設進 GitHub Secrets

到 https://github.com/brianw108/taiwan-stock-strategy/settings/secrets/actions →「New repository secret」，新增兩個：

| Name | Value |
|---|---|
| `LINE_CHANNEL_ACCESS_TOKEN` | 第 2 步的 token |
| `LINE_USER_ID` | 第 3 步的 User ID |

### 6. 測試

到 GitHub repo 的「Actions」→「每日更新行情並部署」→「Run workflow」。跑完後 LINE 應該收到當天的進場標的。
同一天同一市場只會推一次（記錄在 `market-data` 分支的 `notified.json`），重跑不會重複推送。

### 推播內容

- ⚾💥 全壘打：老王進場訊號 + 100 日線同側且 PPP（逆PPP）
- ◎ 大方向同向：老王進場訊號 + 只有 100 日線同側
- ・其他：只有老王進場訊號

每個市場最多列 8 檔（全壘打優先），訊息最後附網站連結。
