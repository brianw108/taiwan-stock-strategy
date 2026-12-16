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

---

## 三、盤中三時段 LINE 推播（Cloudflare Worker 排程）

每日收盤後的推播走 GitHub Actions（上一節）；**盤中**的三次推播由 Cloudflare Worker 的排程（Cron Triggers）發送，台股交易日才推，週末與休市日自動跳過（休市日查證交所 OpenAPI）。

| 台北時間 | 內容 |
|---|---|
| 08:50 開盤前 | 今日重點標的（前一晚收盤算出的全壘打／進場標的）＋ 持股的 10 日線與出場線 |
| 12:00 午盤 | 用證交所即時報價接成今天這根 K 重算：持股是否跌破／站回 10 日線、標的是否仍符合 |
| 13:15 收盤前 | 依當下價格：該出場的持股、可加碼的持股、仍符合進場的標的（13:30 收盤前還來得及下單） |
| 美東 09:15 美股開盤前（台北 22:15，夏令 21:15） | 美股持股的 10 日線與出場線（昨收）＋ 美股今日標的 |
| 美東 10:30 美股開盤後 1 小時（台北 23:30，夏令 22:30） | 用 Yahoo 即時報價重算：美股持股是否跌破 10 日線、可加碼、標的是否仍符合 |

- 每個時段推兩則：第 1 則「💼 我的真實持股」（該市場的真實持股、未實現損益合計），第 2 則是模擬部位與今日標的。
- 台股時段只列台股、美股時段只列美股。美股休市日寫在 `worker/intraday.ts` 的 `US_HOLIDAYS`（目前到 2027 年，每年底要補）。
- 排程只用 3 個名額（免費方案每帳戶 5 個）：台股、美股盤中、美股收盤後各一個每 5 分鐘的排程，由程式比對時分決定時段。
- 出場規則：10 日線，收盤越過超過 1% 或連續 2 天越過，一次全出（做空鏡像）。
- 同一天同一時段只推一次；訊息最後註明「規則提示，非投資建議」。

### 收盤後自動模擬交易

| 時間 | 內容 |
|---|---|
| 台股 13:40（台北） | 用台股收盤價處理**模擬部位** |
| 美股 16:10（美東；台北 05:10，夏令 04:10） | 用美股收盤價處理**模擬部位** |

- **出場**：10 日線越過超過 1%，或連續 2 天越過 → 以收盤價全部出場。
- **加碼**：沒出場、當天又出現同方向進場訊號 → 以收盤價加碼一單位（＝最初進場股數）；一天最多一次、每筆最多 3 次；進場當天不加碼。
- 每筆成交都記錄日期、價格、股數與原因（例如「自動：跌破 10 日線…」「自動加碼：又出現同向進場訊號（全壘打）」），寫回雲端帳本，網站「部位」頁同步看得到，可直接當復盤紀錄。
- 真實持股不會被動到。有處理到部位時 LINE 會推一則「🤖 模擬交易自動執行」。
- 手動試跑（不改帳本）：`/run?slot=tw_auto` 或 `/run?slot=us_auto`。

### 設定 LINE 金鑰到 Worker

先照第二節第 1–4 步拿到 **Channel access token** 和 **User ID**（同一組即可），然後在終端機：

```bash
cd ~/Documents/Claude/選股/taiwan-stock-strategy/worker
```

```bash
npx wrangler secret put LINE_CHANNEL_ACCESS_TOKEN
```

```bash
npx wrangler secret put LINE_USER_ID
```

各自依提示貼上後按 Enter。設定後下一個時段就會開始推；沒設定時排程照跑但直接跳過，不會出錯。

> 若這台 Mac 的環境變數有別的 Cloudflare API Token（例如公司帳號），指令前面加 `env -u CLOUDFLARE_API_TOKEN`，才會用你個人帳號登入的身分。

### 手動測試

不用等排程，用密語呼叫（只回傳訊息、不推送）：

```bash
curl -H "Authorization: Bearer 你的密語" "https://stock-signal-worker.stock-signal-worker.workers.dev/run?slot=noon"
```

`slot` 可用 `open`、`noon`、`close`、`us_open`、`us_hour`、`tw_auto`、`us_auto`；加上 `&send=1` 會真的推到 LINE（同一天同時段推過就不再推）。
