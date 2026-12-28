import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import pino from 'pino';
import NodeCache from '@cacheable/node-cache';
import { reactToOwnerMessages } from './lib/owner-reactions.js';
import qrcode from 'qrcode-terminal';
import {
  makeWASocket,
  useSqliteAuthState,
  useMultiFileAuthState,
  makeCacheableSignalKeyStore,
  fetchLatestBaileysVersion,
  DisconnectReason
} from './lib/baileys.js';
import {
  normalizePhone,
  isValidPhone,
  askForPhone,
  formatPairingInstructions,
  QR_FALLBACK_NOTICE,
  PAIRING_FAILED_NOTICE
} from './lib/pairing.js';
import { Outbound } from './lib/outbound.js';
import { MessageHandler } from './handler.js';
import { ViewOnceVault } from './lib/viewonce-runtime.js';
import { setBotIdentity, protectBotFromGroupUpdates } from './lib/permissions.js';

/** يفتح جلسة واتساب: SQLite هي الافتراضية (ذرّية وآمنة)، وملفات كاحتياط */
export async function openAuth({ cfg, root, logger }) {
  const dbPath = path.resolve(root, cfg.session.dbPath || 'session/baileys.db');
  const dir = path.dirname(dbPath);
  fs.mkdirSync(dir, { recursive: true });
  try {
    fs.chmodSync(dir, 0o700);
  } catch {
    // ويندوز
  }

  if (typeof useSqliteAuthState === 'function') {
    try {
      const res = await useSqliteAuthState({ dbPath });
      try {
        fs.chmodSync(dbPath, 0o600);
      } catch {
        // ويندوز
      }
      return { state: res.state, saveCreds: res.saveCreds, close: res.close || (() => {}), kind: 'sqlite', path: dbPath };
    } catch (err) {
      logger.warn({ err: err?.message }, 'تعذّر فتح جلسة SQLite، نرجع لملفات الجلسة');
    }
  }

  if (typeof useMultiFileAuthState !== 'function') {
    throw new Error('مكتبة baileys لا توفّر مخزن جلسات — تأكد من التثبيت الصحيح');
  }
  const folder = dbPath.replace(/\.db$/i, '');
  fs.mkdirSync(folder, { recursive: true });
  try {
    fs.chmodSync(folder, 0o700);
  } catch {
    // ويندوز
  }
  const { state, saveCreds } = await useMultiFileAuthState(folder);
  return { state, saveCreds, close: async () => {}, kind: 'files', path: folder };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createBot({ cfg, root, logger, services }) {
  let sock = null;
  let auth = null;
  let handler = null;
  let stopped = false;
  let pairRequested = false;
  let reconnectTimer = null;
  let reconnectAttempt = 0;
  // حالة الربط بكود رقم الهاتف (بدل QR)
  let pairingPhone = '';
  let phoneResolved = false;
  let pairAttempts = 0;
  let pairGaveUp = false;
  let qrNoticeShown = false;
  // 1.11.3: مخزن التقاط الوسائط يبقى نفسه عبر إعادة الاتصال
  let viewOnceVault = null;
  const runtime = services.runtime;
  const waLogger = pino({ level: process.env.BAILEYS_LOG_LEVEL || 'warn' });

  function scheduleReconnect(delay) {
    if (stopped) return;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect().catch((err) => {
        logger.error({ err: err?.message }, 'فشل إعادة الاتصال');
        scheduleReconnect(Math.min(30000, delay * 2 || 2000));
      });
    }, delay);
    if (typeof reconnectTimer.unref === 'function') reconnectTimer.unref();
  }

  /**
   * يحدد رقم البوت للربط بكود من 8 أحرف:
   * - أولًا BOT_PHONE (cfg.phone) من .env أو config.json
   * - ثم سؤال في الطرفية بالعربية إن كانت تفاعلية
   * إرجاع نص فارغ يعني الربط برمز QR.
   */
  async function resolvePairingPhone() {
    const raw = String(cfg.phone || '').trim();
    if (raw) {
      const phone = normalizePhone(raw);
      if (isValidPhone(phone)) return phone;
      logger.warn({ phone: raw }, 'رقم BOT_PHONE غير صالح — المطلوب أرقام دولية بلا + أو مسافات');
    }
    // بلا طرفية تفاعلية (pm2 / systemd) لا يمكن سؤال المستخدم عن الرقم
    if (!process.stdin?.isTTY) {
      logger.warn('لا يوجد BOT_PHONE ولا طرفية تفاعلية لإدخال الرقم — سيُستخدم رمز QR');
      return '';
    }
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      return await askForPhone({
        ask: (question) => new Promise((resolve) => rl.question(question, resolve)),
        // eslint-disable-next-line no-console
        log: (line) => console.log(`\n${line}`)
      });
    } finally {
      rl.close();
    }
  }

  async function connect() {
    if (stopped) return;
    if (!auth) auth = await openAuth({ cfg, root, logger });
    const { state, saveCreds, close } = auth;

    // أول تشغيل قبل الربط: نجهّز رقم الربط قبل وصول أول QR
    if (!phoneResolved && !state.creds?.registered) {
      phoneResolved = true;
      pairingPhone = await resolvePairingPhone();
      if (pairingPhone) logger.info({ phone: pairingPhone }, 'الربط بكود رقم الهاتف');
    }

    let version;
    try {
      if (typeof fetchLatestBaileysVersion === 'function') {
        const v = await fetchLatestBaileysVersion();
        if (Array.isArray(v?.version)) version = v.version;
      }
    } catch {
      // نستخدم النسخة الافتراضية للمكتبة
    }

    const groupCache = new NodeCache({ stdTTL: 300, useClones: false });
    runtime.groupCache = groupCache;

    const sockConfig = {
      logger: waLogger,
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, waLogger)
      },
      cachedGroupMetadata: async (jid) => groupCache.get(jid),
      getMessage: async (key) => (handler ? handler.getMessage(key) : undefined),
      markOnlineOnConnect: false,
      syncFullHistory: false
    };
    if (version) sockConfig.version = version;

    sock = makeWASocket(sockConfig);
    runtime.sock = sock;
    // 1.10.23: حماية البوت — لا يمكن طرده أو تنزيله من الإشراف بأي مسار
    protectBotFromGroupUpdates(sock, logger);
    // نسجّل معرّفات البوت (id/lid) لفحص صلاحيته كمشرف مع معرّفات LID في Baileys 7.3
    const registerBotIdentity = () => {
      const u = sock?.user || {};
      setBotIdentity({
        id: u.id || state.creds?.me?.id || '',
        lid: u.lid || state.creds?.me?.lid || state.creds?.account?.lid || '',
        jid: u.jid || state.creds?.me?.jid || '',
        phoneNumber: u.phoneNumber || state.creds?.me?.phoneNumber || ''
      });
    };
    registerBotIdentity();

    // 1.11.3: خدمة التقاط الوسائط تُسجَّل قبل المعالج الرئيسي (تشتغل أولًا لكل رسالة)
    // وتُعاد استخدامها عبر إعادة الاتصال حتى لا تُمحى النسخ الملتقطة.
    if (!viewOnceVault) viewOnceVault = new ViewOnceVault({ sock, cfg, logger });
    else viewOnceVault.attachSock(sock);
    runtime.viewOnceVault = viewOnceVault;
    sock.ev.on('messages.upsert', (u) => {
      runtime.viewOnceVault?.onUpsert(u)?.catch?.((err) =>
        logger.warn({ err: err?.message }, 'فشل التقاط عرض مرة واحدة')
      );
    });
    // 1.11.6: رسائل التاريخ/إعادة الإرسال (on-demand في Baileys 7) — نمرّرها للـvault
    // ليلتقط فقط ما كنا ننتظر استعادته (وسائط fromMe التي وصلت فاضية)
    sock.ev.on('messaging-history.set', (e) => {
      runtime.viewOnceVault?.onHistory?.(e)?.catch?.((err) =>
        logger.warn({ err: err?.message }, 'فشل التقاط وسائط التاريخ')
      );
    });

    const outbound = new Outbound({ sock, logger, limits: cfg.limits });
    services.outbound = outbound;
    handler = new MessageHandler({ sock, cfg, logger, services });
    services.handler = handler;

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update || {};

      if (qr) {
        const registered = Boolean(state.creds?.registered);
        if (!registered && pairingPhone && typeof sock.requestPairingCode === 'function') {
          // الربط بكود رقم البوت: يُطلب بعد أول QR فقط (شرط Baileys)
          if (!pairRequested && !pairGaveUp) {
            pairRequested = true;
            pairAttempts += 1;
            try {
              const code = await sock.requestPairingCode(pairingPhone);
              // eslint-disable-next-line no-console
              console.log(formatPairingInstructions({ phone: pairingPhone, code }));
              logger.info({ phone: pairingPhone, attempt: pairAttempts }, 'طُلب كود الربط برقم الهاتف');
            } catch (err) {
              pairRequested = false;
              logger.warn({ err: err?.message, attempt: pairAttempts }, 'رفض واتساب طلب كود الربط');
              if (pairAttempts >= 3) {
                pairGaveUp = true;
                // eslint-disable-next-line no-console
                console.log(PAIRING_FAILED_NOTICE);
              }
            }
          }
        } else if (!registered) {
          // QR بديل فقط عند غياب رقم البوت
          if (!qrNoticeShown) {
            qrNoticeShown = true;
            // eslint-disable-next-line no-console
            console.log(QR_FALLBACK_NOTICE);
          }
          qrcode.generate(qr, { small: true });
        }
      }

      if (connection === 'open') {
        registerBotIdentity();
        runtime.connected = true;
        runtime.connectedAt = Date.now();
        reconnectAttempt = 0;
        pairRequested = false;
        pairGaveUp = false;
        pairAttempts = 0;
        logger.info('واتساب متصل ✅');
      }

      if (connection === 'close') {
        runtime.connected = false;
        const status = lastDisconnect?.error?.output?.statusCode;
        runtime.lastDisconnect = { status: status ?? null, at: Date.now() };
        logger.warn({ status }, 'انقطع الاتصال بواتساب');

        const loggedOut = status === 401 || status === DisconnectReason?.loggedOut;
        const replaced = status === 440 || status === DisconnectReason?.connectionReplaced;
        const forbidden = status === 403 || status === 411;
        if (loggedOut || replaced || forbidden) {
          stopped = true;
          runtime.fatal = loggedOut ? 'logged_out' : replaced ? 'connection_replaced' : 'forbidden';
          const msg =
            loggedOut
              ? 'تم تسجيل خروج جهاز البوت. احذف ملف الجلسة (session/) وأعد التشغيل للربط من جديد (برقم الهاتف أو QR).'
              : replaced
                ? 'جلسة البوت مفتوحة في نسخة ثانية. أوقف النسخة الأخرى ثم أعد التشغيل.'
                : 'واتساب رفض الاتصال (403/411). لا فائدة من إعادة المحاولة.';
          logger.error(msg);
          try {
            await close?.();
          } catch {
            // تجاهل
          }
          return;
        }

        const restartRequired = status === 515;
        const delay = restartRequired ? 1000 : Math.min(30000, 1500 * 2 ** reconnectAttempt);
        reconnectAttempt = Math.min(reconnectAttempt + 1, 6);
        runtime.reconnectCount += 1;
        scheduleReconnect(delay);
      }
    });

    sock.ev.on('messages.upsert', (u) => handler.onUpsert(u));
    // 1.10.26 (محدَّث 1.11.1): تفاعل البوت على كل رسالة يرسلها المالك — نص/صورة/فيديو/ملصق/صوت/ملف —
    // بإيموجي متنوّعة بلا تكرار متتالٍ (يُشغّل/يُوقف بأمر «.تفاعل»)
    sock.ev.on('messages.upsert', (u) => {
      reactToOwnerMessages(sock, u, {
        owners: cfg.owners || [],
        prefixes: cfg.prefixes || [],
        isOwn: (id) => Boolean(services?.outbound?.isOwnMessage?.(id)),
        logger
      }).catch((err) => logger?.debug?.({ err: err?.message }, 'فشل تفاعل رسائل المالك'));
    });
    sock.ev.on('messages.update', (u) => handler.onUpdate(u));
    sock.ev.on('messages.delete', (e) => handler.onDelete(e));
    sock.ev.on('group-participants.update', (e) => {
      groupCache.del(e.id);
      handler.onParticipants(e).catch((err) => logger.warn({ err: err?.message }, 'فشل حدث المشاركين'));
    });
    sock.ev.on('groups.update', (list) => {
      for (const g of list || []) if (g?.id) groupCache.del(g.id);
    });
  }

  async function stop() {
    stopped = true;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    runtime.connected = false;
    if (sock) {
      try {
        if (typeof sock.end === 'function') await sock.end();
        else if (typeof sock.destroy === 'function') await sock.destroy();
      } catch {
        // تجاهل
      }
    }
    if (auth?.close) {
      try {
        await auth.close();
      } catch {
        // تجاهل
      }
    }
  }

  return { connect, stop, getSock: () => sock };
}

export { sleep };
