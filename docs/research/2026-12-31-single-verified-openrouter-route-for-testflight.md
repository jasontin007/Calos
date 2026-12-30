# Research: TestFlight 階段採用單一已核實 OpenRouter 路由（暫停 `google_gemini_api`）

- **Date:** 2026-12-31
- **Verdict:** adopt
- **Ask from:** Calos TestFlight 驗收與私隱披露整理（`docs/TESTFLIGHT_CHECKLIST.md`，2026-12-30）

## Claim

於 TestFlight 階段將 App 內可同意嘅付費 AI 路由鎖定為單一已核實路由 `openrouter_qwen3_vl_235b`（並停用未具備對應 App 披露嘅 `google_gemini_api` 同任意字串名稱），可滿足 G2（合規阻擋項收斂）且不違反 P1（手動記餐永遠可用）、P2（Fail-Closed）、P3（單一已核實路由）。

## Principles check

- 涉及 P1（手動記餐永遠可用）：禁用未核實路由後，手動記餐全功能保留可用。
- 涉及 P2（隱私與配額 Fail-Closed）：後端對不符 `X-Calos-AI-Route` 或 `X-Calos-AI-Disclosure-Version` 嘅請求一律回 `409 AI_CONSENT_MISMATCH` 且零轉交；陳舊 `AI_DISCLOSURE_VERSION` 回 `503 AI_DISCLOSURE_VERSION_MISMATCH`。
- 涉及 P3（單一已核實路由）：OpenRouter 固定送出 `provider: { only: ["deepinfra", "parasail"], zdr: true, data_collection: "deny", allow_fallbacks: false }` 並限模型 `qwen/qwen3-vl-235b-a22b-instruct`。

## Goals check

- Goal served, by ID (G2), target metric + baseline: TestFlight 未核實私隱與合規阻擋項（2026-12-30 基線為 5 大待核實項，目標歸 `0`）。
- Guardrails at risk: 單一供應商如故障或限流可能影響 AI 分析可用性，但 P1 護欄（手動記餐失敗率 `0%`）必須維持不變；並須遵守 G1（超額／異常零越界呼叫）。

## Cheapest falsifying check

- 核對 `docs/TESTFLIGHT_CHECKLIST.md`（2026-12-30）對 `openrouter_qwen3_vl_235b`、`google_gemini_api`、Expo production Babel 靜態 `EXPO_PUBLIC_*` 內嵌及 `409` / `503` 攔截嘅實測紀錄。
- 預設判定門檻：如 App 仍容許任意非空路由字串或未核實路由送出上游，則 `reject`；如僅接受單一已核實路由且拒絕時零轉交、手動可用，則 `adopt`。

## Evidence

- 觀察事實（來源：`jasontin007/Calos` `docs/TESTFLIGHT_CHECKLIST.md`，更新 2026-12-30）：
  - 流動端僅容許註冊且已具備對應 App 披露嘅路由 ID `openrouter_qwen3_vl_235b`；`google_gemini_api` 及任意非空名稱一律於 App 禁用並拒絕同意，保留手動。
  - OpenRouter 精確比對 `https://openrouter.ai`，固定 `provider: { only: ["deepinfra", "parasail"], zdr: true, data_collection: "deny", allow_fallbacks: false }`。
  - 靜態 `process.env.EXPO_PUBLIC_*` 已實測於 iOS／Android production Babel 轉換內嵌成功。
- 尚未確認（必須於 TestFlight 前補驗）：
  - OpenRouter 帳戶控制台 4 項設定（`Private Input & Output Logging`、`Use of Inputs/Outputs`、容許訓練路由、`ZDR only`）待 Jason 親核。
  - 真實 Redis / Lua 併發與 Cloud Run `2026-12-30-v3` 部署尚未實測。

## Verdict and next step

- **Verdict: `adopt`** — 維持單一已核實 OpenRouter 路由並禁用 `google_gemini_api`，直至後者完成完整帳戶條款與 App 私隱披露核實，再另開新研究筆記重評。
- 下一步：由 Jason 親核 OpenRouter 4 項帳戶設定，並安排真 Redis / Lua 併發測試及 Cloud Run `2026-12-30-v3` 部署。
