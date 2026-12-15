# 交接說明（雲端 session → Claude 桌面版）

更新日：2026-12-15。接手的 session 請先讀完這份再動手。

## 一句話現況

舊的「台股策略選股系統」（FastAPI + Next.js + Render）已整個打掉，重寫成免伺服器的
**線圖訊號室**（相場式 × 老王）。程式已完成並在本機驗證，但**還沒推上 GitHub、還沒上線**。

## 程式碼在哪裡

雲端 session 沒有這個 repo 的 GitHub 寫入權限（push 一律 403），所以成果是用檔案交接的：

- `線圖訊號室-commits.bundle`：分支 `claude/friendly-noether-gd3tke` 上、`main` 之後的所有 commit
- `線圖訊號室-source.zip`：同一份程式碼的純檔案快照（備用）

在本機既有的 clone 裡取回分支：

```bash
git fetch /path/to/線圖訊號室-commits.bundle claude/friendly-noether-gd3tke:claude/friendly-noether-gd3tke
git checkout claude/friendly-noether-gd3tke
git push -u origin claude/friendly-noether-gd3tke
```

## 待辦（依優先順序）

1. **推上 GitHub**：照上面三行指令。
2. **補老王 2026 影片的方法**（使用者最在意的一項，尚未完成）：
   - 用使用者的瀏覽器開 notebooklm.google.com，建立筆記本，把「老王愛說笑」近 6 個月的
     YouTube 影片加為來源（頻道 id `UCvnLmiWt_zIVIh0zUm_j4Hw`，節目「老王不只三分鐘」）。
   - 已知集數日期（2026）：06/23、07/17、08/06、08/17、08/25、09/11、09/15、09/18、10/02、10/08、
     10/13、10/16、10/20、10/27、10/30、11/03、11/06、11/10、11/13、11/17、11/20、11/27、12/01、12/04、
     12/11（`https://youtu.be/D8KP2W-Igns`）。其餘連結要到頻道頁取得。
   - 提問用的 prompt 見本檔最後一節。
   - 拿到答案後：新增或修正 `src/engine/catalog.ts`（訊號說明、出處等級）與
     `src/engine/analyze.ts`（判斷邏輯），更新 `docs/methodology.md` 與 `src/web/pages/Method.tsx`
     裡「影片逐字稿無法取得」的說明，補測試，跑 `npm test`。
3. **上線**：合併到 `main` → repo Settings → Pages → Source 選 **GitHub Actions** →
   Actions 手動執行「每日更新行情並部署」。第一次回補 450 個交易日約 30–90 分鐘。
   Pages 尚未啟用（`has_pages: false`）。這個 workflow 還沒在 GitHub 上實際跑過。
4. **舊服務清理**（使用者自己決定）：Render 上的前後端與 Neon 資料庫已不再使用。
5. **第二階段**（使用者已確認要做，但排在後面）：盤中即時報價。
   `mis.twse.com.tw` 沒有 CORS，需要一個代理（例如 Cloudflare Worker）；引擎是純函式，
   把盤中那根 K 接在最後即可重算，個股頁的「盤中試算」已是這個做法的手動版。

## 使用者已做的決定

- 介面與架構全部重新設計，不沿用舊的。
- 架構：免伺服器靜態網站（GitHub Actions 抓資料 + GitHub Pages）。
- 範圍：台股上市＋上櫃、美股、模擬交易／練習回放。「大盤與籌碼」沒有選（目前只有指數卡片）。
- 「動態」：先做收盤後每日更新，盤中即時第二階段。
- 舊工具的痛點（四項全選）：太慢常掛、訊號太單薄、介面難用、看不到分析過程。

## 架構速覽

```
src/engine/     分析引擎（純 TS、無 I/O）：types / indicators / catalog（40 個訊號）/ analyze
src/pipeline/   fetch-tw（證交所+櫃買）、fetch-us（Yahoo：美股 78 檔 + 4 指數）、build
src/web/        Vite + React：Dashboard / Stock / Replay / Method，圖表用 lightweight-charts v4
tests/          vitest，11 項，含「不偷看未來」性質測試
.github/workflows/daily.yml   每日排程；原始行情存在 market-data 分支
docs/methodology.md           兩套方法的規則與出處等級
```

本機開發：`npm install` → `npm run data:fetch`（可加 `BACKFILL_DAYS=120`）→ `npm run data:build` → `npm run dev`。

## 驗證過與沒驗證過的

- 驗證過：型別檢查、11 項測試、瀏覽器實測四個頁面（桌機與手機寬度）、
  台股 146 個交易日 2,347 檔、美股完整 2 年資料。
- 沒驗證過：GitHub Actions workflow 實際執行、GitHub Pages 部署、
  300 日線在真實台股資料上的表現（本機只回補到 287 天）。

## 已知問題與要誠實告知使用者的事

- **訊號在歷史資料上沒有顯示優勢**：美股 2 年、10 日後報酬，「正中直球」做多 +0.44%／上漲 51%，
  對照組（任意一天）+0.64%／50%。台股尚未做同樣檢查。個股頁有「歷史驗證」表可逐檔查看。
- **「正中直球」在普跌行情不夠挑**：12/14 台股均量 ≥500 張的 968 檔中，做空候選 322 檔。
  定義是自訂近似（`analyze.ts` 的 `score()`），可以收緊。
- 相場的書沒有逐頁對照，規則來自書介、官方網站用語解說與讀者心得；書中沒數字的地方用預設值。
- 台股價格未做除權息還原。指數走 Yahoo，日期可能比個股晚一天。
- 資料來源注意：櫃買請用 `afterTrading/otc?type=EW`（146KB）；`dailyQuotes` 端點含權證、
  一次 2MB 且很慢。證交所非交易日回「很抱歉，沒有符合條件的資料」。
- 在有 proxy 的環境跑 Node 抓資料要設 `NODE_USE_ENV_PROXY=1`（本機通常不需要）。

## 給 NotebookLM 的 prompt

```
請根據所有來源，整理老王（王倚隆）的技術分析方法，要能寫成程式規則，不要只講觀念。請分項回答，每項附上出自哪一集：

1. 均線：他用哪幾條（5/10/20/60/週線？），各自的用途；「一條線」指的是哪條、怎麼用；扣抵值怎麼看。
2. 進場條件：他說可以買的具體條件（站上哪條線、突破什麼、量要多少）。
3. 出場與停損：跌破哪條線賣多少、「破前低」怎麼定義、什麼情況可以不砍。
4. 大量 K 與「天量套牢」：怎樣算大量、高低點怎麼用、套牢區怎麼判斷解套。
5. 假突破、破底、翻多、搶反彈：他各自的判斷標準與確認方式。
6. 缺口：哪些缺口重要、回補怎麼解讀。
7. 指標：RSI、KD、MACD 有沒有用，參數與用法。
8. 籌碼：外資、投信、融資各看什麼，對應哪條均線。
9. 大盤與個股：他怎麼判斷大盤多空，再決定個股操作。
10. 他反覆強調的口訣與紀律。

有明確數字的請列出數字；他沒講數字的請寫「未說明」，不要自行補。
```
