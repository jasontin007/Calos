# Calos Privacy Policy

Last updated: 2026-12-30
Disclosure version: `2026-12-30-v3`
Public URL: https://jasontin007.github.io/Calos/privacy/

Calos is a local-first food calorie logging app. There are no user accounts. You can log meals manually at any time without enabling AI or transmitting any meal data.

## 1. Data stored on your device
Meal records, food photos (compressed thumbnails), weight logs, nutrition goals, favorites, reminders, AI consent state, and settings are stored locally in the app's SQLite database on your device.
- **Single-meal deletion**: Deleting a meal offers a 5-second undo window; after 5 seconds it is permanently removed from local storage.
- **Full local deletion**: Uninstalling Calos removes all local data stored on your device.
- **Portability**: You can export a JSON backup or CSV file at any time from Settings.

## 2. Data sent when you opt in to AI analysis
AI analysis is **off by default**. No meal content, device identifier, or quota check is transmitted until you explicitly grant consent on the in-app consent prompt (bound to the verified backend URL, active AI provider route, and disclosure version).

When you grant consent and submit a request:
- **Photo / nutrition label analysis**: The compressed photo you select (resized to max 1024px), any optional note you type, and your selected app language (`zh-TW` or `en`).
- **Text analysis**: The meal text you type and your selected app language.
- **AI refine (one-sentence adjustment)**: Your current meal breakdown (title, items, portions, macros), your refine instruction, your selected app language, and **when a draft photo (Review screen) or saved meal photo (Meal Details screen) exists, that photo may be re-sent for re-estimation** (indicated directly above the refine box before sending).
- **Random device identifier and client IP address**: After you grant AI consent, your random app-generated UUID v4 and client IP address are sent to the **Calos analysis backend (Google Cloud Run)** and stored/queried in **Upstash Redis** to enforce the shared daily quota (up to 10 AI requests per device per day across photo, label, text, and refine, plus a shared test-period global daily cap of 50 requests/day) and per-IP burst rate limiting (15 requests/minute). Even checking remaining quota (`GET /api/v1/quota`, only sent after consent) transmits the random device UUID and client IP to the Calos backend and queries Upstash Redis, counting toward per-IP burst rate limiting, without deducting from your daily AI analysis quota. **Neither the random device UUID nor your client IP address is forwarded to OpenRouter or downstream AI inference providers (DeepInfra, Parasail).**
- **What is never uploaded**: Your height, weight, age, goals, favorites, reminders, or full meal history are never sent to the AI server or Upstash Redis.
- **Do not upload sensitive data**: Please avoid uploading faces, IDs, or sensitive personal documents in food photos.

## 3. Recipients and third-party processing
1. **Calos analysis backend (Google Cloud Run, `asia-east1`)**: Receives your HTTPS request, verifies consent headers, enforces rate limits and daily quotas without storing meal photos or meal records, and forwards only the AI analysis payload.
2. **Upstash Redis (`upstash.com`)**: Acts as our shared quota and IP rate-limit infrastructure processor over TLS/HTTPS. It receives **only** the random device UUID (`calos:quota:{date}:{uuid}`), global daily counter (`calos:global:{date}`), and client IP address (`calos:ip:{bucket}:{ip}`), never meal photos, meal text, or nutrition records. Application keys expire automatically (25 hours for daily quota keys; 120 seconds for IP burst keys). Application TTLs do not override Upstash's own operational, audit, or backup log retention under Upstash's privacy policy and terms.
3. **OpenRouter (`openrouter.ai`)**: Acts as the AI routing platform (receives `X-Title: Calos` and logs basic request metadata such as token count and latency).
4. **Pinned downstream inference providers**: Requests for model `qwen/qwen3-vl-235b-a22b-instruct` are pinned in code to:
   - `provider.only`: **`DeepInfra`** and **`Parasail`**
   - `provider.zdr`: `true` (Zero Data Retention)
   - `provider.data_collection`: `"deny"`
   - `provider.allow_fallbacks`: `false` (no unapproved fallback providers)
5. **Processing region**: The Calos analysis backend runs on Google Cloud Run (`asia-east1`). Upstash Redis runs in its configured cloud region. Self-serve OpenRouter routing does not lock AI inference to Hong Kong or a single region.

## 4. Retention, model training, mandatory safety exception, and deletion
Operator verification of the OpenRouter default workspace used by Calos confirms the following account-level settings:
1. Default workspace input/output content logging (`Private Input & Output Logging`): **OFF**
2. `OpenRouter Use of Inputs/Outputs` (1% data discount / public prompts): **OFF**
3. Providers allowing paid or free model training: **OFF**
4. `ZDR` (`Require ZDR for`: `All models`; `All other models` Safety Retention exception: **OFF**). While separate account-level exceptions for Google or OpenAI may exist in OpenRouter, Calos restricts requests in code exclusively to `qwen/qwen3-vl-235b-a22b-instruct` on `DeepInfra` and `Parasail` with `zdr: true`, `data_collection: "deny"`, and `allow_fallbacks: false` (Google and OpenAI models are not used by this route).

- **Routine AI routing**: Content logging is disabled and zero-retention / no-training routing is requested for OpenRouter and pinned providers (DeepInfra, Parasail).
- **Mandatory safety exception (CSAM screening)**: Under OpenRouter's published ZDR policy and CSAM screening announcement, requests including ZDR traffic fall within the scope of OpenRouter's CSAM screening, and suspected or flagged content may be retained for human review, legally required reporting (such as NCMEC), and statutory preservation. This exception cannot be waived by Calos.
- **No absolute zero-retention promise across all layers**: Because of the CSAM screening exception, basic OpenRouter request metadata, Google Cloud Run HTTP access metadata, and Upstash Redis key TTLs / vendor operational, audit, and backup logs, Calos does not claim absolute zero retention across every infrastructure layer.
- **Deletion and privacy requests**: Local meal records and thumbnails are deleted via the 5-second undo flow or by uninstalling the app. The Calos backend does not store meal records or meal photos. Upstash Redis quota keys expire automatically after 25 hours and IP burst keys after 120 seconds. Outside mandatory safety exceptions, routine AI inference payloads are not retained as user content for per-record deletion. For privacy or deletion inquiries, contact `jasonfan0311@gmail.com`.

## 5. Withdrawing consent
You can withdraw AI consent at any time in **Settings → AI Privacy & Consent**. Changing the backend URL or updating the disclosure version also immediately invalidates prior consent. Once withdrawn or invalidated, Calos stops all new AI analysis, refine, retries, and quota checks (zero device-ID, IP, or meal transmissions to Calos AI/quota endpoints), while manual meal logging remains free and available locally. (Opening this public privacy policy link launches your device browser, which connects directly to GitHub Pages.)

## 6. What we do not do
- No user accounts, no advertising, and no third-party analytics or tracking SDKs.
- We do not sell personal data.
- Local crash boundaries do not transmit error details or user data.

## 7. Permissions
- **Camera / photo library**: Used only to capture or pick meal photos you choose to log.
- **Notifications**: Used only for local meal reminders you enable.

## 8. Health disclaimer
Calorie and nutrient figures are AI estimates for everyday wellness reference only, not medical or dietary advice. Consult a qualified healthcare professional or registered dietitian for clinical decisions.

## 9. Contact & Public Policy URL
- **Contact email**: jasonfan0311@gmail.com
- **Public URL**: https://jasontin007.github.io/Calos/privacy/
