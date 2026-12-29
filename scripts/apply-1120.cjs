const fs = require('fs');

function patch(file, pairs) {
  let s = fs.readFileSync(file, 'utf8');
  for (const [a, b] of pairs) {
    if (!s.includes(a)) throw new Error('missing in ' + file + ': ' + a.slice(0, 80));
    s = s.replace(a, b);
  }
  fs.writeFileSync(file, s);
}

// ===== src/lib/ai.js: إضافة readImage =====
patch('src/lib/ai.js', [[
`  async _readImageResponse(res) {`,
`  /**
   * قراءة صورة (نص/وصف) عبر نموذج رؤية:
   *  1) Cloudflare Workers AI (llama vision) إن ضُبط CLOUDFLARE_ACCOUNT_ID وCLOUDFLARE_API_TOKEN.
   *  2) OpenAI vision إن ضُبط OPENAI_API_KEY.
   * يرجع النص المستخرج.
   */
  async readImage(buffer, mimetype = 'image/jpeg', prompt = '') {
    if (!buffer || buffer.length === 0) throw new AIError('bad_input', 'لا يوجد صورة');
    const ask = sanitizeText(
      prompt || 'اقرأ كل النص الظاهر في الصورة واكتبه كما هو. إن لم تحتوِ الصورة نصًا فصف محتواها باختصار.',
      500
    );
    let lastErr = null;

    const accountId = this.env.CLOUDFLARE_ACCOUNT_ID;
    const cfToken = this.env.CLOUDFLARE_API_TOKEN;
    if (accountId && cfToken && /^[a-f0-9]{32}$/i.test(accountId)) {
      try {
        const model = this.imageCfg.visionModel || '@cf/meta/llama-3.2-11b-vision-instruct';
        const url = 'https://api.cloudflare.com/client/v4/accounts/' + accountId + '/ai/run/' + model;
        const res = await this.fetch(url, {
          method: 'POST',
          headers: { authorization: 'Bearer ' + cfToken, 'content-type': 'application/json' },
          body: JSON.stringify({
            messages: [
              {
                role: 'user',
                content: [
                  { type: 'text', text: ask },
                  { type: 'image', image: [...buffer] }
                ]
              }
            ]
          }),
          signal: this._timeout(90000)
        });
        if (!res.ok) throw new AIError('upstream', 'خدمة قراءة الصورة ردت بخطأ ' + res.status);
        const json = await res.json().catch(() => null);
        const text = sanitizeText(json?.result?.response || AIClient.extractText(json), 4000);
        if (text) return text;
        throw new AIError('empty', 'ما طلع نص من الصورة');
      } catch (err) {
        lastErr =
          err instanceof AIError
            ? err
            : err?.name === 'TimeoutError' || err?.name === 'AbortError'
              ? new AIError('timeout', 'قراءة الصورة تأخرت')
              : new AIError('network', 'تعذّر الاتصال بخدمة قراءة الصورة');
      }
    }

    const openaiKey = this.env.OPENAI_API_KEY;
    if (openaiKey) {
      try {
        const base = (this.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\\/+$/, '');
        const res = await this.fetch(base + '/chat/completions', {
          method: 'POST',
          headers: { authorization: 'Bearer ' + openaiKey, 'content-type': 'application/json' },
          body: JSON.stringify({
            model: this.imageCfg.visionOpenaiModel || 'gpt-4o-mini',
            messages: [
              {
                role: 'user',
                content: [
                  { type: 'text', text: ask },
                  { type: 'image_url', image_url: { url: 'data:' + mimetype + ';base64,' + buffer.toString('base64') } }
                ]
              }
            ]
          }),
          signal: this._timeout(90000)
        });
        if (!res.ok) throw new AIError('upstream', 'خدمة قراءة الصورة ردت بخطأ ' + res.status);
        const json = await res.json().catch(() => null);
        const text = sanitizeText(AIClient.extractText(json), 4000);
        if (text) return text;
        throw new AIError('empty', 'ما طلع نص من الصورة');
      } catch (err) {
        lastErr =
          err instanceof AIError
            ? err
            : err?.name === 'TimeoutError' || err?.name === 'AbortError'
              ? new AIError('timeout', 'قراءة الصورة تأخرت')
              : new AIError('network', 'تعذّر الاتصال بخدمة قراءة الصورة');
      }
    }

    if (lastErr) throw lastErr;
    throw new AIError(
      'vision_not_configured',
      'قراءة الصور تحتاج إعداد CLOUDFLARE_ACCOUNT_ID وCLOUDFLARE_API_TOKEN أو OPENAI_API_KEY في ملف .env'
    );
  }

  async _readImageResponse(res) {`
]]);

// ===== src/handler.js =====
patch('src/handler.js', [
[
`import { parseCommand, normalizeArabic, extractTargetJid, jidUser } from './lib/text.js';`,
`import { parseCommand, normalizeArabic, extractTargetJid, jidUser } from './lib/text.js';`
],
[
`const { getContentType, downloadMediaMessage } = baileys;`,
`// 1.12.0: مساعدات كابتشا والملخص اليومي والتحقق من إجابة الكابتشا\nimport { buildCaptchaQuestion, isCaptchaAnswer, formatDailyDigest } from './plugins/extra-admin.js';\n\nconst { getContentType, downloadMediaMessage } = baileys;\n\n/** 1.12.0: هل النص حروف إنجليزية كبيرة في معظمه؟ (لمنع الكابس) */\nexport function isMostlyCaps(text) {\n  const s = String(text || '').trim();\n  if (s.length < 12) return false;\n  const letters = s.match(/[A-Za-z]/g) || [];\n  if (letters.length < 8) return false;\n  const upper = letters.filter((ch) => ch === ch.toUpperCase()).length;\n  return upper / letters.length >= 0.7;\n}\n\n/** 1.12.0: هل الرسالة معاد توجيهها (forward)؟ */\nexport function isForwardedMessage(message, contentInfo = null) {\n  if (contentInfo?.isForwarded || Number(contentInfo?.forwardingScore || 0) > 0) return true;\n  const m = message || {};\n  if (m.forwardedNewsletterMessageInfo) return true;\n  if (Number(m.messageContextInfo?.forwardingScore || 0) > 0) return true;\n  for (const val of Object.values(m)) {\n    if (!val || typeof val !== 'object') continue;\n    const ci = val.contextInfo;\n    if (ci?.isForwarded || Number(ci?.forwardingScore || 0) > 0 || ci?.forwardedNewsletterMessageInfo) return true;\n  }\n  return false;\n}\n\n/** 1.12.0: تاريخ وساعة المنطقة الزمنية (لملخص المجموعة اليومي) */\nexport function adenDateTimeParts(ms = Date.now(), tz = 'Asia/Aden') {\n  const d = new Date(ms);\n  try {\n    const dateKey = new Intl.DateTimeFormat('en-CA', {\n      timeZone: tz,\n      year: 'numeric',\n      month: '2-digit',\n      day: '2-digit'\n    }).format(d);\n    const hour = Number(\n      new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hour12: false }).format(d)\n    );\n    return { dateKey, hour };\n  } catch {\n    return { dateKey: d.toISOString().slice(0, 10), hour: d.getUTCHours() };\n  }\n}`
],
[
`function getContextInfo(message) {\n  try {\n    const type = getContentType(message);\n    if (!type) return null;\n    const content = message[type];\n    return content?.contextInfo || null;\n  } catch {\n    return null;\n  }\n}`,
`function localContentType(message) {\n  if (!message || typeof message !== 'object') return null;\n  for (const k of Object.keys(message)) {\n    if (k === 'messageContextInfo' || k === 'senderKeyDistributionMessage') continue;\n    if (message[k] && typeof message[k] === 'object') return k;\n  }\n  return null;\n}\n\nfunction getContextInfo(message) {\n  try {\n    const type = (typeof getContentType === 'function' ? getContentType(message) : null) || localContentType(message);\n    if (!type) return null;\n    const content = message[type];\n    return content?.contextInfo || null;\n  } catch {\n    return null;\n  }\n}`
],
[
`    // آخر أسماء عرض معروفة لكل مرسل (لصورة الترحيب ومنشن العضو الجديد)\n    this.pushNames = new LruCache(400);\n  }`,
`    // آخر أسماء عرض معروفة لكل مرسل (لصورة الترحيب ومنشن العضو الجديد)\n    this.pushNames = new LruCache(400);\n    // 1.12.0: حالات المزايا الجديدة في الذاكرة (كابتشا، بطيء، ملخص يومي)\n    this.captcha = new Map();\n    this.slowTimes = new Map();\n    this.absenceNotified = new Map();\n    this.digest = new Map();\n    this.digestTimer = null;\n  }`
],
[
`    if (!sender) return;\n    if (msg.pushName) this.pushNames.set(sender, String(msg.pushName).slice(0, 60));`,
`    if (!sender) return;\n    // 1.12.0: تسجيل آخر رسائل المجموعة في الذاكرة (لأمر .امسح)\n    if (isGroup && key.id) {\n      const rt = this.services.runtime;\n      if (rt) {\n        if (!(rt.recentMessages instanceof Map)) rt.recentMessages = new Map();\n        const arr = rt.recentMessages.get(jid) || [];\n        arr.push({ remoteJid: jid, id: key.id, fromMe: false, participant: sender });\n        while (arr.length > 60) arr.shift();\n        rt.recentMessages.set(jid, arr);\n      }\n    }\n    if (msg.pushName) this.pushNames.set(sender, String(msg.pushName).slice(0, 60));`
],
[
`    // 1.11.0: تقدّم مهمة «أرسل رسائل» — كل رسالة من عضو مسموح له تُحسب في مجموعته`,
`    const groupSettings = isGroup ? this.services.groups?.get?.(jid) : null;\n\n    // 1.12.0: كابتشا العضو الجديد — أول رسالة منه بعد الدخول لازم تكون إجابة صحيحة\n    if (isGroup && text) {\n      const ckey = jid + ':' + senderKey;\n      const pending = this.captcha.get(ckey);\n      if (pending) {\n        if (isCaptchaAnswer(text, pending.answer)) {\n          if (pending.timer) clearTimeout(pending.timer);\n          this.captcha.delete(ckey);\n          await this.services.outbound\n            .sendText(jid, '✅ تم التحقق من ' + pending.mention + '، أهلاً بك.', { mentions: [pending.jid] })\n            .catch(() => {});\n          return;\n        }\n        pending.tries -= 1;\n        if (pending.tries <= 0) {\n          if (pending.timer) clearTimeout(pending.timer);\n          this.captcha.delete(ckey);\n          await this._kickForCaptcha(jid, pending);\n          return;\n        }\n        await this._safeSend(\n          jid,\n          '❌ إجابة غلط. باقي عندك ' + pending.tries + ' محاولة — الجواب على: ' + pending.q + ' = ؟',\n          msg\n        );\n        return;\n      }\n    }\n\n    // 1.12.0: الوضع البطيء + منع الكابس + منع التوجيه (لغير المشرفين)\n    if (isGroup && !senderAdmin && !owner && groupSettings) {\n      if (Number(groupSettings.slowmode) > 0) {\n        const skey = jid + ':' + senderKey;\n        const last = this.slowTimes.get(skey) || 0;\n        const now = Date.now();\n        const gap = Number(groupSettings.slowmode) * 1000;\n        if (last && now - last < gap) {\n          if (botAdmin) await this._deleteMessageSafe(jid, msg.key);\n          return;\n        }\n        this.slowTimes.set(skey, now);\n        if (this.slowTimes.size > 2000) {\n          const old = this.slowTimes.keys().next().value;\n          this.slowTimes.delete(old);\n        }\n      }\n      if (groupSettings.antiCaps && isMostlyCaps(text)) {\n        if (botAdmin) await this._deleteMessageSafe(jid, msg.key);\n        await this._safeSend(jid, '🔠 يبدو أنك كتبت بحروف كبيرة (كابس) — حاول تكتب بحروف عادية.', msg);\n        return;\n      }\n      if (groupSettings.antiForward && isForwardedMessage(msg.message, contentInfo)) {\n        if (botAdmin) await this._deleteMessageSafe(jid, msg.key);\n        await this._safeSend(jid, '↪️ الرسائل المعاد توجيهها ممنوعة في هذه المجموعة.', msg);\n        return;\n      }\n    }\n\n    // 1.12.0: رد تلقائي على من يذكر عضوًا غائبًا (.غائب)\n    if (isGroup && this.services.extra?.findAbsent) {\n      const targets = [...new Set([...(mentions || []), ...(quotedParticipant ? [quotedParticipant] : [])])];\n      const absent = this.services.extra.findAbsent(targets);\n      if (absent) {\n        const ids = [sender, senderKey, ...(senderRecord.ids || [])].map(jidUser).filter(Boolean);\n        if (!ids.includes(absent.key)) {\n          const nkey = jid + ':' + senderKey + ':' + absent.key;\n          const last = this.absenceNotified.get(nkey) || 0;\n          if (!last || Date.now() - last > 10 * 60 * 1000) {\n            this.absenceNotified.set(nkey, Date.now());\n            const mm = members.mentionOf\n              ? members.mentionOf(absent.key)\n              : { text: '@' + absent.key, jids: [absent.key] };\n            await this.services.outbound\n              .sendText(jid, '🌙 ' + mm.text + ' غائب حاليًا: ' + (absent.reason || 'مشغول'), {\n                quoted: msg,\n                mentions: mm.jids\n              })\n              .catch(() => {});\n          }\n        }\n      }\n    }\n\n    // 1.12.0: عدّ رسائل المجموعة للملخص اليومي\n    if (isGroup && groupSettings?.dailyDigest) this._recordDigest(jid, senderKey);\n\n    // 1.11.0: تقدّم مهمة «أرسل رسائل» — كل رسالة من عضو مسموح له تُحسب في مجموعته`
],
[
`    // فهم جملة عربية عادية بدون بادئة أمر (مطابقة محلية بلا ذكاء اصطناعي)\n    if (!command) {`,
`    // 1.12.0: الردود التلقائية بكلمات مفتاحية (قبل فهم الجمل العادية)\n    if (!command && isGroup && text && groupSettings?.autoReplies) {\n      const incoming = normalizeArabic(text);\n      for (const [trigger, reply] of Object.entries(groupSettings.autoReplies)) {\n        const t = normalizeArabic(trigger);\n        if (t && t.length >= 2 && incoming.includes(t)) {\n          try {\n            await this.services.outbound.sendText(jid, String(reply), { quoted: msg });\n          } catch {\n            // الرد التلقائي تحسيني\n          }\n          return;\n        }\n      }\n    }\n\n    // فهم جملة عربية عادية بدون بادئة أمر (مطابقة محلية بلا ذكاء اصطناعي)\n    if (!command) {`
],
[
`      access: this.services.access,\n      stickers: this.services.stickers,`,
`      access: this.services.access,\n      // 1.12.0: مخزن الغياب (.غائب/.راجع)\n      extra: this.services.extra,\n      stickers: this.services.stickers,`
],
[
`  async _safeSend(jid, text, quoted) {\n    try {\n      await this.services.outbound.sendText(jid, text, { quoted });\n    } catch {\n      // تجاهل\n    }\n  }`,
`  async _safeSend(jid, text, quoted) {\n    try {\n      await this.services.outbound.sendText(jid, text, { quoted });\n    } catch {\n      // تجاهل\n    }\n  }\n\n  /** 1.12.0: حذف رسالة بصمت (إن كان البوت مشرفًا) */\n  async _deleteMessageSafe(jid, key) {\n    if (!key) return false;\n    try {\n      if (typeof this.services.outbound?.deleteMessage === 'function') {\n        await this.services.outbound.deleteMessage(jid, key);\n        return true;\n      }\n      if (typeof this.sock?.sendMessage === 'function') {\n        await this.sock.sendMessage(jid, { delete: key });\n        return true;\n      }\n    } catch {\n      // الحذف تحسيني\n    }\n    return false;\n  }\n\n  /** 1.12.0: يرسل سؤال كابتشا لعضو جديد ويضبط مؤقت الطرد */\n  async _issueCaptcha(groupId, memberJid, name = '') {\n    const q = buildCaptchaQuestion();\n    const ckey = groupId + ':' + memberJid;\n    const old = this.captcha.get(ckey);\n    if (old?.timer) clearTimeout(old.timer);\n    const mention = name ? name + ' (@' + jidUser(memberJid) + ')' : '@' + jidUser(memberJid);\n    const entry = {\n      jid: memberJid,\n      mention,\n      name,\n      q: q.text,\n      answer: q.answer,\n      tries: 3,\n      timer: null\n    };\n    entry.timer = setTimeout(() => {\n      const cur = this.captcha.get(ckey);\n      if (!cur || cur !== entry) return;\n      this.captcha.delete(ckey);\n      this._kickForCaptcha(groupId, entry).catch(() => {});\n    }, 60000);\n    entry.timer.unref?.();\n    this.captcha.set(ckey, entry);\n    try {\n      await this.services.outbound.sendText(\n        groupId,\n        '🔐 تحقق العضوية\\nأجب على السؤال خلال 60 ثانية: ' + q.text + ' = ؟\\nعندك 3 محاولات.',\n        { mentions: [memberJid] }\n      );\n    } catch {\n      // إرسال الكابتشا تحسيني\n    }\n  }\n\n  /** 1.12.0: طرد عضو لم يجتز الكابتشا (إن كان البوت مشرفًا) */\n  async _kickForCaptcha(groupId, entry) {\n    const meta = await this._groupMetadata(groupId, { fresh: true });\n    const botJid = this.sock?.user?.id || '';\n    if (!meta || !isBotAdmin(meta, botJid)) return;\n    try {\n      await this.sock.groupParticipantsUpdate(groupId, [entry.jid], 'remove');\n      await this.services.outbound\n        .sendText(groupId, '⌛ ' + entry.mention + ' ما جاوب على التحقق وتم طرده.', { mentions: [entry.jid] })\n        .catch(() => {});\n    } catch (err) {\n      this.logger?.warn?.({ err: err?.message }, 'تعذّر طرد عضو لم يجتز الكابتشا');\n    }\n  }\n\n  /** 1.12.0: يضيف رسالة لعدّاد الملخص اليومي للمجموعة ويشغّل المؤقت */\n  _recordDigest(jid, userKey) {\n    const tz = this.cfg?.timezone || 'Asia/Aden';\n    const { dateKey } = adenDateTimeParts(Date.now(), tz);\n    let state = this.digest.get(jid);\n    if (!state || state.date !== dateKey) {\n      state = { date: dateKey, sentDate: null, total: 0, users: new Map() };\n      this.digest.set(jid, state);\n    }\n    state.total += 1;\n    state.users.set(userKey, (state.users.get(userKey) || 0) + 1);\n    this._ensureDigestTimer();\n  }\n\n  _ensureDigestTimer() {\n    if (this.digestTimer) return;\n    this.digestTimer = setInterval(() => {\n      this.runDailyDigests().catch(() => {});\n    }, 5 * 60 * 1000);\n    this.digestTimer.unref?.();\n  }\n\n  /** 1.12.0: يرسل الملخص اليومي للمجموعات المفعّلة آخر اليوم (بعد 23:00 بتوقيت عدن) */\n  async runDailyDigests(now = Date.now()) {\n    const tz = this.cfg?.timezone || 'Asia/Aden';\n    const { dateKey, hour } = adenDateTimeParts(now, tz);\n    if (hour < 23) return 0;\n    let sent = 0;\n    for (const [jid, state] of this.digest.entries()) {\n      if (state.sentDate === dateKey || !state.total) continue;\n      const settings = this.services.groups?.get?.(jid);\n      if (!settings?.dailyDigest) continue;\n      const top = [...state.users.entries()]\n        .sort((a, b) => b[1] - a[1])\n        .slice(0, 5)\n        .map(([u, count]) => ({\n          name: this.pushNames?.get?.(u) || jidUser(u),\n          count\n        }));\n      const body = formatDailyDigest({ dateKey, total: state.total, top });\n      try {\n        await this.services.outbound.sendText(jid, body);\n        state.sentDate = dateKey;\n        sent += 1;\n      } catch {\n        // نعيد المحاولة في الدورة القادمة\n      }\n    }\n    return sent;\n  }\n\n  /** 1.12.0: مضاد الغزو — يسجل الداخلين ويرجع true إن كان يجب تجاهلهم (غزو نشط) */\n  async _handleRaidOnJoin({ id, participants = [], botAdmin = false }) {\n    const rt = this.services.runtime;\n    if (!rt) return false;\n    if (!(rt.raidState instanceof Map)) rt.raidState = new Map();\n    const now = Date.now();\n    const entry = rt.raidState.get(id) || { times: [], lockedUntil: 0 };\n    if (entry.lockedUntil && now < entry.lockedUntil) {\n      if (botAdmin) {\n        for (const p of participants) {\n          const raw = typeof p === 'string' ? p : p?.id || p?.lid || p?.phoneNumber;\n          if (!raw) continue;\n          try {\n            await this.sock.groupParticipantsUpdate(id, [raw], 'remove');\n          } catch {\n            // نتجاهل فشل الطرد\n          }\n        }\n        await this._safeSend(id, '🚨 غزو نشط — تم طرد الداخلين الجدد مؤقتًا. المشرف يكتب .فك_الغزو لإلغاء القفل.');\n      }\n      return true;\n    }\n    const additions = Array.from({ length: Math.max(1, participants.length || 1) }, () => now);\n    entry.times = [...(entry.times || []).filter((t) => now - t < 10000), ...additions];\n    entry.lockedUntil = 0;\n    if (entry.times.length >= 5) {\n      entry.lockedUntil = now + 120000;\n      rt.raidState.set(id, entry);\n      if (botAdmin && typeof this.sock?.groupSettingUpdate === 'function') {\n        try {\n          await this.sock.groupSettingUpdate(id, 'announcement');\n        } catch {\n          // قفل المجموعة تحسيني\n        }\n      }\n      if (botAdmin) {\n        for (const p of participants) {\n          const raw = typeof p === 'string' ? p : p?.id || p?.lid || p?.phoneNumber;\n          if (!raw) continue;\n          try {\n            await this.sock.groupParticipantsUpdate(id, [raw], 'remove');\n          } catch {\n            // نتجاهل فشل الطرد\n          }\n        }\n      }\n      await this._safeSend(\n        id,\n        '🚨 تم رصد غزو (دخول مجموعة دفعة واحدة) — تم قفل المجموعة مؤقتًا. المشرفون يكتبون .فك_الغزو لإلغاء القفل.'\n      );\n      return true;\n    }\n    rt.raidState.set(id, entry);\n    return false;\n  }`
],
[
`    const settings = this.services.groups.get(id);\n    if (isAdd ? !settings.welcome : !settings.goodbye) return;\n    const template = isAdd\n      ? settings.welcomeText || 'أهلًا {name}'\n      : settings.goodbyeText || 'مع السلامة {name} 👋';\n\n    // اسم المجموعة وعدد الأعضاء لصورة الترحيب welcome2 (تُقرأ مرة لكل حدث)\n    const meta = await this._groupMetadata(id);`,
`    const settings = this.services.groups.get(id);\n    // اسم المجموعة وعدد الأعضاء لصورة الترحيب welcome2 (تُقرأ مرة لكل حدث)\n    const meta = await this._groupMetadata(id);\n    const botJid = this.sock?.user?.id || '';\n    const botAdmin = meta ? isBotAdmin(meta, botJid) : false;\n\n    // 1.12.0: مضاد الغزو عند الدخول الجماعي\n    if (isAdd && settings.antiRaid) {\n      const blocked = await this._handleRaidOnJoin({ id, participants, botAdmin });\n      if (blocked) return;\n    }\n\n    const shouldGreet = isAdd ? Boolean(settings.welcome) : Boolean(settings.goodbye);\n    const shouldCaptcha = isAdd && Boolean(settings.captcha);\n    if (!shouldGreet && !shouldCaptcha) return;\n    const template = isAdd\n      ? settings.welcomeText || 'أهلًا {name}'\n      : settings.goodbyeText || 'مع السلامة {name} 👋';`
],
[
`    const baseMembers = createMemberDirectory({ metadata: meta, pushNames: this.pushNames });\n\n    for (const p of participants) {`,
`    const baseMembers = createMemberDirectory({ metadata: meta, pushNames: this.pushNames });\n\n    if (shouldGreet) for (const p of participants) {`
],
[
`      try {\n        await this.services.outbound.sendText(id, text, { mentions: mm.jids.length ? mm.jids : [jid] });\n      } catch (err) {\n        this.logger?.warn?.({ err: err?.message }, isAdd ? 'فشل إرسال الترحيب' : 'فشل إرسال الوداع');\n      }\n    }\n  }`,
`      try {\n        await this.services.outbound.sendText(id, text, { mentions: mm.jids.length ? mm.jids : [jid] });\n      } catch (err) {\n        this.logger?.warn?.({ err: err?.message }, isAdd ? 'فشل إرسال الترحيب' : 'فشل إرسال الوداع');\n      }\n    }\n\n    // 1.12.0: كابتشا الأعضاء الجدد (.تحقق)\n    if (shouldCaptcha) {\n      const botIds = [...botIdentifiers(this.sock?.user || {}), ...getBotIdentity()].filter(Boolean);\n      const added = [];\n      for (const p of participants) {\n        const rawJid = typeof p === 'string' ? p : (p.id || p.lid || p.phoneNumber);\n        if (!rawJid) continue;\n        const members = createMemberDirectory({ metadata: meta, pushNames: this.pushNames, extra: [p] });\n        const rec = members.resolve(rawJid);\n        const jidKey = rec.key || rawJid;\n        if (botIds.some((b) => sameUser(b, jidKey))) continue;\n        const name = this._memberName(jidKey, p, members) || rec.name || '';\n        added.push({ jidKey, name });\n      }\n      for (const m of added) await this._issueCaptcha(id, m.jidKey, m.name);\n    }\n  }`
]
]);

// ===== src/commands/index.js =====
patch('src/commands/index.js', [
[
`import { missionCommands } from '../plugins/missions.js';\nimport { emojiForCommand } from '../data/command-meta.js';`,
`import { missionCommands } from '../plugins/missions.js';\n// 1.12.0: أوامر المزايا الجديدة (ألعاب، أدوات، إدارة مجموعات، ذكاء)\nimport { extraGameCommands } from '../plugins/extra-games.js';\nimport { extraToolCommands } from '../plugins/extra-tools.js';\nimport { extraAdminCommands } from '../plugins/extra-admin.js';\nimport { extraAiCommands } from '../plugins/extra-ai.js';\nimport { emojiForCommand } from '../data/command-meta.js';`
],
[
`    ...levelupCommands,\n    ...extraCommands\n  ];`,
`    ...levelupCommands,\n    // 1.12.0: المزايا الجديدة (كره_الحظ/مناجم/تاروت، غائب/بومودورو/وحدات/مرادف/كلمات،\n    // قواعد/تحقق/مضاد/بطيء/امسح/كبير/توجيه/رد/ملاحظه/بلاغ/ملخص_يومي/تصويت/تابع_قناه،\n    // لخص_رابط/اقرا_صوره/لخص_ملف/برومبت/هاشتاق/صياغه/تصحيح)\n    ...extraGameCommands,\n    ...extraToolCommands,\n    ...extraAdminCommands,\n    ...extraAiCommands,\n    ...extraCommands\n  ];`
]
]);

// ===== src/data/command-meta.js =====
patch('src/data/command-meta.js', [[
`      levelup: '📈',\n      deleteMsg: '🗑️'\n    };`,
`      levelup: '📈',\n      deleteMsg: '🗑️',\n      // 1.12.0: إيموجي الأوامر الجديدة\n      eightBall: '🎱',\n      mines: '💣',\n      tarot: '🔮',\n      absent: '🌙',\n      back: '↩️',\n      pomodoro: '🍅',\n      units: '📐',\n      synonym: '📖',\n      lyrics: '🎤',\n      followChannel: '📡',\n      rules: '📜',\n      captcha: '🔐',\n      antiRaid: '🚨',\n      raidLift: '🛡️',\n      slowmode: '🐢',\n      purge: '🧹',\n      antiCaps: '🔠',\n      antiForward: '↪️',\n      autoReply: '💬',\n      notes: '🗒️',\n      report: '🚩',\n      dailyDigest: '📊',\n      poll: '📊',\n      linkSummary: '🔗',\n      readImage: '🧐',\n      fileSummary: '🗂️',\n      prompt: '📌',\n      hashtags: '#️⃣',\n      rewrite: '✨',\n      correct: '🖊️'\n    };`
]]);

// ===== src/index.js =====
patch('src/index.js', [
[
`import { ImageStore } from './data/images.js';`,
`import { ImageStore } from './data/images.js';\nimport { ExtraStore } from './data/extras.js';`
],
[
`  const images = new ImageStore({ dataDir });`,
`  const images = new ImageStore({ dataDir });\n  // 1.12.0: مخزن المزايا الإضافية (وضع الغياب .غائب)\n  const extra = new ExtraStore({ dataDir });`
],
[
`    stickers,\n    images,\n    ai,`,
`    stickers,\n    images,\n    extra,\n    ai,`
],
[
`      stickers.close();\n      images.close();`,
`      stickers.close();\n      images.close();\n      extra.close();`
]
]);

// ===== package.json =====
patch('package.json', [[
`  "version": "1.11.8",`,
`  "version": "1.12.0",`
]]);

console.log('patched ok');
