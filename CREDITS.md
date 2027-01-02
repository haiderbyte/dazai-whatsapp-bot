# الاعتمادات ومزوّدات الذكاء والأدوات

هذا الملف يوثّق المصادر التي استُلهم منها البوت، ونقاط النهاية العامة التي يستخدمها كبديل احتياطي بعد Worker محمد (`dazai-chat`)، مع روابط المصدر وملاحظات الموثوقية.

## الاعتماد الأساسي: GataBot-MD

- **المستودع:** [GataNina-Li/GataBot-MD](https://github.com/GataNina-Li/GataBot-MD) — للمؤلف GataNina-Li (بوت واتساب إسباني متعدد، سياسة مصدر مفتوح مجانية والتقدير مستحسن).
- **ما استُلهم:** فكرة نظام الأوامر ومجموعات المزوّدات العامة التي يستخدمها (`config.js` → `global.apis` و`global.APIs`، وإضافات `plugins/herramientas-*` و`plugins/convertidor-tts.js`).
- **ما لم يُنسخ:** لا يوجد أي كود من GataBot-MD منسوخ هنا؛ أُعيدت كتابة كل شيء بالعربية وبأسلوب هذا المستودع. كذلك **لم تُنسخ أي مفاتيح خاصة** وُجدت داخل مستودع GataBot — كل ذلك متروك ولا يُستعمل.

## اعتمادات الإضافات (1.8.0 – 1.9.0)

- [elrebelde21/LoliBot-MD](https://github.com/elrebelde21/LoliBot-MD): استُلهمت أفكار `.سلوت` و`.ترميز` (Base64) و`.كلمه_سر` وأوامر إدارة المجموعة في 1.8.0 — أعيدت كتابتها بالكامل عربيًا وبأسلوب وإطارات هذا المستودع، بلا أي محتوى NSFW.
- [ERIN-MD/bot-alsoltan-new-md](https://github.com/ERIN-MD/bot-alsoltan-new-md): استُلهمت أفكار أوامر `.توقيت` (التوقيت حول العالم) و`.ثنائي` (تشفير وفك الأصفار والآحاد) في 1.9.0 — أعيدت كتابتها بـ `Intl` و`Buffer` بلا أي مكتبات إضافية.
- [YUMEKO-ZEENIN/Bot.medo](https://github.com/YUMEKO-ZEENIN/Bot.medo): استُلهمت أفكار فتح «العرض مرة واحدة» (`_antiviewonce.js`) في 1.9.0، و`.اذان` (مواقيت الصلاة)، و`.طقس` (الطقس)، و`.صورته` (صورة العضو)، و`.جيتهوب` (بحث مستودعات GitHub) — كلها أُعيدت كتابتها عربية بإطارات البوت.

### نقاط النهاية المجانية الجديدة (1.9.0)

| الأمر | الخدمة | نقطة النهاية | المفتاح | ملاحظة |
|---|---|---|---|---|
| `.اذان` | Aladhan | `api.aladhan.com/v1/timingsByCity` | بلا مفتاح | مواقيت الصلاة لمدينة (الافتراضي صنعاء) |
| `.طقس` | wttr.in | `wttr.in/<city>?format=j1&lang=ar` | بلا مفتاح | حالة الجو الحالية |
| `.جيتهوب` | GitHub Search | `api.github.com/search/repositories` | بلا مفتاح | أعلى 5 مستودعات بالنجوم |

`<city>` هنا اسم المدينة في المسار وليس نموذجًا نصيًا للرسالة.

## اعتمادات الإضافات (1.10.0)

أُخذت أفكار أوامر/مزايا غير موجودة في البوت من مستودعات بوتات واتساب أجنبية (Baileys) وأُعيدت كتابتها بالكامل بالعربية وبإطارات البوت وأوامره، بلا أي كود منسوخ:

- [Zyntrix-sudo/baileys-whatsapp-bot](https://github.com/Zyntrix-sudo/baileys-whatsapp-bot): فكرة لعبة إكس-أو (`ttt`) → أُضيفت `.اكس` (لوحة 1-9 ضد البوت بمنطق فوز/صدّ).
- [TobyG74/ChisatoBOT](https://github.com/TobyG74/ChisatoBOT): فكرة رسالة الوداع عند خروج عضو (`setleave` / welcome-leave) → أُضيفت `.وداع` مع إعداد `goodbye`/`goodbyeText` وربطها بحدث خروج الأعضاء.
- [zelvarys/incognito-bot](https://github.com/zelvarys/incognito-bot): فكرة أمر البث للمالك (`broadcast`) → أُضيف `.بث` (للمالك فقط) لإرسال رسالة لكل المجموعات التي فيها البوت.

## إصلاح `.شوف` (1.10.3)

إصلاح فشل فتح «العرض مرة واحدة» على صورة حقيقية بعد أن صار واتساب يرسل اقتباس الرسالة بمفتاح `mediaKey` فارغ أحيانًا:

- [GataNina-Li/GataBot-MD — `plugins/_antiviewonce.js`](https://github.com/GataNina-Li/GataBot-MD/blob/master/plugins/_antiviewonce.js): أسلوب تنزيل الوسائط من محتوى الرسالة الداخلية مباشرة عبر `downloadContentFromMessage(msg[type], ...)` بعد فك غلاف `viewOnceMessageV2`، بدل الاعتماد على الرسالة المغلفة. أُعيد كتابة الأسلوب في `src/lib/media-download.js` كمسار تنزيل مباشر احتياطي (`downloadContent`).
- [WhiskeySockets/Baileys — توثيق الرسائل الإعلامية](https://baileys.wiki/messaging/media-messages): تمرير `reuploadRequest: sock.updateMediaMessage` إلى `downloadMediaMessage` حتى تطلب المكتبة إعادة رفع الوسائط عند 404/410، واستعمال `sock.updateMediaMessage` لإعادة الرفع ثم التنزيل من جديد.
- [WhiskeySockets/Baileys#2930](https://github.com/WhiskeySockets/Baileys/issues/2930) و[#3210](https://github.com/WhiskeySockets/Baileys/issues/3210): توثيق تغيّر واتساب حيث يصل اقتباس «العرض مرة واحدة» بمفتاح `mediaKey` فارغ فيفشل التنزيل برسالة `Cannot derive from empty media key`. لذلك صار البوت يلتقط وسائط العرض مرة واحدة لحظة وصولها في مخزن مؤقت (`ViewOnceCache` في `src/lib/viewonce.js`)، ويختار النسخة الأصلية من الرسالة المردود عليها إن كان الاقتباس ناقصًا، ويسجّل سبب الفشل الدقيق (`reason` + `details`).

## اعتمادات التحميل بلا مفاتيح (1.10.8)

في 1.10.8 أُزيل اعتماد مفتاح Stellar Labs من أوامر التحميل، وصارت `.تيك` و`.انستا` و`.بينترست` و`.يوتيوب` و`.تحميل` تعمل بمصادر مجانية بلا أي مفتاح:

- [elrebelde21/LoliBot-MD — `lib/scraper.js` (قسم pinterest)](https://github.com/elrebelde21/LoliBot-MD/blob/main/lib/scraper.js): أُعيد كتابة أسلوب جلب وسائط بينترست من مورد Pinterest العام (`/resource/PinResource/get/` مع كوكيز الصفحة الرئيسية) في `fetchPinterest` داخل `src/plugins/downloads.js`.
- [elrebelde21/LoliBot-MD — `lib/scraper.js` (قسم ytdown)](https://github.com/elrebelde21/LoliBot-MD/blob/main/lib/scraper.js): أُعيد كتابة أسلوب يوتيوب عبر `p.oceansaver.in/ajax/download.php` ثم متابعة `progress.php` حتى رابط التحميل (`fetchYoutubeLink`)، ويشمل تحميل الصوت (mp3) بأمر `.تحميل صوت <رابط>`.
- [elrebelde21/LoliBot-MD — `plugins/descargas-ig.js`](https://github.com/elrebelde21/LoliBot-MD/blob/main/plugins/descargas-ig.js): أُخذت فكرة محاولات التحميل المتعددة، والمنفّذ هنا مصدر واحد عام بلا مفتاح (`api.siputzx.my.id/api/d/igdl`) في `fetchInstagram`.
- تيك توك: Dazai API الخاص بالمالك (`/api/dl/tiktok`) بلا مفتاح، ثم TikWM العامة (`tikwm.com/api`) كبديل مباشر.

> ملاحظة: هذه المصادر المجانية قد تتوقف أو تحدّ الطلبات من وقت لآخر؛ عند فشلها يرد البوت برسالة عربية واضحة بدل تعطيل الأمر. لا توجد في الكود أي مفاتيح خاصة منسوخة من المستودعات المصدرية.

## اعتمادات 1.10.10 – 1.10.16

- **وسائط Stellar عبر Dazai API:** أوامر `.برات` (فيديو برات، `/api/brat`) و`.دمج` (دمج إيموجيين، `/api/emoji/mix`) و`.سكرين` (لقطة موقع، `/api/ssweb`) و`.كلم` (نص لصوت، `/api/tts`) و`.غنا` (إزالة الغناء/العزف، `/api/vocal`) و`.ستكر` (ستكر نص متحرك، `/api/attp`) و`.كود`/`.باركود` (`/api/qr/stellar` ثم `/api/qr`) وبحث الصور `.صور` (`/api/img/search` ثم ويكيميديا كومنز) وصورة الترحيب `welcome2` (`/api/welcome`): كلها تُطلب من Dazai API (`https://dazai-api.vercel.app`) الذي يغلّف خدمة [Stellar Labs](https://stellarwa.xyz) بمفتاحها في الخادم — فالبوت لا يحمل أي مفتاح.
- **صانع الملصقات `.ملصق`:** يستخدم مكتبة [wa-sticker-formatter](https://www.npmjs.com/package/wa-sticker-formatter) (MIT، الإصدار 4.4.2) لتحويل الصور/الفيديو/الملصقات إلى ملصق WebP (pack «DAZAI BOT» وauthor «بوت دازاي»). المكتبة مثبتة في `package.json` وتحتاج `npm install` (وأمر `.تحديث` يشغّلها تلقائيًا).
- **اقتباس DAZAI VERIFIED:** فكرة القتباس المزخرف على كل ردود البوت (locationMessage بصورة مصغرة `assets/verified-thumb.jpg` مع اسم «DAZAI VERIFIED ✅») بكود المالك، ونُفّذت في `src/lib/verified-quote.js` وتُطبَّق في طبقة الإرسال `src/lib/outbound.js`.
- **تحويل @lid إلى رقم:** `src/lib/lid-resolver.js` يستخدم خرائط `lidMapping` القادمة من [Baileys](https://github.com/WhiskeySockets/Baileys) مع ذاكرة مؤقتة، ويُستعمل في `.منشن` و`.مخفي` و`.معلومات_المجموعه` لإظهار أسماء/أرقام الأعضاء بدل معرّفات LID الخام.
- **أوامر مبنية من أكواد المالك:** `.بروفايل` (`src/plugins/profile.js`) و`.المطور` ببطاقة `externalAdReply` وأزرار `cta_copy`/`cta_url` و`.لرابط` (رفع إلى catbox.moe) و`.معلومات` و`.نشر` و`.اخرج` و`.كتم`/`.فك_كتم` و`.سبام` و`.ملصق` و`.شوف` (بكود المالك عبر `downloadContentFromMessage` في `src/plugins/see.js`) — كُتبت أو عُدّلت داخل المشروع بأسلوب وإطارات هذا المستودع.
- **مصادر GitHub المستودعات المنشأة للمقارنة:** لم تُنسخ أكواد بوتات أخرى في هذه الإصدارات؛ أُعيدت كتابة الأفكار المتعلقة بالمزايا (بطاقة البروفايل، أزرار المطور، حماية البوت من الطرد، منشن LID) بالعربية داخل هذا المشروع.

## المزوّدات الموصولة (src/lib/providers.js)

بعد فحص حيّ لنقاط النهاية في 24 ديسمبر 2026 لم يبقَ شغّالًا إلا مزوّدان مجانيان بلا مفتاح. الترتيب: أولًا Worker محمد (`POST /chat` و`POST /transcribe`)، ثم هذه المزوّدات بالترتيب المضبوط في `config.json → providers`، ويُتخطى المزوّد الفاشل تلقائيًا.

### ترجمة (translate)

| المعرّف | الخدمة | نقطة النهاية | المفتاح | المصدر | الموثوقية |
|---|---|---|---|---|---|
| `google-free` | Google Translate (النقطة العامة) | `translate.googleapis.com/translate_a/single` | بلا مفتاح | `plugins/herramientas-translate.js` (عبر `@vitalets/google-translate-api`) | نفس نقطة Google العامة؛ قد تُقيّد الطلبات الكثيرة |

### صوت (tts)

| المعرّف | الخدمة | نقطة النهاية | المفتاح | المصدر | الموثوقية |
|---|---|---|---|---|---|
| `google-tts` | Google Translate TTS | `translate.google.com/translate_tts` | بلا مفتاح | `plugins/convertidor-tts.js` (عبر `node-gtts`) | نفس نقطة Google؛ قد تُقيّد الطلبات الكثيرة |

### توليد الصور

لا يوجد مزوّد صور عام شغّال حاليًا. توليد الصور يعمل عبر Cloudflare Workers AI (نص → صورة) إن ضُبطت مفاتيحه في `.env`، أو OpenAI `images/generations` إن ضُبط مفتاحه. تعديل الصورة «فوتوشوب» يحتاج Cloudflare أو OpenAI كذلك.

### الدردشة والتحميل والبحث

- **الدردشة:** Worker محمد (`dazai-chat`) فقط؛ لا يوجد مزوّد دردشة عام احتياطي شغّال.
- **التحميل:** تيك توك وإنستغرام وبينترست ويوتيوب تعمل بلا مفاتيح عبر `src/plugins/downloads.js` (1.10.8)؛ ومنذ 1.10.26 صار فيسبوك مدعومًا بكود YukiBot-MD في `src/plugins/yuki-11026.js`.
- **البحث:** `.بحث` يعتمد على ويكيبيديا فقط بعد إزالة مزوّد البحث العام المتوقف.

## ملاحظة إزالة المزوّدات غير الموثوقة (24 ديسمبر 2026)

فُحصت نقاط النهاية الحية لكل المزوّدات العامة التي كانت مستوحاة من قائمة GataBot-MD، وأُزيلت من الفهرس والإعدادات والاختبارات لأنها لم تعد ترد أو ترفض الطلبات أو تعيد صفحات خطأ/محتوى غير صالح:

- **دردشة:** `starlight-gemini` (رد خطأ)، `delirius-gptweb` (لا يستجيب)، `tanakadomp-deepseek` (لا يستجيب)، `vihangayt-chatgpt` (لا يستجيب)، `akuari-gpt` (نطاق تحوّل لصفحة أخرى)، `lolhuman-openai` (الخدمة غير موجودة)، `luminai` (لا يستجيب).
- **ترجمة:** `lolhuman-translate` (الخدمة غير موجودة).
- **صور:** `eliasar-text2img` (يعيد صفحة تحويل HTML بدل صورة).
- **تحميل يوتيوب:** `delirius-ytmp3` و`delirius-ytmp4` (لا يستجيب)، `stellar-ytmp3` و`stellar-ytmp4` (الخدمة غير موجودة)، `neoxr-ytmp3` (المفتاح العام تجاوز الحصة)، `siputzx-ytmp4` (كل العقد غير سليمة 503).
- **تحميل فيسبوك:** `dorratz-facebook` (الخدمة غير موجودة)، `delirius-facebook` (لا يستجيب)، `agatz-facebook` (نطاق منتهي/صفحة غير ذات صلة)، `neoxr-facebook` (المفتاح العام تجاوز الحصة).
- **بحث:** `delirius-google` (لا يستجيب).

أُبقيت فقط نقاط النهاية التي تأكد عملها فعليًا: Google Translate العامة وGoogle TTS. المفاتيح القديمة `GATA_*` لم تعد مستخدمة.

## كيف تغيّر الإعدادات

- من `config/config.json` قسم `providers`: `enabled`، `timeoutMs`، `maxAttempts`، وقوائم `chat`/`translate`/`image`/`tts`/`download`/`search` بالترتيب الذي تريد.
- من `.env`: `PROVIDERS_ENABLED=0` لتعطيل المزوّدات الاحتياطية كلها مؤقتًا.
- أي معرّف غير موجود في الفهرس يُحذف تلقائيًا عند التحقق من الإعدادات.

---

## 1.10.26 — أوامر منقولة من YukiBot-MD (نقل بكود المصدر ورخصته MIT)

المصدر: [iamDestroy/YukiBot-MD](https://github.com/iamDestroy/YukiBot-MD) — رخصة MIT. نُقل الكود ومسار الـAPI كما هو، وعُدّل فقط ما يلزم لتوافق السياق العربي والإطارات:

| الأمر | ملف المصدر في YukiBot-MD | نقطة النهاية المستخدمة |
|---|---|---|
| `.فيس` | `cmds/downloads/facebook.js` | قراءة صفحة الريل/الفيديو من facebook.com واستخراج `browser_native_hd_url`/`browser_native_sd_url` |
| `.بينترست` | `cmds/downloads/pinterest.js` | `https://fare.ink/dl/pin` و`https://fare.ink/search/pin` |
| `.يوتيوب` (صوت/فيديو) | `cmds/downloads/ytmp3.js` و`ytmp4.js` | `https://api.lempi.lat/dl/yta` و`/dl/ytv` بالمفتاح `montekey28` |
| `.تحميل` (عام) | يجمع `facebook.js`/`pinterest.js`/`ytmp3.js`/`ytmp4.js`/`tiktok.js`/`instagram.js`/`twitter.js`/`mediafire.js`/`gdrive.js` | تيك توك: `https://api.yuki-wabot.my.id/dl/tiktok` بمفتاح `YukiBot-MD`؛ إنستغرام: yuki ثم `api.ootaizumi.web.id` ثم `api.delirius.online` ثم `api.zenzxz.my.id`؛ تويتر: `https://api.fxtwitter.com/status/` |
| `.وايفو` / `.نيكو` | `cmds/anime/waifu.js` | `https://nekos.best/api/v2/` |
| `.اتشدي` | `cmds/utils/hd.js` | `https://us-central1-vector-ink.cloudfunctions.net/upscaleImage` ثم تحويل PNG بـffmpeg |
| `.جيت_كلون` | `cmds/utils/gitclone.js` | `https://api.github.com` (`/repos/...` و`/zipball`) |
| `.تفاعل_انمي` | `cmds/anime/shares.js` | `https://api.yuki-wabot.my.id/sfw/interaction` |
| `.تنفيذ_كود` | `cmds/owner/exec.js` | — (تنفيذ JS داخلي للمالك) |
| `.امر_نظام` | `cmds/owner/exec2.js` | — (تنفيذ أوامر نظام للمالك) |
| `.شوف` | `cmds/utils/read.js` | صار المسار الأساسي في `src/plugins/see.js`: `extractMessageContent` ثم `downloadContentFromMessage`، مع بقاء مسارات 1.10.4–1.10.15 احتياطًا |

- **الألعاب/الاقتصاد والإدارة (1.10.26 السابقة):** `.صيد` `.قنص` `.مغامره` `.دنجن` `.قلابه` `.روليت` `.اسبوعي` `.شهري` من `cmds/economy/*`، و`.حد_التحذيرات` من `cmds/group/setwarnlimit.js`، و`.صوره_المجموعه` من `cmds/group/setgpbanner.js`، و`.تطبيق` من `cmds/downloads/apk.js`.
- **تفاعل الأوامر التلقائي (1.10.26):** فكرة عامة من البوتات المنقولة (كل أمر يتفاعل بـ⏳ ثم ✅/❌ على رسالته) ونُفّذت محليًا في `withCommandReactions` داخل `src/commands/index.js`، ويمكن تخصيصها لكل أمر عبر خاصية `reactions`.
- الملفات: `src/plugins/yuki-11026.js` و`src/data/yuki.js` القديم للأوامر السابقة، والتسجيل في `src/commands/index.js`.

## 1.10.27 — إصلاح `.لرابط` بعدة سيرفرات رفع + تغطية القائمة لكل الأوامر

catbox صار يفشل عند الرفع، فنُقلت سيرفرات أمر `tourl` من [iamDestroy/YukiBot-MD — `cmds/utils/tourl.js`](https://github.com/iamDestroy/YukiBot-MD/blob/main/cmds/utils/tourl.js) (رخصة MIT) بواجهاتها وطريقة الرفع نفسها، وصار `.لرابط` (ومرادفه `.رفع`) يجرّبها بالترتيب حتى ينجح واحد، ويعيد الرابط والحجم واسم السيرفر:

| الترتيب | السيرفر | نقطة النهاية | طريقة الرفع | ملاحظة |
|---|---|---|---|---|
| 1 | `adofiles` | `https://cdn.adoolab.xyz/api/upload` | JSON: `filename` + `data` base64 + `expiration: never` | دائم (افتراضي Yuki) |
| 2 | `fare` | `https://u.fare.ink/api/upload` | multipart باسم الحقل `file` | دائم |
| 3 | `catbox` | `https://catbox.moe/user/api.php` | multipart: `reqtype=fileupload` + `fileToUpload` | القديم، بقي احتياطًا |
| 4 | `uguu` | `https://uguu.se/upload.php` | multipart باسم الحقل `files[]` | مؤقّت (حوالي 3 ساعات) |

- الملف: `src/plugins/upload.js` (`uploadToAdoFiles`، `uploadToFare`، `uploadToUguu`، `uploadToHosts`)، ويقبل وسيطًا اختياريًا لاختيار سيرفر: `.لرابط adofiles|fare|catbox|uguu|auto`، والاختبارات في `test/upload-hosts-11027.test.js`.
- بلا أي مفاتيح (كلها نقاط عامة)، ولا يوجد كود خاص منسوخ من Yuki غير منطق الرفع نفسه.
- القائمة: أُضيف قسم «عام» للقائمة الرئيسية (وبقي قسم المشرفين والأعضاء في زر «أوامر المجموعات» حتى تبقى القائمة ضمن 10 صفوف)، وأُضيف إيموجي مميز لكل أمر في `src/data/command-meta.js` كان يأخذ إيموجي القسم العام، مع اختبار `test/menu-coverage-11027.test.js` يتأكد أن كل أمر في السجل يظهر في قائمة قسم ويحمل إيموجيًا.

## الترخيص

هذا المستودع مرخّص MIT © 2026 haiderbyte (محمد) — [LICENSE](LICENSE).

---

## تحديث 1.12.3 — `.كتاب` و`.قطه`

- `.كتاب`: لو فشل بحث nezuko (`book-search`) أو ما رجّع نتائج — وهذا يصير مع الاستعلامات العربية — يبحث الأمر تلقائيًا في **Open Library** (`openlibrary.org/search.json`)، وإن ما لقى يبحث في **Internet Archive** (`archive.org/advancedsearch.php` مع `mediatype:texts` واستبعاد الكتب المقيّدة).
- تحميل الكتب من أرشيف الإنترنت يُبنى من قائمة ملفات الكتاب (`archive.org/metadata/<id>/files`): EPUB / PDF / TXT، ولو الصيغة غير متوفرة يرد البوت بذلك. الأزرار كما هي: اختيار الكتاب ثم صيغة التحميل.
- `.قطه`: الصورة تُجلب أولًا من مصدر nezuko `/api/fun/cat-image` (يرجّع الصورة نفسها لا JSON)، ومع أي فشل يرجع الأمر إلى Dazai API `/api/cat`.
- المصادر: Open Library Search API (openlibrary.org/dev/docs/api/search) و Internet Archive Advanced Search (archive.org/developers).

---

## yt-dlp (1.13.0)
- أداة **yt-dlp** الرسمية (https://github.com/yt-dlp/yt-dlp، Unlicense) — تُنزَّل نسختها المستقلة من إصدارات GitHub الرسمية (yt-dlp_linux/x64) إلى `bin/` أول استخدام، بلا أي مفتاح.
- أوامر `.جودات` و`.يوتيوب` في `src/plugins/ytdlp.js` والوحدة `src/lib/ytdlp.js` (كتابة خاصة): قائمة الجودات كأزرار ثم تنزيل الجودة وإرسالها مع تنظيف المؤقت.
- `.يوتيوب` يحتفظ بمصدر oceansaver القديم (في `downloads.js`) كبديل عند فشل yt-dlp.

## yt-dlp لكل المواقع (1.13.1)
- `tryYtDlpDownload` في `src/plugins/ytdlp.js`: يُستخدم في `.تحميل` قبل مصادر المنصات القديمة (يوتيوب، تيك توك، إنستغرام، فيسبوك، تويتر/X، سناب شات، بينترست...) عبر أداة yt-dlp الرسمية.
