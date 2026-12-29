# Calos Privacy Policy (Draft — publish at a public URL before App Store submission)

Last updated: 2026-12-29
Disclosure version: `2026-12-29-v2`

Calos is a local-first food calorie logging app. There are no user accounts. You can log meals manually at any time without enabling AI or transmitting any meal data.

## 1. Data stored on your device
Meal records, food photos (compressed thumbnails), weight logs, nutrition goals, favorites, reminders, AI consent state, and settings are stored locally in the app's SQLite database on your device.
- **Single-meal deletion**: Deleting a meal offers a 5-second undo window; after 5 seconds it is permanently removed from local storage.
- **Full local deletion**: Uninstalling Calos removes all local data stored on your device.
- **Portability**: You can export a JSON backup or CSV file at any time from Settings.

## 2. Data sent when you opt in to AI analysis
AI analysis is **off by default**. No meal content or device identifier is transmitted until you explicitly grant consent on the in-app consent prompt (bound to the verified backend URL, active AI provider route, and disclosure version).

When you grant consent and submit a request:
- **Photo / nutrition label analysis**: The compressed photo you select (resized to max 1024px), any optional note you type, and your selected app language (`zh-TW` or `en`).
- **Text analysis**: The meal text you type and your selected app language.
- **AI refine (one-sentence adjustment)**: Your current meal breakdown (title, items, portions, macros), your refine instruction, your selected app language, and **when a draft photo (Review screen) or saved meal photo (Meal Details screen) exists, that photo may be re-sent for re-estimation** (indicated directly above the refine box before sending).
- **Random device identifier**: A random app-generated UUID is sent **only to the Calos analysis backend** to enforce the shared daily quota (up to 10 AI requests per device per day across photo, label, text, and refine, plus a shared test-period global daily cap). **It is not forwarded to OpenRouter or downstream AI inference providers.**
- **What is never uploaded**: Your height, weight, age, goals, favorites, reminders, or full meal history are never sent to the AI server.
- **Do not upload sensitive data**: Please avoid uploading faces, IDs, or sensitive personal documents in food photos.

## 3. Recipients and third-party AI processing
1. **Calos analysis backend**: Receives your request over HTTPS, enforces per-device and global daily quotas without storing meal photos or meal records, and forwards only the AI analysis payload.
2. **OpenRouter (`openrouter.ai`)**: Acts as the AI routing platform (receives `X-Title: Calos` and logs basic request metadata such as token count and latency).
3. **Pinned downstream inference providers**: Requests for model `qwen/qwen3-vl-235b-a22b-instruct` are pinned in code to:
   - `provider.only`: **`DeepInfra`** and **`Parasail`**
   - `provider.zdr`: `true` (Zero Data Retention)
   - `provider.data_collection`: `"deny"`
   - `provider.allow_fallbacks`: `false` (no unapproved fallback providers)
4. **Processing region**: Self-serve OpenRouter routing does not lock processing to Hong Kong or a single region.

## 4. Retention, model training, mandatory safety exception, and deletion
> **Verification status notice (do not remove until confirmed):**
> Before enabling real AI for testers or publishing this policy, the operator must confirm inside the OpenRouter account settings that:
> 1. `Private Input & Output Logging` is **OFF**
> 2. `OpenRouter Use of Inputs/Outputs` (1% discount) is **OFF**
> 3. Providers that allow training are **OFF**
> 4. `ZDR` (`All other models`) is set to **`ZDR only`**
>
> Until those account settings are verified (`AI_ACCOUNT_TERMS_VERIFIED=true`), real AI stays disabled in this build and no absolute zero-retention/no-training promise is made.

Once those account settings are verified and enabled:
- Content logging is disabled and zero-retention / no-training routing is requested for OpenRouter and pinned providers (DeepInfra, Parasail).
- **Mandatory safety exception (CSAM / illegal content)**: Per OpenRouter's published ZDR policy, OpenRouter runs real-time CSAM/illegal-content safety scanning on all inference requests (including ZDR traffic). Flagged content may be retained for human review, legally required reporting (such as NCMEC), and statutory preservation. This exception cannot be waived.
- **Upstream deletion**: Outside the mandatory safety exception (and assuming account content logging remains off), routine requests are not retained as user content for per-record deletion.

## 5. Withdrawing consent
You can withdraw AI consent at any time in **Settings → AI Privacy & Consent**. Changing the backend URL or updating the disclosure version also immediately invalidates prior consent. Once withdrawn or invalidated, Calos stops all new AI analysis, refine, retries, and quota checks (zero device-ID or meal transmissions), while manual meal logging remains free and available locally.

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
- **Contact email**: TODO — add verified operator contact email before publishing (do not use placeholder emails in release builds).
- **Public URL**: TODO — publish this policy at a verified HTTPS URL before TestFlight / App Store submission.
