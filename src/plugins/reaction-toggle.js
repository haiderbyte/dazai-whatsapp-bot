/**
 * ملف: src/plugins/reaction-toggle.js
 * الوظيفة (1.11.1): أوامر المالك للتحكم بالتفاعل، والحالة تُحفظ في data/reactions.json:
 *   .تفاعل تشغيل | .تفاعل ايقاف   → تفاعل البوت على كل رسالة يرسلها المالك
 *                                   (نص، صورة، فيديو، ملصق، صوت، ملف...) بإيموجي متنوّعة
 *   .تفاعل الاوامر تشغيل | ايقاف   → التفاعل التلقائي على رسائل الأوامر والقوائم لكل الناس
 *   .تفاعل                          → يعرض الحالة
 */
import { errFrame, kv, DIVIDER } from '../lib/frames.js';
import { normalizeArabic, normalizeDigits } from '../lib/text.js';
import {
  reactionsEnabled,
  setReactionsEnabled,
  ownerReactionsEnabled,
  setOwnerReactions
} from '../data/reactions.js';
import { OWNER_REACTION_EMOJIS } from '../lib/owner-reactions.js';

const ON_WORDS = ['تشغيل', 'شغل', 'فعل', 'تفعيل', 'on', '1', 'true'];
const OFF_WORDS = ['ايقاف', 'إيقاف', 'وقف', 'اطفي', 'إطفي', 'طفئ', 'اطفاء', 'off', '0', 'false'];
const TOGGLE_WORDS = ['بدل', 'تبديل', 'عكس', 'toggle'];
const COMMANDS_WORDS = ['الاوامر', 'الأوامر', 'اوامر', 'أوامر', 'commands'];

/** يقرأ تعليمة تشغيل/إيقاف من كلمة */
function parseToggle(word, current) {
  if (ON_WORDS.includes(word)) return true;
  if (OFF_WORDS.includes(word)) return false;
  if (TOGGLE_WORDS.includes(word)) return !current;
  return null;
}

export const reactionToggleCommand = {
  id: 'reactionToggle',
  name: 'تفاعل',
  aliases: ['تفاعل_الاوامر', 'تفاعل_الأوامر', 'رياكشن', 'التفاعل', 'reactions'],
  category: 'owner',
  description: 'تشغيل/إيقاف تفاعل البوت على رسائل المالك (كل الرسائل)، وعلى رسائل الأوامر (للمالك)',
  usage: '.تفاعل تشغيل | .تفاعل ايقاف | .تفاعل الاوامر ايقاف',
  ownerOnly: true,
  // لا نحتاج تفاعلًا على رسالة أمر المالك
  reactions: false,
  async run(ctx) {
    const words = (ctx.args || []).map((w) => normalizeArabic(normalizeDigits(String(w ?? '')).trim())).filter(Boolean);
    const ownerOn = ownerReactionsEnabled();
    const commandsOn = reactionsEnabled();
    const statusLines = () => [
      kv('تفاعل رسائل المالك', ownerOn ? '✅ مفعّل' : '❌ متوقف'),
      kv('تفاعل رسائل الأوامر', commandsOn ? '✅ مفعّل' : '❌ متوقف'),
      kv('إيموجيات المالك', `${OWNER_REACTION_EMOJIS.length} إيموجي: ${OWNER_REACTION_EMOJIS.slice(0, 8).join(' ')}`),
      DIVIDER,
      'تشغيل/إيقاف تفاعل رسائلك: .تفاعل تشغيل | .تفاعل ايقاف',
      'تشغيل/إيقاف تفاعل الأوامر: .تفاعل الاوامر تشغيل | .تفاعل الاوامر ايقاف'
    ];

    if (!words.length) {
      return ctx.panel('💠 التفاعل', statusLines());
    }

    // .تفاعل الاوامر تشغيل|ايقاف
    if (COMMANDS_WORDS.includes(words[0])) {
      const next = parseToggle(words[1] || '', commandsOn);
      if (next === null) return ctx.reply(errFrame('اكتب «تشغيل» أو «ايقاف» بعد «الاوامر». مثال: .تفاعل الاوامر ايقاف', 'تفاعل'));
      const applied = setReactionsEnabled(next);
      return ctx.panel('💠 تفاعل الأوامر', [
        kv('قبل', commandsOn ? '✅ مفعّل' : '❌ متوقف'),
        kv('بعد', applied ? '✅ مفعّل' : '❌ متوقف'),
        DIVIDER,
        'الحالة محفوظة وتطبّق فورًا.'
      ]);
    }

    const next = parseToggle(words[0], ownerOn);
    if (next === null) {
      return ctx.reply(errFrame('اكتب «تشغيل» أو «ايقاف». مثال: .تفاعل تشغيل', 'تفاعل'));
    }
    const applied = setOwnerReactions(next);
    return ctx.panel('💠 تفاعل رسائلك', [
      kv('قبل', ownerOn ? '✅ مفعّل' : '❌ متوقف'),
      kv('بعد', applied ? '✅ مفعّل' : '❌ متوقف'),
      DIVIDER,
      'البوت يتفاعل على كل رسالة ترسلها — نص، صورة، فيديو، ملصق، صوت، ملف — بإيموجي متنوّعة بلا تكرار متتالٍ.'
    ]);
  }
};
