/**
 * ملف: src/commands/index.js
 * الوظيفة: سجل الأوامر المركزي — يجمع كل ملفات الإضافات (plugins) ويبني
 *         فهرسين: بالاسم العربي المُطبَّع وبالمعرّف الإنجليزي.
 * إضافة أمر جديد = إضافته في ملف plugin وتسجيله هنا.
 *
 * ملاحظة 1.10.26: أوامر YukiBot-MD في src/plugins/yuki-11026.js، وتفاعل تلقائي
 *               على رسالة كل أمر (⏳ ثم إيموجي الأمر) لكل الناس، وأمر مالك
 *               «.تفاعل» للتحكم بتفاعل رسائل المالك و«.تفاعل الاوامر» للعام،
 *               و«.جديد» في src/plugins/whatsnew.js لسهولة تحديثه.
 * ملاحظة 1.13.2: yt-dlp صار أمرًا واحدًا فقط «.تحميل» (يعرض جودات yt-dlp كأزرار
 *               لأي موقع ثم ينزّل الاختيار، ويرجع للمصادر القديمة عند الفشل).
 */

import { normalizeArabic } from '../lib/text.js';
import { generalCommands } from '../plugins/general.js';
import { funCommands } from '../plugins/fun.js';
import { economyCommands } from '../plugins/economy.js';
import { shopCommands } from '../plugins/shop.js';
import { aiCommands } from '../plugins/ai.js';
import { toolsCommands } from '../plugins/tools.js';
import { downloadCommands } from '../plugins/downloads.js';
import { adminCommands } from '../plugins/admin.js';
import { stickerCommands } from '../plugins/stickers.js';
import { ownerCommands } from '../plugins/owner.js';
import { aboutCommands } from '../plugins/about.js';
import { quoteCommands } from '../plugins/quotes.js';
import { extrasCommands } from '../plugins/extras.js';
import { imageCommands } from '../plugins/images.js';
import { plusCommands } from '../plugins/plus.js';
import { devCommands } from '../plugins/dev-commands.js';
import { worldCommands } from '../plugins/world.js';
import { dazaiApiCommands } from '../plugins/dazai-api.js';
import { imageSearchCommands } from '../plugins/image-search.js';
import { stellarMediaCommands } from '../plugins/stellar-media.js';
import { spamCommands } from '../plugins/spam.js';
import { profileCommands } from '../plugins/profile.js';
import { uploadCommands } from '../plugins/upload.js';
import { muteCommands } from '../plugins/mute.js';
import { broadcastCommands } from '../plugins/broadcast.js';
import { seeCommand } from '../plugins/see.js';
import { infoCommand } from '../plugins/info.js';
import { hideTagCommand } from '../plugins/hidetag.js';
import { tagAllCommand } from '../plugins/tagall.js';
import { groupInfoCommand } from '../plugins/groupinfo.js';
import { updateCommand } from '../plugins/update.js';
import { memberCommands } from '../plugins/member.js';
import { memberPlusCommands } from '../plugins/member-plus.js';
import { cleanupCommand } from '../plugins/cleanup.js';
import { yuki11026Commands } from '../plugins/yuki-11026.js';
import { reactionToggleCommand } from '../plugins/reaction-toggle.js';
import { whatsnewCommand } from '../plugins/whatsnew.js';
import { levelupCommands } from '../plugins/levelup.js';
// 1.11.0: نظام المهام ومتجر النقاط (.مهام .متجر .مقتنياتي .لقب)
import { missionCommands } from '../plugins/missions.js';
// 1.12.0: أوامر المزايا الجديدة (ألعاب، أدوات، إدارة مجموعات، ذكاء)
import { extraGameCommands } from '../plugins/extra-games.js';
import { extraToolCommands } from '../plugins/extra-tools.js';
import { extraAdminCommands } from '../plugins/extra-admin.js';
import { extraAiCommands } from '../plugins/extra-ai.js';
// 1.13.2: yt-dlp صار أمرًا واحدًا (.تحميل) — يبني على أمر Yuki القديم كاحتياط
import { buildYtdlpCommands } from '../plugins/ytdlp.js';
import { emojiForCommand } from '../data/command-meta.js';
import { reactionsEnabled } from '../data/reactions.js';

/** إيموجيات التفاعل الافتراضية (1.10.26) */
export const DEFAULT_REACTIONS = Object.freeze({ running: '⏳', success: null, error: '❌' });

/** علامة داخلية تمنع تكرار التغليف عند بناء السجل أكثر من مرة */
const REACTION_WRAPPED = Symbol.for('dazai.commandReactions');

/**
 * هل يمكن التفاعل الآن؟ يحتاج جلسة واتساب حقيقية (سوكت فيه مستخدم) ورسالة لها مفتاح،
 * حتى لا يُرسل تفاعل في اختبارات أو في سياقات بلا اتصال.
 */
function canReact(ctx) {
  const sock = ctx?.sock;
  const key = ctx?.key || ctx?.msg?.key;
  if (!key?.id || !sock || typeof sock.sendMessage !== 'function') return false;
  return Boolean(sock.user?.id) && typeof sock.sendPresenceUpdate === 'function';
}

/**
 * 1.10.26: تفاعل تلقائي على رسالة كل أمر — للقوائم والأوامر كلها بلا استثناء ولكل الناس:
 *   ⏳ أثناء التنفيذ، ثم إيموجي الأمر من command-meta عند النجاح (📥 لتحميل، 🔍 للبحث...) و❌ عند الخطأ.
 * - التخصيص: reactions: { running, success, error } أو reactions: false لإيقافه لأمر واحد.
 * - يتوقف كليًا عند إيقافه بأمر المالك «.تفاعل الاوامر ايقاف».
 * - يعدّل الأمر في مكانه (بلا نسخة جديدة) حتى لا تتأثر مقارنات الهوية بالسجل.
 */
export function withCommandReactions(cmd) {
  if (!cmd || typeof cmd.run !== 'function' || cmd.reactions === false) return cmd;
  if (cmd[REACTION_WRAPPED]) return cmd;
  const custom = cmd.reactions && typeof cmd.reactions === 'object' ? cmd.reactions : {};
  const running = custom.running ?? DEFAULT_REACTIONS.running;
  const success = custom.success ?? emojiForCommand(cmd) ?? '✅';
  const error = custom.error ?? DEFAULT_REACTIONS.error;
  const original = cmd.run.bind(cmd);
  cmd.run = async (ctx) => {
    if (!canReact(ctx) || !reactionsEnabled()) return original(ctx);
    const react = async (emoji) => {
      if (!emoji) return;
      try {
        const key = ctx.key || ctx.msg?.key;
        await ctx.sock.sendMessage(ctx.jid, { react: { text: emoji, key } });
      } catch {
        // التفاعل تجميلي — أي فشل يُتجاهل ولا يوقف الأمر
      }
    };
    // 1.12.2: التفاعل بلا انتظار — لا نضيف رحلة شبكة قبل تنفيذ كل أمر
    react(running);
    try {
      const out = await original(ctx);
      react(success);
      return out;
    } catch (err) {
      await react(error);
      throw err;
    }
  };
  Object.defineProperty(cmd, REACTION_WRAPPED, { value: true, enumerable: false });
  return cmd;
}

/**
 * يبني السجل من كل الأوامر (مع إمكانية تمرير أوامر إضافية للاختبارات).
 * يرمي خطأ عند تكرار معرّف أو اسم أمر.
 */
export function buildRegistry(extraCommands = []) {
  // 1.10.10: «.صور» صار أمر بحث الصور (image-search.js)، و«صوري/الصور» تبقى
  // لقائمة الصور المحفوظة، فنستثني مرادف «صور» من أمر images هنا بلا تعديل ملفه.
  const imageListCommands = imageCommands
    .filter((c) => c.id !== 'see')
    .map((c) =>
      c.id === 'images' ? { ...c, aliases: (c.aliases || []).filter((a) => a !== 'صور') } : c
    );
  // 1.10.15: تجاوزات في السجل بلا تعديل الملفات القديمة:
  // - «.بروفايل» من profile.js بدل نسخة economy.js القديمة
  // - «.معلومات» من info.js، «.شوف» من see.js، «.مخفي» من hidetag.js
  // - «.كود/.باركود» اسم أمر الـQR، واسم أمر رابط المجموعة «.الرابط»
  // 1.10.16: «.منشن» من tagall.js، «.معلومات_المجموعه» من groupinfo.js،
  // و«.تحديث» من update.js (يشغّل npm install قبل إعادة التشغيل)
  // 1.10.25: مرادفات وتجاوزات للأوامر المقترحة بلا تعديل ملفاتها القديمة:
  // - «لوحه» تنتقل من ترتيب الجولد (top) إلى لوحة نقاط التفاعل (pointstop)
  // - معجم→معنى، مختصر→قصير، سعر→عملات، حذف_تحذير→صفر
  const withAliases = (cmd, extra) => ({
    ...cmd,
    aliases: [...new Set([...(cmd.aliases || []), ...extra])]
  });
  const economyListCommands = economyCommands
    .filter((c) => c.id !== 'profile')
    .map((c) =>
      c.id === 'top'
        ? { ...c, aliases: (c.aliases || []).filter((a) => normalizeArabic(a) !== 'لوحه') }
        : c
    );
  // 1.11.0: «.متجر» و«.شراء» صارا متجر النقاط (missions.js)؛
  // متجر الجولد القديم يبقى باسم «.متجر_الجولد» وأمر شراءه يُستدعى داخليًا من missions.js
  const legacyShopCommands = shopCommands
    .filter((c) => c.id !== 'buy')
    .map((c) =>
      c.id === 'shop'
        ? { ...c, id: 'goldshop', name: 'متجر_الجولد', aliases: ['المتجر_الذهبي', 'سوق_الجولد', 'goldshop'] }
        : c
    );
  // 1.10.26: .تحميل صار من YukiBot-MD (yuki-11026.js)، و«.جديد» في whatsnew.js
  const toolsListCommands = toolsCommands.filter((c) => c.id !== 'info' && c.id !== 'download');
  const generalListCommands = generalCommands.filter((c) => c.id !== 'whatsnew');
  const adminListCommands = adminCommands.map((c) => {
    if (c.id === 'hideTag') return hideTagCommand;
    if (c.id === 'tagAll') return tagAllCommand;
    if (c.id === 'groupInfo') return groupInfoCommand;
    if (c.id === 'groupLink') return { ...c, name: 'الرابط' };
    if (c.id === 'resetwarns') {
      return withAliases(c, ['حذف_تحذير', 'حذف تحذير', 'احذف_تحذير', 'الغاء_تحذير', 'إلغاء_تحذير', 'ازاله_تحذير', 'إزالة_تحذير']);
    }
    return c;
  });
  // 1.12.1: «.كتاب» انتقل إلى yuki-11026.js (nezuko book-search + book-download) فنستثني نسخة dazai-api
  const dazaiAliasCommands = dazaiApiCommands.filter((c) => c.id !== 'books').map((c) => {
    if (c.id === 'currency') return withAliases(c, ['سعر', 'سعر_العملة', 'سعر_العملات']);
    if (c.id === 'dict') return withAliases(c, ['معجم', 'معجم_عربي', 'المعجم']);
    if (c.id === 'shorten') return withAliases(c, ['مختصر', 'مختصر_رابط', 'اختصار_رابط']);
    return c;
  });
  const memberListCommands = memberCommands.map((c) =>
    c.id === 'pointstop' ? withAliases(c, ['لوحه', 'اللوحه', 'لوحة', 'اللوحة', 'leaderboard']) : c
  );
  const ownerListCommands = ownerCommands.map((c) => (c.id === 'update' ? updateCommand : c));
  const stellarListCommands = stellarMediaCommands.map((c) =>
    c.id === 'stellarQr' ? { ...c, name: 'كود', aliases: ['باركود', 'كيو'] } : c
  );
  // 1.13.2: yt-dlp صار أمرًا واحدًا «.تحميل»: نستثني نسخة .تحميل من Yuki ونمرّرها
  // احتياطًا لأمر .تحميل الجديد، ويبقى «.يوتيوب» القديم من Yuki كما كان قبل 1.13
  const yukiDownloadCommand = yuki11026Commands.find((c) => c.id === 'download') || null;
  const yukiListCommands = yuki11026Commands.filter((c) => c.id !== 'download');
  const registeredCommands = [
    ...generalListCommands,
    ...funCommands,
    ...economyListCommands,
    ...legacyShopCommands,
    ...missionCommands,
    ...aiCommands,
    ...toolsListCommands,
    // 1.10.26: .فيس/.بينترست/.يوتيوب صارت من YukiBot-MD (yuki-11026.js)
    ...downloadCommands.filter((c) => !['facebook', 'pinterest', 'youtube'].includes(c.id)),
    ...adminListCommands,
    ...stickerCommands,
    // «المطور» في about.js وحده (متاح للجميع) — لا نسخة محمية له في owner.js
    ...ownerListCommands,
    ...aboutCommands,
    ...quoteCommands,
    ...extrasCommands,
    ...imageListCommands,
    seeCommand,
    infoCommand,
    ...plusCommands,
    ...devCommands,
    ...worldCommands,
    ...dazaiAliasCommands,
    ...imageSearchCommands,
    ...stellarListCommands,
    ...spamCommands,
    ...profileCommands,
    ...uploadCommands,
    ...muteCommands,
    ...broadcastCommands,
    ...memberListCommands,
    ...memberPlusCommands,
    cleanupCommand,
    ...yukiListCommands,
    ...buildYtdlpCommands(yukiDownloadCommand),
    reactionToggleCommand,
    whatsnewCommand,
    ...levelupCommands,
    // 1.12.0: المزايا الجديدة (كره_الحظ/مناجم/تاروت، غائب/بومودورو/وحدات/مرادف/كلمات،
    // قواعد/تحقق/مضاد/بطيء/امسح/كبير/توجيه/رد/ملاحظه/بلاغ/ملخص_يومي/تصويت/تابع_قناه،
    // لخص_رابط/اقرا_صوره/لخص_ملف/برومبت/هاشتاق/صياغه/تصحيح)
    ...extraGameCommands,
    ...extraToolCommands,
    ...extraAdminCommands,
    ...extraAiCommands,
    ...extraCommands
  ];
  // 1.10.26: تفاعل تلقائي على كل أمر (⏳ ثم إيموجي الأمر) — إيقافه بـ reactions: false أو بأمر «.تفاعل الاوامر»
  const list = registeredCommands.map(withCommandReactions);
  const byName = new Map();
  const byId = new Map();
  const entries = [];
  for (const cmd of list) {
    if (!cmd?.id || !cmd?.name || typeof cmd.run !== 'function') {
      throw new Error('أمر غير صالح في السجل');
    }
    if (byId.has(cmd.id)) throw new Error(`معرّف أمر مكرر: ${cmd.id}`);
    byId.set(cmd.id, cmd);
    const names = [cmd.name, ...(cmd.aliases || [])];
    for (const n of names) {
      const key = normalizeArabic(n);
      if (!key) continue;
      if (byName.has(key) && byName.get(key).id !== cmd.id) {
        throw new Error(`اسم أمر مكرر: ${n}`);
      }
      byName.set(key, cmd);
      entries.push({ key, cmd });
    }
  }
  entries.sort((a, b) => b.key.length - a.key.length);
  return {
    list,
    findByName(name) {
      return byName.get(normalizeArabic(name)) || null;
    },
    findById(id) {
      return byId.get(id) || null;
    },
    /**
     * يطابق بداية نص (بعد البادئة) مع أطول اسم/مرادف أمر، ويرجع الأمر
     * والوسائط الباقية. يدعم الأسماء المؤلفة من كلمتين مثل «منع الروابط»
     * و«اعاده تشغيل» و«اسم عشوائي» والتطبيع الكامل للهمزات والمسافات.
     */
    resolveCommandText(raw) {
      const text = String(raw ?? '').trim();
      if (!text) return null;
      const tokens = text.split(/\s+/).filter(Boolean);
      if (!tokens.length) return null;
      let best = null;
      const maxWords = Math.min(tokens.length, 6);
      for (let i = 1; i <= maxWords; i += 1) {
        const key = normalizeArabic(tokens.slice(0, i).join(' '));
        const hit = entries.find((e) => e.key === key);
        if (hit && (!best || hit.key.length > best.key.length)) {
          best = { key: hit.key, cmd: hit.cmd, consumed: i };
        }
      }
      if (!best) return null;
      const rest = tokens.slice(best.consumed).join(' ');
      return {
        command: best.cmd,
        name: best.key,
        rest,
        args: rest ? rest.split(/\s+/).filter(Boolean).slice(0, 20) : []
      };
    }
  };
}
