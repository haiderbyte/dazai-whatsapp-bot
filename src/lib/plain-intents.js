/**
 * ملف: src/lib/plain-intents.js
 * الوظيفة: فهم جمل عربية عادية بدون بادئة أمر (مثل «كم رصيدي»، «اعطني هدية»،
 *         «سرق فلان») بمطابقة كلمات محلية بسيطة — بلا أي استدعاء للذكاء
 *         الاصطناعي. تُستخدم في الهاندلر بعد فشل تحليل الأمر المسبوق ببادئة.
 */

import { normalizeArabic, jidUser } from './text.js';

/** يزيل علامات الترقيم الطرفية و«يا بوت/يا دزاري/يا دزاي» من بداية الجملة */
function cleanPlainText(text) {
  let s = normalizeArabic(text);
  s = s.replace(/[؟?!.,،؛;:]+$/g, '').trim();
  s = s.replace(/^(?:يا\s+)?(?:بوت|دزاري|دزاي|مساعد)[\s،,]+/i, '');
  return s.trim();
}

/** قواعد الجمل العادية: id الأمر + تعبير + هل الباقي وسائط */
const PLAIN_RULES = [
  // اقتصاد ورصيد
  { id: 'gold', re: /^(?:كم|وش|ايش|شو|قديش|عرض|اعرض|وريني|ورني|قولي)\s+(?:رصيدي|رصيد|فلوسي|فلوس|جولدي|جولد|حسابي)(?:\s|$)/ },
  { id: 'gold', re: /^(?:رصيدي|فلوسي|جولدي|رصيد|فلوس)$/ },
  { id: 'xp', re: /^(?:كم|وش|اعرض|وريني)\s+(?:نقاطي|نقاط|خبرتي|خبره|مستواي|المستوي)$/ },
  { id: 'xp', re: /^(?:نقاطي|خبرتي|مستواي)$/ },
  { id: 'profile', re: /^(?:ملفي|حسابي|بروفايلي|بروفايل|عرض ملفي|شوف ملفي)$/ },
  { id: 'gift', re: /^(?:اعطني|عطيني|هات|ابي|ابغي|بدي|ارسل\s*لي|ارسللي|نزل\s*لي|خذ)\s+(?:هديه|هدية|هديه عشوائيه|هدية عشوائية)$/ },
  { id: 'gift', re: /^(?:هديه|هدية)$/ },
  { id: 'work', re: /^(?:اشتغل|اعمل|شغل|ابدا\s+العمل|روح\s+اشتغل)$/ },
  { id: 'crime', re: /^(?:جريمه|جريمة|اعمل\s+جريمه|سوي\s+جريمه)$/ },
  { id: 'steal', re: /^(?:سرق|اسرق|اسرقلي|سرقه)\s+(.+)$/, rest: true, target: true },
  { id: 'daily', re: /^(?:يومي|اليومي|خذ\s+يومي|عطني\s+يومي|اعطني\s+اليومي)$/ },
  { id: 'mine', re: /^(?:عدن|تعدين|منجم|روح\s+عدن)$/ },
  { id: 'gems', re: /^(?:جواهري|جواهر|الماس|كم\s+جواهري)$/ },
  { id: 'top', re: /^(?:ترتيب|المتصدرين|لوحه\s+المتصدرين|ترتيب\s+المجموعه)$/ },
  { id: 'shop', re: /^(?:متجر|المتجر|عرض\s+المتجر|فتح\s+المتجر)$/ },
  { id: 'inventory', re: /^(?:حقيبتي|حقيبه|مخزوني|شنطتي)$/ },
  // ذكاء وأدوات
  { id: 'translate', re: /^(?:ترجملي|ترجم\s+لي|ترجم)\s+(.+)$/, rest: true },
  { id: 'summarize', re: /^(?:لخصلي|لخص\s+لي|تلخيص|لخص)\s+(.+)$/, rest: true },
  { id: 'wiki', re: /^(?:ابحث\s+عن|بحث\s+عن|دور\s+علي|ابحث|بحث)\s+(.+)$/, rest: true },
  { id: 'calc', re: /^(?:احسبلي|احسب\s+لي|كم\s+يساوي|احسب)\s+(.+)$/, rest: true },
  { id: 'ask', re: /^(?:اسال\s+الذكاء|اسال|ذكاء)\s+(.+)$/, rest: true },
  { id: 'draw', re: /^(?:رسملي|رسم\s+لي|ولد\s+صوره|ارسم)\s+(.+)$/, rest: true },
  { id: 'tts', re: /^(?:اقرا\s+بصوت|قول\s+بصوت|صوتلي)\s+(.+)$/, rest: true },
  { id: 'remind', re: /^(?:ذكرني|فكرني)\s+(.+)$/, rest: true },
  { id: 'time', re: /^(?:كم\s+الساعه|كم\s+الساعة|وش\s+الوقت|الوقت|الساعه|الساعه\s+كم|تاريخ\s+اليوم)$/ },
  { id: 'ping', re: /^(?:سرعه|تسريع|بينج|وش\s+سرعتك)$/ },
  { id: 'connected', re: /^(?:متصل|انت\s+متصل|هل\s+انت\s+متصل)$/ },
  { id: 'help', re: /^(?:مساعده|مساعدة|ساعدني)$/ },
  { id: 'joke', re: /^(?:نكته|نكتة|ضحكني|قول\s+نكته)$/ },
  { id: 'fortune', re: /^(?:حظ|وش\s+حظي|حظي)$/ },
  { id: 'dice', re: /^(?:نرد|ارم\s+نرد|رمي\s+نرد)$/ },
  { id: 'coin', re: /^(?:عمله|عملة|اقلب\s+عمله)$/ },
  { id: 'tagAll', re: /^(?:منشن\s+الكل|تاك\s+للكل|نادي\s+الكل)(?:\s+(.+))?$/, rest: true }
];

/**
 * يبحث عن عضو في بيانات المجموعة باسمه الظاهر أو رقمه (لتنفيذ «سرق فلان»).
 * @returns {string|null} JID العضو أو null
 */
export function findMemberByName(metadata, name) {
  const needle = normalizeArabic(name || '').trim();
  if (!needle || !metadata || !Array.isArray(metadata.participants)) return null;
  for (const p of metadata.participants) {
    const pj = typeof p === 'string' ? { id: p } : p || {};
    // نفضّل رقم الهاتف على LID حتى يكون الهدف مفتاحًا موحّدًا
    const jid = pj.phoneNumber || pj.lid || pj.id;
    if (!jid) continue;
    const candidates = [
      pj.notify,
      pj.name,
      pj.pushName,
      pj.vname,
      pj.verifiedName,
      pj.phoneNumber ? jidUser(pj.phoneNumber) : '',
      jidUser(jid)
    ]
      .filter(Boolean)
      .map((v) => normalizeArabic(String(v)));
    if (candidates.some((c) => c === needle || (needle.length >= 3 && c.includes(needle)))) {
      return jid;
    }
  }
  return null;
}

/**
 * يحاول مطابقة جملة عادية مع أمر معروف.
 * @returns {{command: object, rest: string, args: string[], targetJid: string|null}|null}
 */
export function matchPlainIntent(text, registry, { metadata = null } = {}) {
  const clean = cleanPlainText(text);
  if (!clean || clean.length > 160) return null;
  if (!registry || typeof registry.findById !== 'function') return null;

  for (const rule of PLAIN_RULES) {
    const m = clean.match(rule.re);
    if (!m) continue;
    const command = registry.findById(rule.id);
    if (!command) continue;
    const rest = rule.rest ? String(m[1] || '').trim() : '';
    let targetJid = null;
    if (rule.target && rest && metadata) {
      targetJid = findMemberByName(metadata, rest);
    }
    return {
      command,
      rest,
      args: rest ? rest.split(/\s+/).filter(Boolean).slice(0, 20) : [],
      targetJid
    };
  }
  return null;
}
