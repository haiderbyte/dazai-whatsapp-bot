import { jidUser } from './text.js';

/** يقارن معرفين بشكل متسامح مع اختلاف اللاحقة (@s.whatsapp.net / @lid) ورقم الجهاز */
export function sameUser(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const ua = jidUser(a);
  const ub = jidUser(b);
  return Boolean(ua && ub && ua === ub);
}

export function isOwner(owners, senderJid) {
  if (!Array.isArray(owners) || owners.length === 0) return false;
  const user = jidUser(senderJid).replace(/\D/g, '');
  if (!user) return false;
  return owners.some((o) => String(o).replace(/\D/g, '') === user);
}

/** هل المرسل مشرف في المجموعة (أو مالكها)؟ */
export function isGroupAdmin(metadata, senderJid) {
  if (!metadata || !Array.isArray(metadata.participants)) return false;
  if (metadata.owner && sameUser(metadata.owner, senderJid)) return true;
  const p = metadata.participants.find((x) => sameUser(x.id, senderJid) || sameUser(x.phoneNumber, senderJid));
  if (!p) return false;
  return p.admin === 'admin' || p.admin === 'superadmin';
}

/** هل البوت نفسه مشرف في المجموعة؟ */
export function isBotAdmin(metadata, botJid) {
  return isGroupAdmin(metadata, botJid);
}

/** هل يملك المرسل صلاحية أمر إداري؟ المالك دائمًا، وإلا لازم يكون مشرفًا */
export function canRunAdminCommand({ metadata, senderJid, owners }) {
  if (isOwner(owners, senderJid)) return true;
  return isGroupAdmin(metadata, senderJid);
}
