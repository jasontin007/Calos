# Calos TestFlight 準備與驗收清單（更新：2026-12-29）

## 已於本地工作副本完成（待獨立覆核與批准後再合併）
- [x] **配額硬上限與零自動重試**：
  - 裝置每日上限鎖定最高 `10` 次（`MAX_DEVICE_DAILY_QUOTA=10`，即使正式環境遺留 `DAILY_QUOTA=30` 亦不會放寬）；影相、標籤、文字、AI 微調共用額度，手動記餐免費。
  - `GLOBAL_DAILY_QUOTA` 全體硬上限涵蓋每次實際向 AI 發出嘅嘗試：已停用 OpenAI-compatible 400 `response_format` 自動重試及 Gemini SDK 自動重試（`retries: { strategy: 'none' }`），上限 1 實測最多發 1 次上游請求。本地配置模板（`apps/api/.dev.vars.example`、`apps/api/wrangler.toml`）已依 Jason 拍板設為 `GLOBAL_DAILY_QUOTA=50`（僅限本地／Workers 模板，Cloud Run 待部署，尚未於正式環境生效）。
  - 裝置與全體額滿狀態分開保存：設定頁查額只同步對應欄位，裝置剩額不會解除全體額滿；撤回同意亦不會誤解封；過重置時間後自動恢復。
- [x] **計數器校驗與安全停止（Fail-Closed）**：
  - `RedisRestQuotaStore` 完整校驗 Lua `EVAL`／`MGET`／`GET` 回傳結構與計數範圍，異常一律回 `503 QUOTA_STORE_UNAVAILABLE`、零上游呼叫。
  - 付費 AI 路徑只接受已驗證共用原子儲存（`distributed_atomic`）；`FileQuotaStore` 僅限本機模擬／mock 使用，並修正壞計數 fail-closed 與寫入前鎖權校驗。
- [x] **同意綁定、Expo 靜態配置與 OpenRouter 嚴格路由**：
  - 流動端同意配置（`EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL`、`EXPO_PUBLIC_AI_PROVIDER_ROUTE`、`EXPO_PUBLIC_AI_DISCLOSURE_VERSION`、`EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED`）改用 Expo 支援嘅靜態 `process.env.EXPO_PUBLIC_*` 讀取，實測 iOS／Android production Babel 轉換均正確內嵌，且無 `EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL` 時不會將一般 `EXPO_PUBLIC_API_BASE_URL` 自動當作已核實網址。
  - 同意綁定核實後端網址、已具備對應 App 私隱披露嘅註冊供應商路由 ID（目前僅 `openrouter_qwen3_vl_235b`；未有已核實 App 披露嘅路由如 `google_gemini_api` 及任意非空名稱一律喺 App 禁用及拒絕同意，保留手動）及披露版本 `2026-12-29-v2`；舊同意、改網址或改供應商立即失效且零傳送。
  - 後端對付費路由強制核對 `AI_DISCLOSURE_VERSION` 與 `CURRENT_AI_DISCLOSURE_VERSION` 一致（陳舊配置回 `503 AI_DISCLOSURE_VERSION_MISMATCH` 零轉交），並核對 `X-Calos-AI-Route` 與 `X-Calos-AI-Disclosure-Version`（缺失或不符回 `409 AI_CONSENT_MISMATCH` 且零轉交）。
  - OpenRouter 精確比對 `https://openrouter.ai`，固定送出 `provider: { only: ["deepinfra", "parasail"], zdr: true, data_collection: "deny", allow_fallbacks: false }` 並限已披露模型 `qwen/qwen3-vl-235b-a22b-instruct`。
  - 未核實帳戶條款配置（`AI_ACCOUNT_TERMS_VERIFIED=false` / `EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED=false`）時維持停用真 AI，手動記餐全功能可用。
- [x] **繁英私隱披露、微調附圖明示與競態修正**：
  - 明確披露隨機裝置 ID 只送往 Calos 後端計配額（不轉交 AI）、微調送出現有餐點明細／指令／語言及可能重傳草稿／已儲存餐相（送出前於微調欄上方明示）、保存／訓練／CSAM 強制安全例外／刪除及撤回。
  - 修正同意延遲寫入、連撳、轉手動／離頁／撤回競態及遲回覆。
- [x] **依賴鎖定檔與基礎品質**：`pnpm-lock.yaml` 僅增 `@react-native-community/datetimepicker@9.2.1` 相關段、ErrorBoundary、未儲存離開攔截、備份還原 transaction、SQLite migration。

## 啟用正式付費 AI 與提交 TestFlight 前必須由 Jason 核實／配置
- [ ] **OpenRouter 帳戶設定核實（4 項，缺一不可）**：
  1. `Private Input & Output Logging` 維持 **OFF**
  2. `OpenRouter Use of Inputs/Outputs`（1% 折扣）維持 **OFF**
  3. 容許訓練之供應商路由維持 **OFF**
  4. `ZDR`（`All other models`）設為 **`ZDR only`**
- [ ] **正式後端（Cloud Run）環境變數核對與設定（Cloud Run 待部署）**：
  - 移除或更正舊 `DAILY_QUOTA=30` 為 `DAILY_QUOTA=10`（程式已硬鎖上限 10）
  - 設定並部署由 Jason 拍板嘅測試期全體每日上限 `GLOBAL_DAILY_QUOTA=50`（目前僅落實於本地配置模板，Cloud Run 待部署，尚未生效）
  - 配置真實共用原子 Redis REST：`QUOTA_REDIS_REST_URL`、`QUOTA_REDIS_REST_TOKEN`
  - 設定 `TRUSTED_PROXY_MODE=cloud_run`
  - 完成上述 OpenRouter 4 項核實後，先將後端 `AI_ACCOUNT_TERMS_VERIFIED=true` 與流動端 `EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED=true`、`EXPO_PUBLIC_AI_PROVIDER_ROUTE=openrouter_qwen3_vl_235b`、`EXPO_PUBLIC_AI_DISCLOSURE_VERSION=2026-12-29-v2`、`EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL` 設為正式網址
- [ ] **私隱政策正式公開**：於 `docs/PRIVACY_POLICY_DRAFT.md` 補齊真實聯絡電郵（不可填假資料）並發佈至公開 HTTPS URL，填入 App Store Connect
- [ ] **真本地／預備環境實測**：
  - 在有真實 Redis / Lua 環境驗證 `REDIS_ATOMIC_QUOTA_LUA` 與多實例併發（本機測試環境無安裝 `redis-server`／`lua`）
  - iOS／Android 實機測試：影相→同意→估算→微調附圖提示→儲存→重開；拒絶同意／撤回→手動保留原文→揀日期時間→儲存；深淺色及 130%–150% 大字體
  - Apple Developer Program 會籍、`ascAppId` 與 EAS 雲端建置（`eas build --platform ios --profile production`）
- [ ] **正式批准流程**：獨立覆核通過 → Jason 批准 commit/merge 入 `main` → 部署更新後端 → 提交 TestFlight
