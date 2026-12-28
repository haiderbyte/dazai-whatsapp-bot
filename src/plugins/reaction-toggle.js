/**
 * ملف: src/plugins/reaction-toggle.js
 * الوظيفة (1.10.26): أمر المالك «.تفاعل» — يشغّل/يطفّي تفاعل البوت بالإيموجي على رسائل الأوامر،
 * ويحفظ الحالة في data/reactions.json.
 *   .تفاعل تشغيل | .تفاعل ايقاف | .تفاعل (يعرض الحالة)
 */
import { frame, errFrame, kv, DIVIDER } from '../lib/frames.js';
import { normalizeArabic, normalizeDigits } from '../lib/text.js';
import { reactionsEnabled, setReactionsEnabled } from '../data/reactions.js';

const ON_WORDS = ['تشغيل', 'شغل', 'فعل', 'تفعيل', 'on', '1', 'true'];
const OFF_WORDS = ['ايقاف', 'إيقاف', 'وقف', 'اطفي', 'إطفي', 'طفئ', 'اطفاء', 'off', '0', 'false'];
const TOGGLE_WORDS = ['بدل', 'تبديل', 'عكس', 'toggle'];

export const reactionToggleCommand = {
  id: 'reactionToggle',
  name: 'تفاعل',
  aliases: ['تفاعل_الاوامر', 'تفاعل_الأوامر', 'رياكشن', 'التفاعل', 'reactions'],
  category: 'owner',
  description: 'تشغيل/إيقاف تفاعل البوت بإيموجي على رسائل الأوامر (للمالك)',
  usage: '.تفاعل تشغيل | .تفاعل ايقاف',
  ownerOnly: true,
  // أمر المالك لا يحتاج تفاعلًا على رسالته
  reactions: false,
  async run(ctx) {
    const arg = normalizeArabic(normalizeDigits(String(ctx.args?.[0] ?? '')).trim());
    const current = reactionsEnabled();
    if (!arg) {
      return ctx.panel('💠 تفاعل الأوامر', [
        kv('الحالة', current ? '✅ مفعّل' : '❌ متوقف'),
        DIVIDER,
        'التشغيل: .تفاعل تشغيل',
        'الإيقاف: .تفاعل ايقاف',
        'ملاحظة: التفاعل يظهر على رسائل الأعضاء فقط، وإيموجي النجاح يختلف حسب الأمر.'
      ]);
    }
    let next;
    if (ON_WORDS.includes(arg)) next = true;
    else if (OFF_WORDS.includes(arg)) next = false;
    else if (TOGGLE_WORDS.includes(arg)) next = !current;
    else {
      return ctx.reply(errFrame('اكتب «تشغيل» أو «ايقاف». مثال: .تفاعل تشغيل', 'تفاعل'));
    }
    const applied = setReactionsEnabled(next);
    return ctx.panel('💠 تفاعل الأوامر', [
      kv('قبل', current ? '✅ مفعّل' : '❌ متوقف'),
      kv('بعد', applied ? '✅ مفعّل' : '❌ متوقف'),
      DIVIDER,
      'الحالة محفوظة وتطبّق فورًا على الأوامر الجديدة.'
    ]);
  }
};
