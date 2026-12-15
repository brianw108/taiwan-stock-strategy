# 線圖訊號室｜相場式 × 老王

把兩套技術分析方法拆成可檢查的規則，每天收盤後自動掃描台股上市櫃與美股，並在 K 線圖上標出每個訊號「為什麼成立」。

- **相場師朗**《日本股神的線圖獲利法》：100 日線定方向、PPP、下半身、分歧、N大、鳥嘴、M 頭 W 底、9 的法則、股價關卡
- **老王（王倚隆）**《老王愛說笑》：5/10/月/季線與扣抵、四線糾結突破、分批出場階梯、大量 K、缺口、破前低、RSI 背離與鈍化

規則的完整定義與出處等級見 [docs/methodology.md](docs/methodology.md)，或網站內的「方法」頁。

## 功能

| 頁面 | 內容 |
|---|---|
| 選股 | 市場溫度（站上 100 日線比例、PPP 檔數）、「正中直球」候選、依訊號／流派／多空篩選、自選股、搜尋 |
| 個股 | K 線 + 均線 + 訊號標記 + 支撐壓力；相場式與老王各自的判讀結論；多空分數與每一分的理由；防守出場價位；訊號時間軸；**盤中試算**（輸入現價即時重算）；參數微調 |
| 練習 | 逐日回放、盲測出題、相場式「空-多」部位記法、損益與練習紀錄（存在瀏覽器） |
| 方法 | 40 個訊號的判斷條件、出處等級與資料限制 |

## 架構（免伺服器）

```
GitHub Actions（每日排程）
  ├─ 抓資料   src/pipeline/fetch-tw.ts   證交所 + 櫃買，每個交易日只打 2 次官方端點
  │           src/pipeline/fetch-us.ts   Yahoo Finance：美股清單 + 大盤指數
  ├─ 存原始行情到 market-data 分支（每天多一個檔，不污染程式碼歷史）
  ├─ 計算     src/pipeline/build.ts      用分析引擎算全市場摘要 → public/data/*.json
  └─ 部署     Vite 靜態網站 → GitHub Pages

src/engine/     分析引擎（純 TypeScript、無 I/O）。排程與瀏覽器共用同一份，
                所以首頁的掃描結果與個股頁的即時重算永遠一致。
src/web/        React 前端（lightweight-charts 繪圖）
tests/          引擎測試，含「不偷看未來」的性質測試
```

沒有後端、沒有資料庫：不會休眠、開啟即載入、零月費。自選股與練習紀錄存在瀏覽器 localStorage。

## 上線步驟（一次性）

1. 把這個分支合併到 `main`。
2. GitHub repo → **Settings → Pages → Build and deployment → Source** 選 **GitHub Actions**。
3. **Actions → 每日更新行情並部署 → Run workflow**。第一次會回補 450 個交易日（視來源速度約 30–90 分鐘），之後每天只抓當天，幾分鐘內完成。
4. 完成後網址是 `https://<帳號>.github.io/taiwan-stock-strategy/`。

之後每個交易日台北時間 18:10（台股）與隔日 06:40（美股）會自動更新。
舊版在 Render 上的前後端服務與 Neon 資料庫已不再使用，可以自行到各平台刪除。

## 本機開發

```bash
npm install
npm run data:fetch     # 抓行情到 market-data/（BACKFILL_DAYS=120 可以先抓少一點）
npm run data:build     # 產生 public/data/
npm run dev            # http://localhost:5173
npm test
```

## 調整

- 美股追蹤清單：`src/pipeline/us-symbols.ts`
- 訊號定義與權重：`src/engine/catalog.ts`（說明文字）、`src/engine/analyze.ts`（判斷邏輯）
- 預設參數：`src/engine/types.ts` 的 `DEFAULT_PARAMS`

## 已知限制

- 老王 2026 年影片（57 集）已用 NotebookLM 整理成規則（`docs/laowang-2026-notes.md`），是機器摘要、未逐集對照；與舊筆記衝突時以影片為準。
- 台股價格未做除權息還原。
- 尚未納入：盤中即時報價、籌碼面（外資／投信）、KD、MACD。

本工具僅供學習研究，不構成投資建議。
