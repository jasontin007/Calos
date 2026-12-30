# Project Goals

Calos 嘅成功衡量標準（整體與子系統），每項目標都必須齊備 Metric、Baseline、Target、Guardrail 同 Method。目標衝突時按順序優先。

## Project goals

### G1 — 配額硬上限與 Fail-Closed 零越界

- **Metric:** 上游付費 AI 呼叫喺超額／商店異常／披露不符情況下嘅越界次數，以及 `DAILY_QUOTA` / `GLOBAL_DAILY_QUOTA` 實測上限
- **Baseline:** 本地工作副本已鎖定 `MAX_DEVICE_DAILY_QUOTA=10`、`GLOBAL_DAILY_QUOTA=50`（模板）、零自動重試並通過 mock 測試；真實 Redis Lua 併發與 Cloud Run 部署未測（2026-12-30）
- **Target:** 正式環境（Cloud Run + 真 Upstash Redis）實測超額／異常／不同意情境下越界呼叫為 `0` 次，且單次分析上限 1 時最多發 `1` 次上游請求 by TestFlight 提交前
- **Guardrail:** 任何情境下手動記餐（離線、未同意、額滿、商店異常）失敗率不得高於 `0%`，且不得因配額異常阻擋本地 SQLite 儲存
- **Method:** 在真實 Redis / Lua 環境執行併發測試並核對 Cloud Run `2026-12-30-v3` 環境變數與上游請求日誌

### G2 — TestFlight 私隱與合規門檻全數核實

- **Metric:** `docs/TESTFLIGHT_CHECKLIST.md` 內啟用正式 AI 與提交 TestFlight 前之未核實項目數
- **Baseline:** 5 大待核實／待部署項目未完成（OpenRouter 4 項帳戶設定、Cloud Run `2026-12-30-v3` 部署、GitHub Pages `/privacy/` 啟用、真 Redis 與實機測試、正式批准流程）（2026-12-30）
- **Target:** OpenRouter 4 項設定確認 OFF／`ZDR only`、`https://jasontin007.github.io/Calos/privacy/` 免登入回 `HTTP 200`、未核實阻擋項歸 `0` by TestFlight 提交前
- **Guardrail:** 不得將未獲核實嘅供應商路由（例如 `google_gemini_api`）設為 App 內可同意選項，亦不得跳過獨立覆核直接合併或發布
- **Method:** 逐項核對 `docs/TESTFLIGHT_CHECKLIST.md`、OpenRouter 帳戶控制台截圖與 `curl -I https://jasontin007.github.io/Calos/privacy/`

### G3 — iOS／Android 實機核心流程與無障礙可用

- **Metric:** 實機端到端驗收清單通過數（同意估算微調儲存重開、拒絕撤回轉手動保留原文、深淺色、130%–150% 大字體、VoiceOver／TalkBack）
- **Baseline:** 本地靜態檢查及 Expo iOS／Android production Babel `EXPO_PUBLIC_*` 內嵌轉換已測；真機完整流程與讀屏未測（2026-12-30）
- **Target:** iOS 與 Android 實機全數核心流程 100% 通過，且設定列同時讀出標題與現況值 by TestFlight 提交前
- **Guardrail:** 不得出現未儲存離開無攔截、遲回覆覆蓋撤回狀態，或備份還原破壞現有本地 SQLite 資料
- **Method:** 依 `docs/TESTFLIGHT_CHECKLIST.md` 於實體 iOS／Android 裝置執行手動走查並留存深淺色與大字體截圖

## Subsystem goals

### apps/api（後端配額與路由）→ serves G1

- **Metric:** 錯誤披露版本（`503 AI_DISCLOSURE_VERSION_MISMATCH`）與錯誤同意標頭（`409 AI_CONSENT_MISMATCH`）之攔截準確率
- **Baseline:** 單元測試與本機模擬已驗證攔截並零轉交；Cloud Run 仍待升級至 `2026-12-30-v3`（2026-12-30）
- **Target:** Cloud Run 部署後，缺失或不符版本／路由之請求 100% 回 `409` / `503` 且零上游轉交 by Cloud Run 部署完成日
- **Guardrail:** 裝置剩額查詢不得誤解封全體額滿狀態，且 IP 限流鍵（120 秒）與配額鍵（25 小時）不得轉交 AI 供應商
- **Method:** 對預備／正式 Cloud Run endpoint 發送刻意缺漏與舊版本標頭之請求並核對回應碼與上游零呼叫

### apps/mobile（流動端同意與界面）→ serves G3

- **Metric:** Production Babel 轉換下靜態 `process.env.EXPO_PUBLIC_*` 內嵌成功率與 UI 去 AI 味走查項通過率
- **Baseline:** `EXPO_PUBLIC_AI_*` 靜態內嵌已於 iOS／Android production Babel 實測通過；UI 深淺色與大字體真機截圖待補（2026-12-30）
- **Target:** EAS production build 內正確內嵌核實網址、`openrouter_qwen3_vl_235b` 及 `2026-12-30-v3`，無 `EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL` 時零自動退回一般 `EXPO_PUBLIC_API_BASE_URL` by EAS production build
- **Guardrail:** 手動記餐於任何同意狀態、延遲寫入或連撳競態下均不得遺失原文或閃退
- **Method:** 檢視 EAS production build 行為與實機截圖，並對照 `PRINCIPLES.md` P1、P4

## Met goals

- 2026-12-30 — 本地依賴與基礎安全防線（`pnpm-lock.yaml` 範圍收斂、ErrorBoundary、未儲存離開攔截、備份還原 transaction、SQLite migration）已完成於本地工作副本，待獨立覆核與合併（來源：`docs/TESTFLIGHT_CHECKLIST.md`）。
