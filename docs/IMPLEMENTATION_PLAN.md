# Calos 詳細實作規劃書

> **App 名稱**：Calos（暫定）
> **版本目標**：MVP v1.0（本機優先免登入 + AI 食物拍照估算 + 飲食控制閉環）
> **最後更新**：2026-12-16

---

## 1. 專案總覽與產品定位

**Calos** 是一款以「**隨手拍照、秒級拆解熱量、長期穩定控管飲食**」為核心體驗的跨平台行動應用程式。針對亞洲／中式外食（便當、麵食、手搖飲、早餐店、超商鮮食）與國際料理進行視覺辨識最佳化，同時兼顧隱私保護、零帳號門檻與低營運成本。

### 1.1 四大設計原則

1. **本機優先與免登入（Local-First）**：所有餐點紀錄、照片縮圖、體重日誌與目標設定皆存於手機本機 SQLite，開啟即用、離線可查，且完全免除雲端圖床儲存費用。
2. **高信任度 AI 雙軌修正**：不把 AI 單次估算當成絕對真理，辨識後提供預覽確認頁，支援「快速倍率與數值手動微調」及「一句話請 AI 重新估算」雙軌校正。
3. **雙語與雙制原生支援**：內建繁體中文與 English 即時切換，支援公制（`kg / cm / g / kcal`）與英制（`lb / ft-in / oz / kcal`），AI 回傳語言與使用者介面自動同步。
4. **成本與隱私可控**：透過輕量 Hono 後端代理呼叫 Gemini API，保護 API 金鑰不外洩；結合前端壓縮、匿名裝置 UUID 每日配額與 IP 限流控管成本，並內建 Mock 模式方便無金鑰開發測試。

### 1.2 確認規格總表

| 面向 | 確認規格 |
| :--- | :--- |
| **前端平台** | React Native (Expo + TypeScript)，支援 iOS 與 Android，Windows 可透過 Expo Go 掃描 QR Code 實機測試 |
| **資料儲存** | 本機 SQLite（免登入、離線可用）+ 本機壓縮縮圖（約 60–100 KB／張） |
| **後端代理** | Monorepo 內建 Hono (TypeScript)，開發時本機啟動供區網連線，上線可零改造部署至 Cloudflare Workers |
| **AI 辨識引擎** | Gemini 多模態模型（Structured JSON 輸出），透過 `@google/genai` Interactions API 呼叫 |
| **營養追蹤粒度** | 逐項食物拆解 + 整餐與單品熱量（`kcal`）及三大營養素（蛋白質、碳水化合物、脂肪） |
| **記錄輸入管道** | 相機拍照／相簿上傳（可附文字備註，支援一般餐點與包裝營養標示表）、純文字 AI 估算、常用／歷史餐點一鍵再記 |
| **確認與修正流程** | 儲存前預覽確認頁，支援倍率（`0.5x / 1x / 1.5x`）、手動編輯克數／數值／增刪品項，以及一句話請 AI 重算 |
| **飲食控制模組** | BMR / TDEE 智慧問卷引導（可隨時手動覆寫）、今日剩餘熱量圓環儀表板、歷史日曆、週／月趨勢圖與 Streak、體重折線圖、三餐本機推播提醒 |
| **語言與單位** | 繁體中文 / English 雙語切換（i18n）；公制 / 英制切換；均衡優化國際料理與亞洲日常外食 |
| **備份與匯出** | JSON 完整備份與還原、CSV 飲食紀錄匯出（含 UTF-8 BOM） |
| **視覺設計風格** | 現代極簡健康風（淺色為主，支援跟隨系統或手動切換深色模式） |
| **防濫用與測試** | 首次啟動產生匿名裝置 UUID + 每日 30 次辨識額度上限 + IP 速率限制 + 無 API Key 時啟用開發 Mock 模式 |

---

## 2. 系統架構與 Monorepo 目錄規劃

### 2.1 系統架構圖

```mermaid
flowchart TD
    User["使用者 (iOS / Android)"] --> Mobile["apps/mobile (Expo React Native)"]
    Mobile --> LocalDB["本機 SQLite (餐點 / 目標 / 體重 / 提醒)"]
    Mobile --> LocalFS["本機 FileSystem (壓縮食物縮圖)"]
    Mobile --> Shared["packages/shared (型別 / Zod Schema / TDEE / 換算)"]

    Mobile -- "HTTPS: 壓縮 JPEG + X-Device-Id" --> API["apps/api (Hono TypeScript 代理)"]
    API --> Shared
    API --> Guard["防護層 (Payload 檢查 / IP 限流 / 每日 30 次配額)"]
    Guard -- "開發或無 Key" --> Mock["內建 Mock 引擎 (擬真多語系 JSON)"]
    Guard -- "正式 / 有 GEMINI_API_KEY" --> Gemini["Gemini Interactions API (@google/genai)"]
```

### 2.2 Monorepo 工具鏈與目錄樹

採用 `pnpm` workspaces 管理 Monorepo，確保 `apps/mobile` 與 `apps/api` 共用同一份 TypeScript 型別、Zod Schema、營養素加總規則與常量設定。

```text
calos/
├── package.json                       # Workspace 根目錄腳本 (dev, test, typecheck)
├── pnpm-workspace.yaml                # packages/* 與 apps/* 設定
├── tsconfig.base.json                 # 共用嚴格 TypeScript 設定
├── docs/
│   └── IMPLEMENTATION_PLAN.md         # 本實作規劃書
├── packages/
│   └── shared/                        # @calos/shared 共用核心套件
│       ├── package.json
│       ├── tsconfig.json
│       └── src/
│           ├── index.ts
│           ├── schemas/
│           │   ├── analysis.ts        # AI 辨識請求／回應 Zod Schema 與 JsonSchema
│           │   ├── meal.ts            # 餐點、單品、常用餐點型別
│           │   ├── profile.ts         # 個人目標與體重型別
│           │   └── backup.ts          # JSON 備份檔案格式 (schemaVersion: 1)
│           ├── nutrition/
│           │   ├── tdee.ts            # Mifflin-St Jeor BMR/TDEE 與三大營養素目標演算法
│           │   ├── meal-math.ts       # 單品倍率重算與整餐總和 Single Source of Truth
│           │   ├── streak.ts          # 連續達標天數 (Streak) 計算
│           │   └── units.ts           # 公制 / 英制純函式換算 (kg/lb, cm/ft-in, g/oz)
│           └── __tests__/             # Vitest 單元測試
├── apps/
│   ├── api/                           # Hono AI 代理後端 (Node 本機 + Cloudflare Workers)
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── wrangler.toml              # Cloudflare Workers 部署設定與 KV 綁定
│   │   ├── .dev.vars.example          # GEMINI_API_KEY, GEMINI_MODEL, MOCK_AI, DAILY_QUOTA
│   │   └── src/
│   │       ├── index.ts               # Cloudflare Workers fetch entry
│   │       ├── dev-server.ts          # 本機 Node.js 啟動入口 (0.0.0.0:8787)
│   │       ├── app.ts                 # Hono 路由裝配與全域錯誤處理
│   │       ├── middleware/
│   │       │   ├── rate-limit.ts      # IP 短時窗限流與裝置每日配額 (QuotaStore)
│   │       │   └── payload-guard.ts   # Request body 大小與圖片格式檢查
│   │       ├── services/
│   │       │   ├── gemini.ts          # @google/genai Interactions API 封裝
│   │       │   ├── prompts.ts         # 食物／營養標示／純文字／修正系統提示詞
│   │       │   └── mock-analyzer.ts   # 開發用擬真多語系 Mock 回傳引擎
│   │       └── routes/
│   │           ├── health.ts
│   │           ├── quota.ts
│   │           └── analyze.ts
└── apps/
    └── mobile/                        # Expo React Native 行動端
        ├── package.json
        ├── app.json
        ├── tsconfig.json
        └── src/
            ├── app/                   # Expo Router 檔案路由
            │   ├── _layout.tsx        # Root Layout (DB 初始化、i18n、Theme、導覽守衛)
            │   ├── onboarding.tsx     # 首次引導 (語言/單位/BMR-TDEE 問卷)
            │   ├── (tabs)/
            │   │   ├── _layout.tsx    # 4 Tab + 中央突出 "+" 快速紀錄按鈕
            │   │   ├── index.tsx      # 今日儀表板 (熱量圓環、營養素條、當日餐點)
            │   │   ├── trends.tsx     # 歷史日曆、週/月趨勢圖、Streak、體重折線圖
            │   │   ├── favorites.tsx  # 常用餐點庫與一鍵再記
            │   │   └── settings.tsx   # 目標設定、語言/單位/主題、推播提醒、備份匯出
            │   ├── capture.tsx        # 拍照 / 相簿選圖 / 純文字補記入口
            │   ├── review.tsx         # 辨識確認預覽頁 (雙軌修正：倍率/手動/AI 重算)
            │   └── meal/[id].tsx      # 歷史餐點詳情檢視與編輯頁
            ├── db/
            │   ├── client.ts          # expo-sqlite 連線與 migration 執行器
            │   ├── migrations.ts      # PRAGMA user_version 版本遷移 SQL
            │   └── repositories/      # mealsRepo, profileRepo, weightRepo, reminderRepo
            ├── services/
            │   ├── api-client.ts      # Hono API 請求封裝 (帶入 X-Device-Id 與超時處理)
            │   ├── image-service.ts   # 雙尺寸 JPEG 壓縮與 documentDirectory 縮圖管理
            │   ├── notifications.ts   # 本機三餐排程通知管理
            │   └── backup-service.ts  # JSON 匯出還原與 CSV (UTF-8 BOM) 產生分享
            ├── i18n/
            │   ├── index.ts
            │   ├── zh-TW.json
            │   └── en.json
            ├── theme/
            │   └── tokens.ts          # 淺色 / 深色色彩與排版 Design Tokens
            ├── store/
            │   └── useAppStore.ts     # Zustand 全域狀態 (今日刷新訊號、主題、設定快取)
            └── components/            # CalorieRing, MacroProgressBar, TrendChart, MealCard 等
```

### 2.3 核心套件與技術選型

| 層級 | 套件 | 用途與選型理由 |
| :--- | :--- | :--- |
| **Mobile 核心** | `expo` (SDK 53+), `expo-router`, `react-native`, `typescript` | 支援檔案路由與 Windows 掃碼 Expo Go 即時預覽 |
| **本機資料與檔案** | `expo-sqlite`, `expo-file-system`, `expo-crypto` | 穩定關聯式查詢、本機縮圖讀寫與匿名裝置 UUID 生成 |
| **相機與圖片** | `expo-camera`, `expo-image-picker`, `expo-image-manipulator` | 拍照、相簿挑選，以及上傳前／儲存前雙規格 JPEG 壓縮 |
| **通知與備份分享** | `expo-notifications`, `expo-sharing`, `expo-document-picker` | 本機三餐提醒、CSV/JSON 系統分享與選檔還原 |
| **狀態與多語系** | `zustand`, `i18next`, `react-i18next` | 輕量狀態同步與繁中／英文雙語動態切換 |
| **視覺與圖表** | `react-native-svg`, `lucide-react-native` | 自繪熱量圓環與趨勢折線／長條圖，避免原生圖表庫在 Expo Go 相容性問題 |
| **API 後端** | `hono`, `@hono/node-server`, `wrangler` | 單一程式碼同時支援本機 Node 與 Cloudflare Workers 部署 |
| **Gemini SDK** | `@google/genai` (`>= 3.5.0`) | 官方最新 SDK，使用 `Interactions API` 與結構化 JSON 輸出 |
| **驗證與測試** | `zod`, `vitest` | 前後端契約驗證、核心數學與 API 路由自動化測試 |

---

## 3. 本機 SQLite 資料庫與檔案儲存設計

### 3.1 資料關聯圖（ERD）

```mermaid
erDiagram
    USER_PROFILE {
        int id PK
        string gender
        int age
        float height_cm
        float weight_kg
        float target_weight_kg
        string activity_level
        string goal_type
        float weekly_rate_kg
        int target_calories
        int target_protein_g
        int target_carbs_g
        int target_fat_g
        int is_manual_override
        string locale
        string unit_system
        string theme_mode
        int onboarding_completed
        string updated_at
    }

    MEALS {
        string id PK
        string date_key
        string eaten_at
        string meal_type
        string source_type
        string title
        string user_note
        string photo_local_uri
        float total_calories
        float total_protein_g
        float total_carbs_g
        float total_fat_g
        string ai_confidence
        int is_favorite
        string created_at
        string updated_at
    }

    MEAL_ITEMS {
        string id PK
        string meal_id FK
        string name
        string portion_label
        float estimated_grams
        float quantity_multiplier
        float base_calories
        float base_protein_g
        float base_carbs_g
        float base_fat_g
        int sort_order
    }

    WEIGHT_LOGS {
        string id PK
        string date_key
        float weight_kg
        string note
        string recorded_at
    }

    REMINDER_SETTINGS {
        string meal_type PK
        int enabled
        int hour
        int minute
        string notification_id
    }

    APP_META {
        string key PK
        string value
    }

    MEALS ||--o{ MEAL_ITEMS : contains
```

### 3.2 SQLite DDL 與版本遷移規範

透過 `PRAGMA user_version` 管理 Schema 遷移（初始版本 `1`），並於每次開啟連線時執行 `PRAGMA foreign_keys = ON;` 確保外鍵串聯刪除生效。

```sql
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS user_profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  gender TEXT NOT NULL DEFAULT 'male',           -- 'male' | 'female' | 'other'
  age INTEGER NOT NULL DEFAULT 28,
  height_cm REAL NOT NULL DEFAULT 170,
  weight_kg REAL NOT NULL DEFAULT 68,
  target_weight_kg REAL,
  activity_level TEXT NOT NULL DEFAULT 'moderate', -- 'sedentary' | 'light' | 'moderate' | 'active' | 'very_active'
  goal_type TEXT NOT NULL DEFAULT 'maintain',    -- 'lose' | 'maintain' | 'gain'
  weekly_rate_kg REAL NOT NULL DEFAULT 0.5,      -- 0.25 | 0.5 | 0.75 | 1.0
  target_calories INTEGER NOT NULL DEFAULT 2000,
  target_protein_g INTEGER NOT NULL DEFAULT 125,
  target_carbs_g INTEGER NOT NULL DEFAULT 225,
  target_fat_g INTEGER NOT NULL DEFAULT 67,
  is_manual_override INTEGER NOT NULL DEFAULT 0, -- 0 | 1
  locale TEXT NOT NULL DEFAULT 'zh-TW',          -- 'zh-TW' | 'en'
  unit_system TEXT NOT NULL DEFAULT 'metric',    -- 'metric' | 'imperial'
  theme_mode TEXT NOT NULL DEFAULT 'system',     -- 'system' | 'light' | 'dark'
  onboarding_completed INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meals (
  id TEXT PRIMARY KEY,                           -- UUID v4
  date_key TEXT NOT NULL,                        -- 'YYYY-MM-DD'（使用者本機時區）
  eaten_at TEXT NOT NULL,                        -- ISO 8601 時間戳記
  meal_type TEXT NOT NULL,                       -- 'breakfast' | 'lunch' | 'dinner' | 'snack'
  source_type TEXT NOT NULL,                     -- 'photo_food' | 'photo_label' | 'text_ai' | 'favorite_clone' | 'manual'
  title TEXT NOT NULL,
  user_note TEXT,
  photo_local_uri TEXT,                          -- 僅存相對路徑，例如 'thumbnails/uuid.jpg'
  total_calories REAL NOT NULL DEFAULT 0,
  total_protein_g REAL NOT NULL DEFAULT 0,
  total_carbs_g REAL NOT NULL DEFAULT 0,
  total_fat_g REAL NOT NULL DEFAULT 0,
  ai_confidence TEXT,                            -- 'high' | 'medium' | 'low' | null
  is_favorite INTEGER NOT NULL DEFAULT 0,        -- 0 | 1
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_meals_date_key ON meals(date_key);
CREATE INDEX IF NOT EXISTS idx_meals_favorite ON meals(is_favorite, updated_at DESC);

CREATE TABLE IF NOT EXISTS meal_items (
  id TEXT PRIMARY KEY,
  meal_id TEXT NOT NULL REFERENCES meals(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  portion_label TEXT NOT NULL,                   -- 例：'1 碗' / '150g'
  estimated_grams REAL,
  quantity_multiplier REAL NOT NULL DEFAULT 1.0, -- 顯示數值 = base_* * quantity_multiplier
  base_calories REAL NOT NULL DEFAULT 0,
  base_protein_g REAL NOT NULL DEFAULT 0,
  base_carbs_g REAL NOT NULL DEFAULT 0,
  base_fat_g REAL NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_meal_items_meal_id ON meal_items(meal_id);

CREATE TABLE IF NOT EXISTS weight_logs (
  id TEXT PRIMARY KEY,
  date_key TEXT NOT NULL UNIQUE,                 -- 每日最多一筆，同日紀錄採 UPSERT
  weight_kg REAL NOT NULL,
  note TEXT,
  recorded_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_weight_logs_date_key ON weight_logs(date_key DESC);

CREATE TABLE IF NOT EXISTS reminder_settings (
  meal_type TEXT PRIMARY KEY,                    -- 'breakfast' | 'lunch' | 'dinner'
  enabled INTEGER NOT NULL DEFAULT 0,
  hour INTEGER NOT NULL,
  minute INTEGER NOT NULL,
  notification_id TEXT
);

CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,                          -- 'device_id', 'api_base_url', 'last_backup_at'
  value TEXT NOT NULL
);
```

### 3.3 本機圖片儲存與基準值設計重點

1. **相對路徑儲存（防 iOS Sandbox 路徑失效）**：iOS 系統每次更新或重裝測試版本時，`FileSystem.documentDirectory` 的絕對容器 UUID 可能會變動。資料庫 `meals.photo_local_uri` 一律只儲存相對路徑 `thumbnails/<mealId>.jpg`，UI 讀取時再即時拼接 `${FileSystem.documentDirectory}${photo_local_uri}`。
2. **雙尺寸壓縮管線**：
   - **AI 上傳規格**：長邊壓縮至 `<= 1024px`、JPEG 品質 `0.75`（約 120–180 KB），轉成 Base64 送往後端，分析完不留存於伺服器。
   - **本機留存縮圖**：長邊壓縮至 `<= 800px`、JPEG 品質 `0.70`（約 60–100 KB），僅在用戶按下「確認儲存」後才寫入 `documentDirectory/thumbnails/`。若取消編輯則清理暫存檔；刪除餐點紀錄時同步刪除對應縮圖。
3. **基準值與倍率分離（防浮點數累計誤差）**：`meal_items` 保留 `base_calories / base_protein_g / base_carbs_g / base_fat_g` 與 `quantity_multiplier`。使用者反覆點擊 `0.5x → 1.5x → 1x` 時永遠由基準值乘上倍率，不會因四捨五入失真。

---

## 4. Hono AI 代理後端與 Gemini 整合規格

### 4.1 REST API 端點規格

所有 `/api/v1/*` 請求均透過 `zod` 驗證請求格式，並要求帶入 `X-Device-Id` Header（UUID v4）。

| Method & Path | 用途 | 請求主體 / 參數 | 回應主體 |
| :--- | :--- | :--- | :--- |
| `GET /api/v1/health` | 健康檢查與環境狀態 | 無 | `{ status: 'ok', mode: 'gemini' \| 'mock', model }` |
| `GET /api/v1/quota` | 查詢當日剩餘辨識次數 | Header: `X-Device-Id` | `{ dailyLimit: 30, used, remaining, resetAt }` |
| `POST /api/v1/analyze/photo` | 食物照或營養標示表辨識 | `{ imageBase64, mimeType, note?, locale }` | `FoodAnalysisResponse` |
| `POST /api/v1/analyze/text` | 忘記拍照時純文字 AI 估算 | `{ text, locale }` | `FoodAnalysisResponse` |
| `POST /api/v1/analyze/refine` | 根據使用者一句話重新估算 | `{ currentMeal, instruction, imageBase64?, locale }` | `FoodAnalysisResponse` |

#### 標準化回應結構（`FoodAnalysisResponse`）

```typescript
// 定義於 packages/shared/src/schemas/analysis.ts
export type AnalysisStatus = 'ok' | 'not_food' | 'unclear';

export interface AnalyzedFoodItem {
  name: string;
  portionLabel: string;       // 例："1 碗" / "150g" / "1 cup"
  estimatedGrams: number;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export interface FoodAnalysisResponse {
  status: AnalysisStatus;
  sourceKind: 'photo_food' | 'photo_label' | 'text_ai';
  mealTitle: string;          // 整餐名稱，例："雞腿便當與半糖綠茶"
  suggestedMealType: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  confidence: 'high' | 'medium' | 'low';
  items: AnalyzedFoodItem[];
  totalCalories: number;      // 後端依 items 加總校驗後輸出
  totalProteinG: number;
  totalCarbsG: number;
  totalFatG: number;
  notes?: string;             // 無法辨識原因或估算假設說明
}
```

### 4.2 Gemini Interactions API 整合規範

> [!IMPORTANT]
> 本專案嚴格使用新版官方 SDK **`@google/genai` (`>= 3.5.0`)** 與 **`ai.interactions.create(...)`**，預設模型為 **`gemini-4-hydrogen`**（可透過環境變數 `GEMINI_MODEL` 切換至較省成本的 `gemini-3.5-flash-lite`）。**嚴禁使用已棄用的 `gemini-2.5-* / 2.0-* / 1.5-*` 模型與舊版 `@google/generative-ai` SDK。**

後端透過 `store: false` 呼叫 Interactions API，確保使用者飲食照片不於 Google 伺服器留存對話狀態，並使用 `response_format` 強制輸出結構化 JSON。

```typescript
// apps/api/src/services/gemini.ts 核心呼叫範例
import { GoogleGenAI } from '@google/genai';
import {
  FoodAnalysisResponseSchema,
  recomputeAnalysisTotals,
  type FoodAnalysisResponse,
} from '@calos/shared';

const FOOD_ANALYSIS_JSON_SCHEMA = {
  type: 'object',
  required: [
    'status',
    'sourceKind',
    'mealTitle',
    'suggestedMealType',
    'confidence',
    'items',
  ],
  properties: {
    status: { type: 'string', enum: ['ok', 'not_food', 'unclear'] },
    sourceKind: { type: 'string', enum: ['photo_food', 'photo_label', 'text_ai'] },
    mealTitle: { type: 'string' },
    suggestedMealType: { type: 'string', enum: ['breakfast', 'lunch', 'dinner', 'snack'] },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    notes: { type: 'string' },
    items: {
      type: 'array',
      maxItems: 20,
      items: {
        type: 'object',
        required: ['name', 'portionLabel', 'estimatedGrams', 'calories', 'proteinG', 'carbsG', 'fatG'],
        properties: {
          name: { type: 'string' },
          portionLabel: { type: 'string' },
          estimatedGrams: { type: 'number' },
          calories: { type: 'number' },
          proteinG: { type: 'number' },
          carbsG: { type: 'number' },
          fatG: { type: 'number' },
        },
      },
    },
  },
};

export async function analyzeFoodPhoto(params: {
  apiKey: string;
  model: string;
  imageBase64: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  note?: string;
  locale: 'zh-TW' | 'en';
  systemInstruction: string;
}): Promise<FoodAnalysisResponse> {
  const ai = new GoogleGenAI({ apiKey: params.apiKey });

  const userPrompt = [
    `Response language: ${params.locale === 'zh-TW' ? 'Traditional Chinese (繁體中文)' : 'English'}.`,
    'Inspect the image. If it shows food or beverages, break down every visible component and estimate grams, calories, protein, carbs, and fat.',
    'If it shows a packaged nutrition facts label, transcribe the label values accurately.',
    'If the image does not contain food or a nutrition label, set status to "not_food" and items to [].',
    params.note ? `User note: ${params.note}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  const interaction = await ai.interactions.create({
    model: params.model, // 預設 "gemini-4-hydrogen"
    store: false,
    system_instruction: params.systemInstruction,
    input: [
      { type: 'text', text: userPrompt },
      { type: 'image', data: params.imageBase64, mime_type: params.mimeType },
    ],
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: FOOD_ANALYSIS_JSON_SCHEMA,
    },
  });

  if (!interaction.output_text) {
    throw new Error('Empty model response');
  }

  const parsed = FoodAnalysisResponseSchema.parse(JSON.parse(interaction.output_text));
  return recomputeAnalysisTotals(parsed);
}
```

> [!NOTE]
> Gemini `response_format.schema` 支援 JSON Schema 子集：`minLength`、`maxLength`、`minProperties`、`maxProperties`、`uniqueItems` 等關鍵字會被忽略，因此 Schema 保持精簡，所有業務數值邊界（例如熱量不可為負數、品項名稱不可空白）統一在解析後交由 `@calos/shared` 的 Zod Schema 二次校驗並重算整餐總和。

### 4.3 防濫用、配額與開發 Mock 設計

1. **Payload 保護**：限制單次請求 Body 上限為 `2 MB`（壓縮後圖片約 150 KB，轉 Base64 約 200 KB），超過即回傳 `413 Payload Too Large`。
2. **裝置每日額度 + IP 限流**：
   - 定義抽象介面 `QuotaStore`（`checkAndIncrementDeviceQuota`、`checkIpBurst`）。
   - 本機開發環境使用 **In-Memory Map**；Cloudflare Workers 環境自動切換為 **Workers KV**（Key 格式 `quota:<YYYY-MM-DD>:<deviceId>`，TTL 25 小時自動過期）。
   - 預設每位裝置每日上限 **30 次**（純文字、拍照、AI 重算均計入，超過回傳 `429` 並附上重置時間）；單一 IP 每分鐘上限 **15 次**突發請求。
3. **開發用 Mock 模式**：
   - 當環境變數未設定 `GEMINI_API_KEY` 或明確設定 `MOCK_AI=true` 時自動啟用。
   - 依傳入的 `locale` 與 `note / text` 關鍵字（例如偵測「雞腿 / bento」、「拿鐵 / latte」、「營養標示 / label」、「非食物測試」）回傳擬真的多品項結構化 JSON，並保留約 600ms 模擬延遲，確保無 API Key 時也能完整測試 App 所有流程。

---

## 5. 核心演算法與商業邏輯（`@calos/shared`）

### 5.1 BMR / TDEE 與三大營養素計算（Mifflin-St Jeor）

1. **基礎代謝率（BMR）**：
   - 男性：$$\text{BMR} = 10 \times \text{weight\_kg} + 6.25 \times \text{height\_cm} - 5 \times \text{age} + 5$$
   - 女性：$$\text{BMR} = 10 \times \text{weight\_kg} + 6.25 \times \text{height\_cm} - 5 \times \text{age} - 161$$
   - 其他／不透露：取男女公式常數平均值（`-78`）。
2. **每日總消耗熱量（TDEE）**：乘以活動係數：
   - `sedentary`（久坐少動）：`1.2`
   - `light`（每週運動 1–3 天）：`1.375`
   - `moderate`（每週運動 3–5 天）：`1.55`
   - `active`（每週運動 6–7 天）：`1.725`
   - `very_active`（高強度訓練／體力工作）：`1.9`
3. **每日熱量目標與安全下限**：
   - 每公斤體脂肪約 `7700 kcal`，每日熱量調整量為 `(weekly_rate_kg * 7700) / 7`（例：每週減 `0.5 kg` 即每日 `-550 kcal`；增肌預設每日 `+250` 至 `+350 kcal`）。
   - **安全下限保護**：女性預設不低於 `1200 kcal`，男性與其他不低於 `1500 kcal`（若使用者於設定頁開啟手動覆寫則依自訂數值）。
4. **三大營養素分配比例**（1g 蛋白質 = 4 kcal、1g 碳水 = 4 kcal、1g 脂肪 = 9 kcal）：

| 目標類型 | 蛋白質比例 | 碳水化合物比例 | 脂肪比例 |
| :--- | :---: | :---: | :---: |
| **減脂 (`lose`)** | 30% | 40% | 30% |
| **維持 (`maintain`)** | 25% | 45% | 30% |
| **增肌 (`gain`)** | 25% | 50% | 25% |

### 5.2 連續達標天數（Streak）規則

- **有效達標日定義**：當日至少有 `1` 筆飲食紀錄，且當日總攝取熱量落在目標區間 `[target_calories * 0.70, target_calories * 1.10]` 內（避免只記一餐即誤判達標，也保留合理彈性）。
- **計算邏輯**：若「今天」已達標，則從今天開始往前回溯連續達標天數；若「今天」尚未結束且尚未達標，則從「昨天」開始往前回溯，讓使用者在白天尚未吃完三餐時不會直接看到 Streak 歸零。

### 5.3 公制／英制換算策略

- **儲存單一真理**：SQLite 內所有數值永遠儲存公制（`kg`、`cm`、`g`、`kcal`）。
- **顯示層換算**：透過 `packages/shared/src/nutrition/units.ts` 轉換：`1 kg = 2.20462 lb`、`1 oz = 28.3495 g`、`1 inch = 2.54 cm`（輸入英制身高為 `ft` + `in`，體重與食物克數依單位制顯示並於儲存時轉回公制）。

### 5.4 JSON 備份還原與 CSV 匯出

1. **JSON 完整備份格式**：匯出 `calos-backup-YYYYMMDD.json`，包含 `schemaVersion: 1`、`exportedAt`、`profile`、`meals`（含嵌套 `items`）、`weightLogs`、`reminderSettings`。還原時先以 `BackupPayloadSchema` 驗證結構，通過後於單一 SQLite `withTransactionAsync` 中原子寫入，失敗自動回滾。
2. **CSV 飲食紀錄匯出**：匯出欄位包含 `Date, Time, MealType, Title, ItemName, Portion, Multiplier, Calories_kcal, Protein_g, Carbs_g, Fat_g, Note`。檔案開頭強制寫入 UTF-8 BOM（`\uFEFF`），確保在 Windows Excel 開啟繁體中文時不出現亂碼。

---

## 6. 使用者流程、畫面規劃與視覺設計系統

### 6.1 核心記錄流程圖

```mermaid
flowchart LR
    Start["點擊底部中央 + 按鈕"] --> Choice{"選擇記錄方式"}
    Choice -- "拍照 / 相簿" --> Compress["壓縮至 1024px JPEG"]
    Compress --> NoteInput["選填補充說明 (例: 半糖/去皮)"]
    NoteInput --> AnalyzeAPI["POST /analyze/photo"]
    Choice -- "忘記拍照純文字" --> TextAPI["POST /analyze/text"]
    Choice -- "常用餐點" --> CloneMeal["複製歷史餐點與細項"]

    AnalyzeAPI --> Review["進入預覽確認頁"]
    TextAPI --> Review
    CloneMeal --> Review

    Review --> Edit{"需要修正嗎"}
    Edit -- "手動微調" --> Adjust["調整 0.5x/1x/1.5x 倍率或改數值"]
    Adjust --> Review
    Edit -- "一句話 AI 重算" --> RefineAPI["POST /analyze/refine"]
    RefineAPI --> Review
    Edit -- "確認無誤" --> Save["寫入 SQLite + 存 800px 縮圖"]
    Save --> Dashboard["返回今日儀表板即時更新"]
```

### 6.2 畫面與導覽架構

底部導覽列採用 **4 個主分頁 + 中央突出 `+` 快速紀錄按鈕**，確保單手操作即可隨時啟動拍照：

1. **`onboarding.tsx`（首次引導）**：4 步輕量卡片精靈（語言與單位選擇 → 基本身體數據 → 活動量與減脂/維持/增肌目標 → 計算結果預覽與自訂確認），完成後寫入 `onboarding_completed = 1`。
2. **`(tabs)/index.tsx`（今日儀表板）**：
   - 頂部日期切換器（今天／前一天／日曆快選）與剩餘可攝取熱量提示。
   - **熱量圓環（Calorie Ring）**：中央顯示「剩餘 `kcal`」，下方標示「已攝取 / 目標」；超標時平滑過渡為珊瑚警示色。
   - **三大營養素進度條**：蛋白質、碳水、脂肪各自顯示「目前 g / 目標 g」。
   - **今日餐點列表**：依早／午／晚／點心分組，每筆顯示方形縮圖、餐點名稱、熱量與右滑收藏／刪除操作。
3. **`capture.tsx`（多元記錄入口）**：相機即時預覽（支援閃光燈、相簿挑選）、快速切換「純文字 AI 補記」Tab、底部選填備註輸入框與常見標籤快捷鍵（如「去皮」、「微糖去冰」、「吃一半」）。
4. **`review.tsx`（辨識預覽確認頁）**：頂部顯示照片與可修改之餐點名稱、餐別選擇器（依當前時間自動預選早／午／晚／點心）；中間列出逐項拆解食物卡片（支援 `0.5x / 1x / 1.5x` 快捷倍率、手動編輯數字、新增／刪除單品）；底部固定「一句話請 AI 重新估算」輸入列與主按鈕「儲存這餐」。
5. **`(tabs)/trends.tsx`（趨勢與體重）**：月曆熱力標記（達標綠點／超標橘點／未記灰點）、連續達標天數（Streak）卡片、7 天／30 天熱量長條趨勢圖（含目標虛線），以及體重紀錄快速輸入與變化折線圖。
6. **`(tabs)/favorites.tsx`（常用餐點庫）**：搜尋列與收藏餐點卡片清單，點擊「一鍵再記」直接載入該餐細項進入確認頁調整餐別與時間後儲存。
7. **`(tabs)/settings.tsx`（個人與系統設定）**：重新計算或手動覆寫熱量／營養素目標、繁中／英文切換、公制／英制切換、淺色／深色／跟隨系統主題切換、早中晚三餐推播時間設定、JSON 備份還原與 CSV 匯出、今日剩餘 AI 額度查詢與開發用伺服器網址設定（僅開發模式顯示）。

### 6.3 現代極簡健康風 Design Tokens（淺色 / 深色）

數字顯示（熱量、克數、體重）全面套用 `fontVariant: ['tabular-nums']` 等寬數字排版，避免進度條與數值微調時產生畫面跳動。

| Token 名稱 | 淺色模式（預設主推） | 深色模式 | 語意用途 |
| :--- | :--- | :--- | :--- |
| `bgCanvas` | `#F7F9F7` | `#0F1412` | 頁面底色（帶極淡鼠尾草氣息） |
| `bgSurface` | `#FFFFFF` | `#18201C` | 卡片、列表容器底色 |
| `bgSubtle` | `#EEF3EE` | `#222D28` | 輸入框、標籤底色 |
| `textPrimary` | `#16211B` | `#F1F5F2` | 主標題與主要數字 |
| `textSecondary` | `#5C6B62` | `#9CAEA3` | 次要說明、單位標籤 |
| `borderSubtle` | `#E1EAE2` | `#2B3831` | 卡片細邊框與分隔線 |
| `brandPrimary` | `#2E8B57` | `#3FB978` | 鼠尾草翠綠：主按鈕、達標圓環 |
| `macroProtein` | `#3B82F6` | `#60A5FA` | 蛋白質進度條 |
| `macroCarbs` | `#F59E0B` | `#FBBF24` | 碳水化合物進度條 |
| `macroFat` | `#EC4899` | `#F472B6` | 脂肪進度條 |
| `statusOver` | `#E05A47` | `#F07160` | 熱量超標柔和珊瑚紅 |

---

## 7. 分階段實作路線圖與驗收標準（Phase 0 ~ Phase 6）

### Phase 0：本機開發環境前置準備（執行前檢查）

> [!WARNING]
> 本次環境檢測顯示，目前 Windows 的系統 `PATH` 中尚未偵測到 `node`、`pnpm` 與 `git` 指令（僅偵測到 `dotnet`、`WSL` 與 `Docker` 路徑）。開始 Phase 1 寫碼前需先完成以下安裝與驗證。

- **任務內容**：
  1. 安裝 **Node.js 22 LTS**（官方 Windows 安裝包，勾選自動加入 PATH）。
  2. 以系統管理員 PowerShell 執行 `corepack enable` 啟用 **`pnpm`**（或使用 `npm install -g pnpm`）。
  3. 安裝 **Git for Windows**。
  4. 手機安裝 **Expo Go**（iOS App Store / Google Play），並確認手機與開發電腦連在同一個 Wi-Fi 區域網路。
  5. （選填）至 Google AI Studio 申請 `GEMINI_API_KEY`；若暫不申請，Phase 2 內建的 Mock 模式可先跑通全部開發測試。
- **驗收標準**：在新的 PowerShell 終端機執行 `node -v`、`pnpm -v`、`git --version` 均正常回傳版本號且結束碼為 `0`。

### Phase 1：Monorepo 骨架與 `@calos/shared` 核心演算法
- **主要交付**：根目錄 `pnpm-workspace.yaml`、`tsconfig.base.json`、`packages/shared` 所有 Zod Schema（`analysis.ts`、`meal.ts`、`profile.ts`、`backup.ts`）與純函式模組（`tdee.ts`、`meal-math.ts`、`streak.ts`、`units.ts`），以及完整 Vitest 單元測試。
- **驗收標準**：
  - `pnpm --filter @calos/shared typecheck` 零錯誤。
  - `pnpm --filter @calos/shared test` 覆蓋男女 BMR/TDEE、安全下限、倍率計算、公英制換算與跨日 Streak 邊界測試且 100% 通過。

### Phase 2：Hono AI 代理後端（`apps/api`）
- **主要交付**：Hono App 骨架、`/health`、`/quota`、`/analyze/photo`、`/analyze/text`、`/analyze/refine`、Gemini Interactions API 整合（`@google/genai`）、Mock 模式引擎、IP 限流與裝置每日 30 次額度中介層（In-Memory 與 KV 雙實作）、`wrangler.toml` 與 Vitest 路由測試。
- **驗收標準**：
  - `pnpm --filter @calos/api test` 通過所有路由測試（含合法請求、非食物圖片回應、超額 429、過大 Payload 413、Mock 多語系切換）。
  - 本機啟動 `pnpm --filter @calos/api dev` 監聽 `0.0.0.0:8787` 可正常回應請求。

### Phase 3：Expo 行動端基礎設施與引導流程（`apps/mobile`）
- **主要交付**：Expo Router 導覽骨架、SQLite 連線與 6 表 Migration、匿名 `device_id` 生成、Zustand store、繁中／英文 i18n 字典、公英制轉換器、Light/Dark 主題切換，以及 `onboarding.tsx` 多步驟 TDEE 引導與 `settings.tsx` 基礎設定頁。
- **驗收標準**：
  - Android / iOS 透過 Expo Go 掃碼啟動無紅屏錯誤。
  - 完成 Onboarding 後重啟 App，能從 SQLite 正確還原目標數值、語言、單位與主題，並直接進入今日儀表板。

### Phase 4：拍照辨識、雙軌修正與今日儀表板閉環
- **主要交付**：`capture.tsx`（相機／相簿雙規格壓縮／純文字補記）、`review.tsx`（逐項食物卡片、倍率微調、手動編輯、一句話 AI 重新估算）、`(tabs)/index.tsx`（CalorieRing、MacroProgressBar、當日餐點分組與縮圖顯示）、`(tabs)/favorites.tsx`（收藏與一鍵再記）與 `meal/[id].tsx`。
- **驗收標準**：
  - 拍照或上傳圖片（含營養標示圖）→ 顯示預覽 → 使用「一句話重算」或「倍率調整」→ 儲存後今日儀表板圓環與進度條即時精確更新。
  - 開啟飛航模式關閉網路後重啟 App，歷史紀錄與縮圖仍可 100% 正常瀏覽。

### Phase 5：趨勢統計、體重追蹤與本機推播提醒
- **主要交付**：`(tabs)/trends.tsx`（月曆檢視、Streak 計算卡片、7/30 日熱量趨勢長條圖、體重折線圖與每日 UPSERT 記錄）、`notifications.ts`（早／午／晚本機排程通知與權限引導）。
- **驗收標準**：
  - 新增或修改過去日期餐點後，月曆狀態點、趨勢圖與 Streak 天數同步更新。
  - 設定本機推播時間後，可在裝置權限允許下準時收到紀錄提醒通知。

### Phase 6：備份匯出、邊界體驗打磨與雲端部署準備
- **主要交付**：JSON 完整匯出／還原（含交易安全保護）、CSV（含 UTF-8 BOM）匯出分享、斷網／AI 逾時／非食物圖片 (`not_food`) 友善提示與重試按鈕、健康估算免責聲明（於 Onboarding 與設定頁呈現），以及 Cloudflare Workers 部署與正式設定文件。
- **驗收標準**：
  - 匯出 JSON 後清空資料並還原，餐點、體重與目標數據完全一致（圖片縮圖提示優雅降級）。
  - 匯出的 CSV 檔於 Windows Excel 開啟繁體中文無亂碼。
  - `wrangler deploy --dry-run` 驗證通過（若已登入 Cloudflare 帳號即可正式上線）。

---

## 8. 技術風險與關鍵雷區預防

| 風險項目 | 影響描述 | 預防與解決對策 |
| :--- | :--- | :--- |
| **Windows 區域網路連線阻擋** | 手機 Expo Go 無法連線到開發電腦上的 `localhost:8787` Hono 後端 | 1. Node 開發伺服器強制監聽 `0.0.0.0:8787`<br>2. 設定頁提供開發用伺服器網址欄位（或 `.env` 自動帶入電腦區網 IP，如 `http://192.168.x.x:8787`）<br>3. 指導於 Windows 防火牆放行開發埠 |
| **iOS Sandbox 絕對路徑失效** | iOS 應用程式容器路徑每次重啟/更新可能改變 UUID，導致舊照片破圖 | 資料庫 `photo_local_uri` 僅存相對路徑 `thumbnails/<id>.jpg`，讀取時動態拼接目前 `FileSystem.documentDirectory` |
| **Expo Go 通知權限限制** | Expo SDK 53+ 在 Android Expo Go 移除遠端推播支援 | 本專案僅使用 `expo-notifications` **本機排程通知**（`scheduleNotificationAsync`），不依賴遠端 Push Token，在 Expo Go 可正常測試 |
| **AI 總和與細項加總不一致** | 使用者微調單一配菜倍率後，畫面總熱量與細項加總對不起來 | 以 `meal_items` 的加總作為唯一真理（Single Source of Truth），不論 AI 回傳或前端編輯，儲存與顯示一律由子項即時計算總和 |
| **高畫質照片導致記憶體溢出或超時** | 現代手機原圖達 4000px / 8MB+，直接轉 Base64 易卡頓與耗流量 | 選圖或拍完照立即透過 `expo-image-manipulator` 降採樣至 1024px（送 AI）與 800px（存本機），單張傳輸約 150 KB |
| **營養估算準確度認知落差** | 隱藏油鹽、湯汁、餐廳份量差異造成估算誤差 | 介面明確標示「AI 視覺估算僅供飲食管理參考，非醫療診斷依據」，並將「一句話 AI 重算」與「手動倍率」置於確認頁顯眼位置 |
