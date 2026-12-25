import http from 'node:http';
import crypto from 'node:crypto';
import { redactConfig, validateConfig, saveConfig, configForDisk } from './config.js';

function timingSafeEqualStr(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function applyPatch(cfg, patch) {
  if (!patch || typeof patch !== 'object') return;
  const bool = (v) => (typeof v === 'boolean' ? v : undefined);
  const num = (v, min, max) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.trunc(n))) : undefined;
  };
  if (patch.ai) {
    if (bool(patch.ai.enabled) !== undefined) cfg.ai.enabled = patch.ai.enabled;
    if (Number.isFinite(Number(patch.ai.temperature))) cfg.ai.temperature = Math.min(1.5, Math.max(0, Number(patch.ai.temperature)));
    if (num(patch.ai.maxTokens, 60, 4000) !== undefined) cfg.ai.maxTokens = num(patch.ai.maxTokens, 60, 4000);
  }
  if (patch.economy) {
    if (num(patch.economy.shieldCost, 0, 1000000) !== undefined) cfg.economy.shieldCost = num(patch.economy.shieldCost, 0, 1000000);
    if (num(patch.economy.minTransfer, 1, 100000) !== undefined) cfg.economy.minTransfer = num(patch.economy.minTransfer, 1, 100000);
  }
  if (patch.groups?.defaults) {
    const p = patch.groups.defaults;
    const d = cfg.groups.defaults;
    if (bool(p.welcome) !== undefined) d.welcome = p.welcome;
    if (bool(p.antilink) !== undefined) d.antilink = p.antilink;
    if (bool(p.revealDeleted) !== undefined) d.revealDeleted = p.revealDeleted;
    if (['delete', 'warn', 'kick'].includes(p.antilinkAction)) d.antilinkAction = p.antilinkAction;
    if (num(p.warnsToKick, 1, 10) !== undefined) d.warnsToKick = num(p.warnsToKick, 1, 10);
    if (typeof p.welcomeText === 'string' && p.welcomeText.trim()) d.welcomeText = p.welcomeText.trim().slice(0, 300);
  }
  if (patch.limits) {
    const p = patch.limits;
    if (num(p.commandPerMinute, 1, 120) !== undefined) cfg.limits.commandPerMinute = num(p.commandPerMinute, 1, 120);
    if (num(p.aiPerFiveMinutes, 1, 60) !== undefined) cfg.limits.aiPerFiveMinutes = num(p.aiPerFiveMinutes, 1, 60);
    if (num(p.minSendIntervalMs, 0, 5000) !== undefined) cfg.limits.minSendIntervalMs = num(p.minSendIntervalMs, 0, 5000);
  }
}

const PAGE = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Dazai Bot — لوحة التحكم</title>
<style>
:root{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;background:#0d1117;color:#e6edf3}
.wrap{max-width:820px;margin:0 auto;padding:24px 16px 64px}
h1{font-size:20px;margin:0 0 4px}
.sub{color:#8b949e;font-size:13px;margin-bottom:20px}
.card{background:#161b22;border:1px solid #30363d;border-radius:12px;padding:16px;margin-bottom:14px}
.card h2{font-size:15px;margin:0 0 12px;color:#c9d1d9}
.row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px dashed #30363d}
.row:last-child{border-bottom:0}
label{font-size:14px}
input[type=text],input[type=password],input[type=number],textarea,select{background:#0d1117;color:#e6edf3;border:1px solid #30363d;border-radius:8px;padding:8px 10px;font-size:14px;min-width:180px}
textarea{width:100%;min-height:64px;margin-top:6px}
button{background:#238636;border:0;color:#fff;border-radius:8px;padding:9px 16px;font-size:14px;cursor:pointer}
button.ghost{background:#21262d;border:1px solid #30363d}
button:disabled{opacity:.5;cursor:default}
.status{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.stat{background:#0d1117;border:1px solid #30363d;border-radius:10px;padding:10px 12px}
.stat b{display:block;font-size:16px;margin-top:4px}
.ok{color:#3fb950}.bad{color:#f85149}
.toast{position:fixed;bottom:18px;right:50%;transform:translateX(50%);background:#238636;color:#fff;padding:8px 16px;border-radius:8px;font-size:14px;display:none}
.toast.err{background:#da3633}
.hidden{display:none}
#login{max-width:420px;margin:60px auto;text-align:center}
</style>
</head>
<body>
<div class="wrap">
  <div id="login" class="card hidden">
    <h2>لوحة تحكم دزاري</h2>
    <p class="sub">أدخل رمز الحماية الذي ظهر في الطرفية</p>
    <input id="tokenInput" type="password" placeholder="الرمز">
    <button onclick="login()">دخول</button>
  </div>
  <div id="app" class="hidden">
    <h1>لوحة تحكم دزاري</h1>
    <div class="sub">تتحكم في إعدادات البوت وهو شغّال</div>

    <div class="card">
      <h2>الحالة</h2>
      <div class="status">
        <div class="stat">الاتصال <b id="stConn">…</b></div>
        <div class="stat">رسائل معالجة <b id="stMsgs">…</b></div>
        <div class="stat">اسم البوت <b id="stName">…</b></div>
        <div class="stat">الذكاء الاصطناعي <b id="stAi">…</b></div>
      </div>
    </div>

    <div class="card">
      <h2>الذكاء الاصطناعي</h2>
      <div class="row"><label>تشغيل أدوات الذكاء</label><input id="aiEnabled" type="checkbox"></div>
      <div class="row"><label>درجة الإبداع (temperature)</label><input id="aiTemp" type="number" step="0.1" min="0" max="1.5"></div>
      <div class="row"><label>أقصى طول للرد (tokens)</label><input id="aiTokens" type="number" min="60" max="4000"></div>
    </div>

    <div class="card">
      <h2>افتراضيات المجموعات</h2>
      <div class="row"><label>الترحيب</label><input id="gWelcome" type="checkbox"></div>
      <div class="row"><label>نص الترحيب</label><textarea id="gWelcomeText"></textarea></div>
      <div class="row"><label>مكافحة الروابط</label><input id="gAntilink" type="checkbox"></div>
      <div class="row"><label>إجراء الروابط</label>
        <select id="gAction"><option value="delete">حذف فقط</option><option value="warn">حذف + تحذير</option><option value="kick">حذف + تحذير ثم طرد</option></select>
      </div>
      <div class="row"><label>عدد التحذيرات قبل الطرد</label><input id="gWarns" type="number" min="1" max="10"></div>
      <div class="row"><label>كشف الرسائل المحذوفة</label><input id="gReveal" type="checkbox"></div>
    </div>

    <div class="card">
      <h2>الحدود</h2>
      <div class="row"><label>أوامر في الدقيقة لكل عضو</label><input id="lCmd" type="number" min="1" max="120"></div>
      <div class="row"><label>طلبات ذكاء كل 5 دقائق</label><input id="lAi" type="number" min="1" max="60"></div>
      <div class="row"><label>أقل فاصل بين الرسائل (مللي ثانية)</label><input id="lGap" type="number" min="0" max="5000"></div>
    </div>

    <button id="saveBtn" onclick="save()">حفظ التغييرات</button>
    <button class="ghost" onclick="logout()">خروج</button>
  </div>
</div>
<div id="toast" class="toast"></div>
<script>
const T = {
  get token(){ return sessionStorage.getItem('dz_token') || ''; },
  set token(v){ sessionStorage.setItem('dz_token', v); },
  clear(){ sessionStorage.removeItem('dz_token'); }
};
const $ = (id) => document.getElementById(id);
function toast(msg, err){
  const t = $('toast'); t.textContent = msg; t.className = 'toast' + (err ? ' err' : '');
  t.style.display = 'block'; setTimeout(() => t.style.display = 'none', 2600);
}
async function api(path, opts){
  const res = await fetch(path, {
    ...opts,
    headers: { 'content-type':'application/json', 'authorization': 'Bearer ' + T.token, ...(opts && opts.headers) }
  });
  if (res.status === 401) { T.clear(); showLogin(); throw new Error('unauthorized'); }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || ('HTTP ' + res.status));
  return j;
}
function showLogin(){ $('login').classList.remove('hidden'); $('app').classList.add('hidden'); }
function showApp(){ $('login').classList.add('hidden'); $('app').classList.remove('hidden'); load(); }
function login(){ const v = $('tokenInput').value.trim(); if (!v) return; T.token = v; showApp(); }
function logout(){ T.clear(); showLogin(); }
async function load(){
  try {
    const s = await api('/api/status');
    $('stConn').textContent = s.connected ? 'متصل ✅' : (s.fatal ? 'متوقف: ' + s.fatal : 'غير متصل');
    $('stConn').className = s.connected ? 'ok' : 'bad';
    $('stMsgs').textContent = s.messagesHandled;
    $('stName').textContent = s.botName;
    $('stAi').textContent = s.aiEnabled ? 'مفعّل' : 'متوقف';
    const c = await api('/api/config');
    $('aiEnabled').checked = !!c.ai.enabled;
    $('aiTemp').value = c.ai.temperature;
    $('aiTokens').value = c.ai.maxTokens;
    const d = c.groups.defaults;
    $('gWelcome').checked = !!d.welcome;
    $('gWelcomeText').value = d.welcomeText;
    $('gAntilink').checked = !!d.antilink;
    $('gAction').value = d.antilinkAction;
    $('gWarns').value = d.warnsToKick;
    $('gReveal').checked = !!d.revealDeleted;
    $('lCmd').value = c.limits.commandPerMinute;
    $('lAi').value = c.limits.aiPerFiveMinutes;
    $('lGap').value = c.limits.minSendIntervalMs;
  } catch(e){ if (e.message !== 'unauthorized') toast('تعذّر التحميل: ' + e.message, true); }
}
async function save(){
  $('saveBtn').disabled = true;
  try {
    await api('/api/config', { method: 'POST', body: JSON.stringify({
      ai: { enabled: $('aiEnabled').checked, temperature: Number($('aiTemp').value), maxTokens: Number($('aiTokens').value) },
      groups: { defaults: {
        welcome: $('gWelcome').checked, welcomeText: $('gWelcomeText').value,
        antilink: $('gAntilink').checked, antilinkAction: $('gAction').value,
        warnsToKick: Number($('gWarns').value), revealDeleted: $('gReveal').checked
      } },
      limits: { commandPerMinute: Number($('lCmd').value), aiPerFiveMinutes: Number($('lAi').value), minSendIntervalMs: Number($('lGap').value) }
    }) });
    toast('تم الحفظ ✅');
    load();
  } catch(e){ toast('فشل الحفظ: ' + e.message, true); }
  $('saveBtn').disabled = false;
}
(function init(){
  const u = new URL(location.href);
  const q = u.searchParams.get('token');
  if (q) { T.token = q; history.replaceState({}, '', location.pathname); }
  if (T.token) showApp(); else showLogin();
})();
</script>
</body>
</html>`;

export function startDashboard({ cfg, configPath, services, logger }) {
  if (!cfg.dashboard.enabled) return { close: async () => {} };
  const host = cfg.dashboard.host || '127.0.0.1';
  const port = cfg.dashboard.port || 3200;

  if (!cfg.dashboard.token) {
    cfg.dashboard.token = crypto.randomBytes(24).toString('hex');
    try {
      saveConfig(configPath, configForDisk(cfg));
    } catch (err) {
      logger?.warn?.({ err: err?.message }, 'تعذّر حفظ رمز اللوحة في ملف الإعدادات');
    }
    // eslint-disable-next-line no-console
    console.log(`\nلوحة التحكم جاهزة: http://${host}:${port}/?token=${cfg.dashboard.token}\n`);
  }

  const failures = new Map();

  const server = http.createServer((req, res) => {
    const remote = req.socket.remoteAddress || 'unknown';
    const fail = failures.get(remote) || { count: 0, until: 0 };
    if (fail.until > Date.now()) {
      res.writeHead(429, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'too_many_attempts' }));
      return;
    }

    const url = new URL(req.url, `http://${host}:${port}`);

    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'x-frame-options': 'DENY',
        'content-security-policy':
          "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'",
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer'
      });
      res.end(PAGE);
      return;
    }

    // كل مسارات API تحتاج رمزًا في الترويسة
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    if (!token || !timingSafeEqualStr(token, cfg.dashboard.token || '')) {
      fail.count += 1;
      if (fail.count >= 10) {
        fail.until = Date.now() + 60_000;
        fail.count = 0;
      }
      failures.set(remote, fail);
      res.writeHead(401, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'unauthorized' }));
      return;
    }
    failures.delete(remote);

    const json = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    };

    if (req.method === 'GET' && url.pathname === '/api/status') {
      const rt = services.runtime;
      json(200, {
        connected: Boolean(rt.connected),
        fatal: rt.fatal || null,
        uptimeSec: Math.floor((Date.now() - rt.startedAt) / 1000),
        messagesHandled: rt.stats?.messagesHandled ?? 0,
        botName: cfg.botName,
        aiEnabled: Boolean(cfg.ai?.enabled),
        reconnects: rt.reconnectCount || 0
      });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/config') {
      json(200, redactConfig(cfg));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/config') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
        if (body.length > 64 * 1024) req.destroy();
      });
      req.on('end', () => {
        try {
          const patch = JSON.parse(body || '{}');
          applyPatch(cfg, patch);
          validateConfig(cfg);
          saveConfig(configPath, configForDisk(cfg));
          json(200, { ok: true, config: redactConfig(cfg) });
        } catch (err) {
          json(400, { error: 'invalid_config', detail: String(err?.message || '').slice(0, 200) });
        }
      });
      return;
    }

    json(404, { error: 'not_found' });
  });

  server.listen(port, host, () => {
    logger?.info?.(`لوحة التحكم على http://${host}:${port}`);
  });

  return {
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
      })
  };
}

