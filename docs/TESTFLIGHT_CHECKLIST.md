# Calos TestFlight 準備清單（CALOS-P0-01，2026-12-23）

## 已完成（branch `calos-p0-quality`，建基於 meal-detail redesign）
- [x] Typecheck 全過（shared / api / mobile）；134 個測試全過
- [x] 餐點詳情未儲存離開攔截（返回掣／滑返／Android 返回）
- [x] ErrorBoundary：崩潰顯示可恢復畫面，唔外傳錯誤內容
- [x] 移除多餘 RECORD_AUDIO 權限（未有語音功能）
- [x] App icon + splash + adaptive icon（佔位設計，可換）
- [x] iOS buildNumber / Android versionCode；production autoIncrement
- [x] 後端健康檢查：`/api/v1/health` 正常（openai_compatible 模式）
- [x] 已核實：備份還原有 transaction、AI 失敗唔清空相片、錯誤分 timeout/quota、SQLite migration 用 user_version＋transaction＋索引
- [x] 私隱政策草稿 `docs/PRIVACY_POLICY_DRAFT.md`

## 提交前要 Jason 決定／提供
- [ ] Apple Developer Program 會籍是否有效
- [ ] App Store Connect 是否已開 Calos app（bundle ID `app.calos.mobile`），提供 ascAppId 以加 eas submit profile
- [ ] 私隱政策公開 URL（草稿要補聯絡電郵後發佈）
- [ ] 實機試一次核心流程：影相→估算→修正→儲存→重開仍在；詳情改嘢後滑返有攔截
- [ ] 批准 merge `calos-p0-quality` 入 main（正式合併需批准）
- [ ] 批准出新 production build 並 submit TestFlight（正式發布需批准）
- [ ] 內測名單（建議 5–15 人）同回饋收集方式

## Submit 步驟（批准後）
1. `eas build --platform ios --profile production`
2. eas.json 加 submit profile（ascAppId）後 `eas submit --platform ios --latest`
3. App Store Connect 填 TestFlight 測試說明、加內測員
