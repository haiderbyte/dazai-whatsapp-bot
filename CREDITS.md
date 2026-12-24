# الاعتمادات ومزوّدات الذكاء والأدوات

هذا الملف يوثّق المصادر التي استُلهم منها البوت، ونقاط النهاية العامة التي يستخدمها كبديل احتياطي بعد Worker محمد (`dazai-chat`)، مع روابط المصدر وملاحظات الموثوقية.

## الاعتماد الأساسي: GataBot-MD

- **المستودع:** [GataNina-Li/GataBot-MD](https://github.com/GataNina-Li/GataBot-MD) — للمؤلف GataNina-Li (بوت واتساب إسباني متعدد، سياسة مصدر مفتوح مجانية والتقدير مستحسن).
- **ما استُلهم:** فكرة نظام الأوامر ومجموعات المزوّدات العامة التي يستخدمها (`config.js` → `global.apis` و`global.APIs`، وإضافات `plugins/herramientas-*` و`plugins/descargas-*` و`plugins/convertidor-tts.js` و`plugins/buscador-google.js` و`plugins/_chatbot.js`).
- **ما لم يُنسخ:** لا يوجد أي كود من GataBot-MD منسوخ هنا؛ أُعيدت كتابة كل شيء بالعربية وبأسلوب هذا المستودع. كذلك **لم تُنسخ أي مفاتيح خاصة** وُجدت داخل مستودع GataBot (مفاتيح Perplexity `pplx-…` في `lib/chatgpt.js`، ومفتاح OpenAI بترميز base64 في `plugins/herramientas-chatGPT.js`، ومفتاح lolhuman الإضافي في `plugins/herramientas-translate.js`، ومفاتيح إضافات أخرى متفرقة) — كل ذلك متروك ولا يُستعمل.
- **ما يُستعمل:** فقط نقاط النهاية العامة، والمفاتيح العامة المشتركة المنشورة في ملف إعدادات GataBot العام (`GataDios`، `GataDiosV3`) لمزوّدات lolhuman وneoxr وstellar — وهي قابلة للتجاوز بالكامل من `.env` أو `config/config.json`.

## المزوّدات الموصولة (src/lib/providers.js)

كلها خدمات مجتمعية مجانية **بلا ضمان**؛ قد تتوقف أو تحدّ عدد الطلبات أو يتغيّر شكل ردها في أي وقت. الترتيب: أولًا Worker محمد (`POST /chat` و`POST /transcribe`)، ثم هذه المزوّدات بالترتيب المضبوط في `config.json → providers`، ويُتخطى المزوّد الفاشل تلقائيًا.

### دردشة (chat)

| المعرّف | الخدمة | نقطة النهاية | المفتاح | المصدر في GataBot-MD | الموثوقية |
|---|---|---|---|---|---|
| `starlight-gemini` | Starlight Gemini | `apis-starlights-team.koyeb.app/starlight/gemini?text=` | بلا مفتاح | `plugins/herramientas-gemini.js` | مجاني مجتمعي على Koyeb؛ قد يتوقف |
| `delirius-gptweb` | Delirius GPT Web | `api.delirius.store/ia/gptweb?text=` | بلا مفتاح | `plugins/herramientas-chatGPT.js` (و`global.apis` في `config.js`) | خدمة مجتمعية قد تحدّ الطلبات |
| `tanakadomp-deepseek` | Tanakadomp DeepSeek | `archive-ui.tanakadomp.biz.id/ai/deepseek?text=` | بلا مفتاح | `plugins/herramientas-deepseek.js` | غير رسمية وقد تتوقف |
| `vihangayt-chatgpt` | Vihangayt ChatGPT | `vihangayt.me/tools/chatgpt?q=` | بلا مفتاح | `plugins/herramientas-chatgpt-Voz.js` | قد يتوقف أو يعيد فارغًا |
| `akuari-gpt` | Akuari GPT | `api.akuari.my.id/ai/gpt?chat=` | بلا مفتاح | `plugins/herramientas-chatgpt-Voz.js` | خدمة قديمة قد تتوقف |
| `lolhuman-openai` | LolHuman OpenAI | `api.lolhuman.xyz/api/openai` | مفتاح عام `GataDiosV3` | `config.js` | حصة محدودة كثيرًا وقد يرفض |
| `luminai` | Luminai | `luminai.my.id` (POST) | بلا مفتاح | `plugins/_chatbot.js` | قد تبطئ أو تتوقف |

### ترجمة (translate)

| المعرّف | الخدمة | نقطة النهاية | المفتاح | المصدر | الموثوقية |
|---|---|---|---|---|---|
| `google-free` | Google Translate (النقطة العامة) | `translate.googleapis.com/translate_a/single` | بلا مفتاح | `plugins/herramientas-translate.js` (عبر `@vitalets/google-translate-api`) | نفس نقطة Google العامة؛ قد تُقيّد الطلبات الكثيرة |
| `lolhuman-translate` | LolHuman Translate | `api.lolhuman.xyz/api/translate/auto/{lang}` | مفتاح عام `GataDiosV3` | `plugins/herramientas-translate.js` | حصة محدودة وقد يرفض |

### توليد الصور (image)

| المعرّف | الخدمة | نقطة النهاية | المفتاح | المصدر | الموثوقية |
|---|---|---|---|---|---|
| `eliasar-text2img` | Eliasar Text2Img | `eliasar-yt-api.vercel.app/api/ai/text2img?prompt=` | بلا مفتاح | `plugins/herramientas-dallE.js` | على Vercel؛ يبطئ أحيانًا أو يتوقف |

> أولوية توليد الصور: Cloudflare Workers AI (نص → صورة) إن ضُبطت مفاتيحه، ثم OpenAI `images/generations` إن ضُبط مفتاحه، ثم `eliasar-text2img`.

### صوت (tts)

| المعرّف | الخدمة | نقطة النهاية | المفتاح | المصدر | الموثوقية |
|---|---|---|---|---|---|
| `google-tts` | Google Translate TTS | `translate.google.com/translate_tts` | بلا مفتاح | `plugins/convertidor-tts.js` (عبر `node-gtts`) | نفس نقطة Google؛ قد تُقيّد الطلبات الكثيرة |

### تحميل (download)

| المعرّف | النوع | نقطة النهاية | المفتاح | المصدر | الموثوقية |
|---|---|---|---|---|---|
| `delirius-ytmp3` / `delirius-ytmp4` | يوتيوب صوت/فيديو | `api.delirius.store/download/ytmp3` و`ytmp4` | بلا مفتاح | `plugins/descargas-yt_play.js` | يعتمد على مستخرِجات يوتيوب وقد يتوقف |
| `siputzx-ytmp4` | يوتيوب فيديو | `api.siputzx.my.id/api/d/ytmp4` | بلا مفتاح | `plugins/descargas-yt_play.js` | مجتمعية قد تتوقف |
| `stellar-ytmp3` / `stellar-ytmp4` | يوتيوب صوت/فيديو | `api.stellarwa.xyz/dow/ytmp3` و`ytmp4` | مفتاح عام `GataDios` | `plugins/descargas-yt_play.js` | حصة محدودة |
| `neoxr-ytmp3` / `neoxr-ytmp4` | يوتيوب صوت/فيديو | `api.neoxr.eu/api/youtube` | مفتاح عام `GataDios` | `plugins/descargas-yt_play.js` | حصة يومية محدودة |
| `dorratz-facebook` | فيسبوك | `api.dorratz.com/fbvideo?url=` | بلا مفتاح | `plugins/descargas-facebook.js` | يعيد جودات متعددة (نفضّل 1080p ثم 720p) |
| `delirius-facebook` | فيسبوك | `api.delirius.store/download/facebook?url=` | بلا مفتاح | `plugins/descargas-facebook.js` | قد يتوقف |
| `agatz-facebook` | فيسبوك | `api.agatz.xyz/api/facebook?url=` | بلا مفتاح | `plugins/descargas-facebook.js` | يعيد hd/sd؛ قد يتوقف |
| `neoxr-facebook` | فيسبوك | `api.neoxr.eu/api/fb?url=` | مفتاح عام `GataDios` | `plugins/descargas-facebook.js` | حصة محدودة |

### بحث ويب (search) — احتياطي لأمر `.بحث` بعد ويكيبيديا

| المعرّف | الخدمة | نقطة النهاية | المفتاح | المصدر | الموثوقية |
|---|---|---|---|---|---|
| `delirius-google` | Delirius Google Search | `api.delirius.store/search/googlesearch?query=` | بلا مفتاح | `plugins/buscador-google.js` | نتائج Google عبر وسيط مجتمعي وقد يتوقف |

## كيف تغيّر الترتيب أو المفاتيح

- من `config/config.json` قسم `providers`: `enabled`، `timeoutMs`، `maxAttempts`، وقوائم `chat`/`translate`/`image`/`tts`/`download`/`search` بالترتيب الذي تريد، و`keys` لمفاتيحك.
- من `.env`: `GATA_LOLHUMAN_KEY`، `GATA_NEOXR_KEY`، `GATA_STELLAR_KEY`، `GATA_SKIZO_KEY`، `GATA_EXONITY_KEY`، `GATA_FGMODS_KEY`، و`PROVIDERS_ENABLED=0` لتعطيلها كلها مؤقتًا.
- أولوية المفتاح: متغير البيئة ← `config.json → providers.keys` ← المفتاح العام المنشور في GataBot.
- المفاتيح لا تُطبع في السجلات ولا تُرسل في رسائل الخطأ، وتُخفى في لوحة التحكم (`••••`).

## الترخيص

هذا المستودع مرخّص MIT © 2026 haiderbyte (محمد) — [LICENSE](LICENSE).
