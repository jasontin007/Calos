# Calos TestFlight 準備與驗收清單（更新：2026-12-30）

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
  - 同意綁定核實後端網址、已具備對應 App 私隱披露嘅註冊供應商路由 ID（目前僅 `openrouter_qwen3_vl_235b`；未有已核實 App 披露嘅路由如 `google_gemini_api` 及任意非空名稱一律喺 App 禁用及拒絕同意，保留手動）及披露版本 `2026-12-30-v3`；舊同意、改網址或改供應商立即失效且零傳送。
  - 後端對付費路由強制核對 `AI_DISCLOSURE_VERSION` 與 `CURRENT_AI_DISCLOSURE_VERSION` 一致（陳舊配置回 `503 AI_DISCLOSURE_VERSION_MISMATCH` 零轉交），並核對 `X-Calos-AI-Route` 與 `X-Calos-AI-Disclosure-Version`（缺失或不符回 `409 AI_CONSENT_MISMATCH` 且零轉交）。
  - OpenRouter 精確比對 `https://openrouter.ai`，固定送出 `provider: { only: ["deepinfra", "parasail"], zdr: true, data_collection: "deny", allow_fallbacks: false }` 並限已披露模型 `qwen/qwen3-vl-235b-a22b-instruct`。
  - 未核實帳戶條款配置（`AI_ACCOUNT_TERMS_VERIFIED=false` / `EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED=false`）時維持停用真 AI，手動記餐全功能可用。
- [x] **繁英私隱披露、Upstash Redis 說明、GitHub Pages 靜態頁與 App 內連結**：
  - 明確披露隨機裝置 ID 及用戶端 IP 送往 Calos 後端並寫入／查詢 **Upstash Redis**（含同意後查詢配額，計入 IP 限流但不扣每日 AI 分析次數；配額鍵 25 小時／IP 鍵 120 秒自動過期，不代表供應商營運日誌保留期；絕不轉交 AI 供應商）、微調送出現有餐點明細／指令／語言及可能重傳草稿／已儲存餐相（送出前於微調欄上方明示）、OpenRouter 已核實 4 項設定、CSAM 篩查例外與不承諾跨層絕對零保留。
  - 補齊聯絡電郵 `jasonfan0311@gmail.com` 與公開網址 `https://jasontin007.github.io/Calos/privacy/`，備妥 `docs/privacy/index.html`、`docs/index.html` 與 `docs/.nojekyll`（GitHub Pages 待 push 後啟用）。
  - 於「設定」主清單、「設定 → AI 私隱與同意」及 `AiConsentModal` 加入可點擊公開私隱政策連結及聯絡電郵；披露版本升至 `2026-12-30-v3`。
  - 修正同意延遲寫入、連撳、轉手動／離頁／撤回競態及遲回覆。
- [x] **依賴鎖定檔與基礎品質**：`pnpm-lock.yaml` 僅增 `@react-native-community/datetimepicker@9.2.1` 相關段、ErrorBoundary、未儲存離開攔截、備份還原 transaction、SQLite migration。

## 啟用正式付費 AI 與提交 TestFlight 前必須由 Jason 核實／配置
- [ ] **OpenRouter 帳戶設定核實（4 項，缺一不可）**：
  1. `Private Input & Output Logging` 維持 **OFF**
  2. `OpenRouter Use of Inputs/Outputs`（1% 折扣）維持 **OFF**
  3. 容許訓練之供應商路由維持 **OFF**
  4. `ZDR`（`All other models`）設為 **`ZDR only`**
- [ ] **正式後端（Cloud Run）環境變數更新與 `2026-12-30-v3` 部署（Cloud Run 待部署）**：
  - 保留已驗證設定：`DAILY_QUOTA=10`、`GLOBAL_DAILY_QUOTA=50`、`QUOTA_REDIS_REST_URL`、`QUOTA_REDIS_REST_TOKEN`、`TRUSTED_PROXY_MODE=cloud_run`、`AI_ACCOUNT_TERMS_VERIFIED=true`
  - 獲批後將 Cloud Run `AI_DISCLOSURE_VERSION` 由舊版升級部署為 `2026-12-30-v3`，並確認流動端 `eas.json` 同為 `EXPO_PUBLIC_AI_DISCLOSURE_VERSION=2026-12-30-v3`、`EXPO_PUBLIC_AI_PROVIDER_ROUTE=openrouter_qwen3_vl_235b`、`EXPO_PUBLIC_AI_ACCOUNT_TERMS_VERIFIED=true`、`EXPO_PUBLIC_AI_VERIFIED_BACKEND_URL=https://calos-api-148075603139.asia-east1.run.app`
- [ ] **GitHub Pages 私隱政策正式啟用與實測**：push 前確認 `main /docs` 會一併發布 `docs/` 內其他文件（`IMPLEMENTATION_PLAN.md`、`PRIVACY_POLICY_DRAFT.md`、`TESTFLIGHT_CHECKLIST.md`）之發布範圍；push 後於 `jasontin007/Calos` 啟用 GitHub Pages（`main` `/docs`），實測 `https://jasontin007.github.io/Calos/privacy/` 免登入回 `HTTP 200`，再填入 App Store Connect 與 Google Play Console
- [ ] **真本地／預備環境實測**：
  - 在有真實 Redis / Lua 環境驗證 `REDIS_ATOMIC_QUOTA_LUA` 與多實例併發（本機測試環境無安裝 `redis-server`／`lua`）
  - iOS／Android 實機測試：影相→同意→估算→微調附圖提示→儲存→重開；拒絶同意／撤回→手動保留原文→揀日期時間→儲存；深淺色、130%–150% 大字體，以及 VoiceOver／TalkBack 讀屏檢查（確認設定列同時讀出標題同現況值）
  - Apple Developer Program 會籍、`ascAppId` 與 EAS 雲端建置（`eas build --platform ios --profile production`）
- [ ] **正式批准流程**：獨立覆核通過 → Jason 批准 commit/merge 入 `main` → 部署更新後端 → 提交 TestFlight
