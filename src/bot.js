import fs from 'node:fs';
import path from 'node:path';
import pino from 'pino';
import NodeCache from '@cacheable/node-cache';
import qrcode from 'qrcode-terminal';
import {
  makeWASocket,
  useSqliteAuthState,
  useMultiFileAuthState,
  makeCacheableSignalKeyStore,
  fetchLatestBaileysVersion,
  DisconnectReason
} from './lib/baileys.js';
import { Outbound } from './lib/outbound.js';
import { MessageHandler } from './handler.js';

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
    throw new Error('مكتبة baileys لا توفر مخزن جلسات — تأكد من التثبيت الصحيح');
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

  async function connect() {
    if (stopped) return;
    if (!auth) auth = await openAuth({ cfg, root, logger });
    const { state, saveCreds, close } = auth;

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

    const outbound = new Outbound({ sock, logger, limits: cfg.limits });
    services.outbound = outbound;
    handler = new MessageHandler({ sock, cfg, logger, services });
    services.handler = handler;

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update || {};

      if (qr) {
        const phone = String(cfg.phone || '').replace(/\D/g, '');
        if (phone && !state.creds?.registered && !pairRequested && typeof sock.requestPairingCode === 'function') {
          pairRequested = true;
          try {
            const code = await sock.requestPairingCode(phone);
            logger.info(`كود الربط لرقم ${phone}: ${code}`);
            // eslint-disable-next-line no-console
            console.log(`\n=== كود الربط (WhatsApp > الأجهزة المرتبطة > ربط جهاز برقم الهاتف) ===\n${code}\n`);
          } catch (err) {
            logger.warn({ err: err?.message }, 'فشل طلب كود الربط، جرّب QR');
            qrcode.generate(qr, { small: true });
          }
        } else {
          qrcode.generate(qr, { small: true });
        }
      }

      if (connection === 'open') {
        runtime.connected = true;
        runtime.connectedAt = Date.now();
        reconnectAttempt = 0;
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
              ? 'تم تسجيل خروج جهاز البوت. احذف ملف الجلسة (session/) وأعد التشغيل للربط من جديد.'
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
