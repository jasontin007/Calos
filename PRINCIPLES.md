# Design Principles

Calos 嘅持久取捨規則，按優先級排列；兩條原則衝突時，編號較細（較前）嗰條勝出。Agent 提出設計或方案前必讀本檔；修改本檔必須經 Jason 批准。

## P1 — 手動記餐永遠可用優先於 AI 自動化

**Rule:** When AI 便利性或自動化速度 conflicts with 離線／無同意／額滿情況下嘅手動記餐可用性, we choose 手動記餐永遠可用.
**Because:** Calos 係日常飲食紀錄工具，用戶唔可以因為未同意 AI、網路不穩、配額耗盡或供應商故障而記唔低一餐。
**Example:** 未核實帳戶條款配置（`AI_ACCOUNT_TERMS_VERIFIED=false`）、拒絕或撤回同意時，停用真 AI 並保留完整手動記餐同原文草稿，唔彈硬鎖阻擋儲存。

## P2 — 隱私與配額 Fail-Closed 優先於「盡力放行」

**Rule:** When 請求放行率或開發便利 conflicts with 隱私披露一致、配額硬上限或零上游偷跑, we choose Fail-Closed（拒絕轉交上游）.
**Because:** 付費 AI 上游請求會產生真金白銀成本，而且未匹配披露版本嘅資料外傳屬於私隱合規紅線。
**Example:** `RedisRestQuotaStore` 異常一律回 `503 QUOTA_STORE_UNAVAILABLE`、零上游呼叫；同意版本或供應商路由不符回 `409 AI_CONSENT_MISMATCH`；停用 OpenAI-compatible 400 與 Gemini SDK 自動重試。

## P3 — 單一已核實路由優先於多供應商靈活性

**Rule:** When 快速接入更多模型／供應商 conflicts with 每個路由都有已核實 App 私隱披露與帳戶設定, we choose 單一已核實路由.
**Because:** 容許任意字串或未核實路由會令 App 內私隱披露同實際資料流向脫節，增加審查與合規風險。
**Example:** 目前只啟用 `openrouter_qwen3_vl_235b` 並固定 `provider: { only: ["deepinfra", "parasail"], zdr: true, data_collection: "deny", allow_fallbacks: false }`；`google_gemini_api` 等未核實路由喺 App 維持禁用。

## P4 — 克制減法與去 AI 味優先於裝飾性特效

**Rule:** When 視覺花巧或塞入更多即時指標 conflicts with 格線對齊、單卡單焦點與易讀性, we choose 克制減法與柔和層次.
**Because:** 日常高頻使用嘅工具界面要一眼掃明重點，避免罐頭式粗體全大寫、冗餘膠囊同多層硬框帶嚟嘅視覺疲勞。
**Example:** KPI 卡片一次突出一個核心數字，使用自然句式大小寫（sentence case）同柔和底色層次，唔為每個副數字加框或粗體膠囊。

## P5 — 先刪後加與最小改動優先於預先抽象

**Rule:** When 為未來想像嘅需求預留複雜抽象 conflicts with 現有架構嘅最小可讀改動, we choose 最小改動與先刪後加.
**Because:** 額外抽象層會增加測試、覆核同除錯成本，亦令 `主力開發` 同 `獨立覆核` 更難查清改動影響範圍。
**Example:** 唔預先加入尚未核實嘅多供應商策略框架或額外分析後台，集中用最小改動完成 TestFlight 驗收缺口。

## P6 — 實機與真實依賴證據優先於口頭推測

**Rule:** When 快速宣稱完成 conflicts with 真實執行結果與邊界條件實測, we choose 實證驗證.
**Because:** 本機 mock 或純靜態檢查捉唔到 Redis Lua 併發、Expo production 環境變數內嵌或 iOS／Android 大字體與讀屏問題。
**Example:** 未喺真實 Redis／Lua 環境跑併發驗證、未喺實機完成深淺色＋130%–150% 大字體＋VoiceOver／TalkBack 檢查前，唔標記為 TestFlight 可提交。

## Changelog

- 2026-12-31 — Initial set initialized via `elemental-agent-skills` from Calos `docs/TESTFLIGHT_CHECKLIST.md` (2026-12-30) and Vault UI notes; awaiting Jason review before committing to `jasontin007/Calos`.
