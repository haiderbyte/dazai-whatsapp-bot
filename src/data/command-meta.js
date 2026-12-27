/**
 * ملف: src/data/command-meta.js
 * الوظيفة: إيموجي كل أمر، وترتيب الأقسام وأسماؤها ورموزها، لبناء قائمة
 *         الأوامر الكاملة (.الأوامر / .قائمة) وملف COMMANDS.ar.md.
 */

/** إيموجي مميّز لكل أمر حسب معرّفه */
export const COMMAND_EMOJIS = {
  // عام
  menu: '🗂️',
  help: '📖',
  ping: '⚡',
  connected: '📡',
  mynumber: '📱',
  quote: '💬',
  whatsnew: '🆕',
  again: '🔁',
  // ألعاب
  rps: '✊',
  quiz: '🧠',
  riddle: '🧩',
  math: '🧮',
  guess: '🔢',
  answer: '✍️',
  truth: '🎭',
  dare: '🔥',
  joke: '😄',
  fortune: '🍀',
  dice: '🎲',
  coin: '🪙',
  choose: '🎯',
  randomName: '🪪',
  slot: '🎰',
  ttt: '⭕',
  // اقتصاد
  profile: '👤',
  work: '💼',
  crime: '🚓',
  steal: '🕵️',
  gift: '🎁',
  shield: '🛡️',
  gold: '💰',
  xp: '⭐',
  transfer: '💸',
  top: '🏆',
  // متجر
  daily: '📅',
  mine: '⛏️',
  gems: '💎',
  shop: '🛒',
  buy: '🛍️',
  sell: '🏷️',
  useItem: '☕',
  inventory: '🎒',
  // ذكاء
  ask: '🤖',
  dazari: '🕶️',
  summarize: '📝',
  translate: '🌐',
  wiki: '🔎',
  transcribe: '🎙️',
  edit: '🎨',
  draw: '🖍️',
  tts: '🔊',
  // أدوات
  time: '⏰',
  calc: '🧮',
  morse: '📡',
  reverse: '🔁',
  stats: '📊',
  info: 'ℹ️',
  waLink: '🔗',
  download: '📥',
  messages: '📨',
  server: '🖥️',
  statuses: '👁️',
  remind: '⏰',
  encode: '🔐',
  password: '🔑',
  tiktok: '🎵',
  instagram: '📸',
  pinterest: '📌',
  // إدارة مجموعة
  welcome: '👋',
  antilink: '🚫',
  revealDeleted: '🗑️',
  lock: '🔒',
  unlock: '🔓',
  kick: '👟',
  promote: '⭐',
  demote: '⬇️',
  addMember: '➕',
  groupLink: '🔗',
  groupInfo: '📊',
  tagAll: '📣',
  hideTag: '🤫',
  warn: '⚠️',
  warns: '📋',
  resetwarns: '🧹',
  groupName: '🏷️',
  groupDesc: '📝',
  resetLink: '🔄',
  staff: '👥',
  // ملصقات وصورة
  saveSticker: '💾',
  sticker: '🖼️',
  stickers: '📚',
  deleteSticker: '🗑️',
  // صور و«عرض مرة واحدة» (1.9.0)
  see: '👁️',
  saveImage: '💾',
  image: '🖼️',
  images: '📚',
  deleteImage: '🗑️',
  // إضافات 1.9.0
  prayer: '🕌',
  weather: '🌤️',
  worldTime: '🌍',
  pic: '🖼️',
  binary: '🧮',
  githubSearch: '🐙',
  // إضافات 1.10.0
  goodbye: '👋',
  broadcast: '📣',
  // 1.10.10
  imageSearch: '🔍',
  // 1.10.23: أوامر الأعضاء الجديدة
  love: '💘',
  compat: '🤝',
  percent: '🧮',
  randnum: '🔢',
  letters: '🔤',
  zodiac: '♈',
  times: '✖️',
  countdown: '⏳',
  adhkar: '📿',
  advice: '💡',
  wyr: '🤔',
  lie: '😏',
  truefalse: '✅',
  repeat: '🔁',
  proverb: '📜',
  fact: '📚',
  memberpick: '🎯',
  mypoints: '📊',
  pointstop: '🏆',
  streak: '🔥',
  badges: '🎖️',
  dua: '🤲',
  decide: '🎯',
  // 1.10.25: أوامر جديدة
  speed: '⚡',
  hat: '💬',
  // أدوات ومساعدات Dazai API
  dict: '📖',
  shorten: '🔗',
  currency: '💱',
  goldPrice: '🥇',
  news: '📰',
  // تحميل
  youtube: '▶️',
  facebook: '📘',
  // مالك
  developer: '👑',
  devCommands: '👑',
  personality: '🎭',
  update: '🔄',
  restart: '♻️',
  settings: '⚙️',
  prefix: '⚙️',
  muteGroups: '🔇',
  muteNum: '🔇',
  unmute: '🔊',
  statusReact: '👁️',
  readMode: '📖',
  allow: '✅',
  block: '⛔',
  unblock: '🔓',
  unallow: '❌',
  blacklist: '🚫',
  whitelist: '📋'
};

/** إيموجي افتراضي لكل قسم (يُستخدم إن غاب إيموجي الأمر) */
export const CATEGORY_EMOJIS = {
  general: '🏠',
  economy: '💰',
  shop: '🛒',
  fun: '🎮',
  ai: '🤖',
  tools: '🧰',
  stickers: '🖼️',
  admin: '🛡️',
  member: '👥',
  owner: '👑'
};

/** ترتيب عرض الأقسام في قائمة الأوامر الكاملة */
export const CATEGORY_ORDER = ['general', 'economy', 'shop', 'fun', 'member', 'ai', 'tools', 'stickers', 'admin', 'owner'];

/** إيموجي أمر معيّن أو إيموجي قسمه */
export function emojiForCommand(cmd) {
  return COMMAND_EMOJIS[cmd.id] || CATEGORY_EMOJIS[cmd.category] || '✨';
}
