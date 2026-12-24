import test from 'node:test';
import assert from 'node:assert/strict';
import { sameUser, isOwner, isGroupAdmin, isBotAdmin, canRunAdminCommand } from '../src/lib/permissions.js';

const meta = {
  owner: '967700000009@s.whatsapp.net',
  participants: [
    { id: '967700000001@s.whatsapp.net', admin: 'admin' },
    { id: '967700000002@s.whatsapp.net', admin: 'superadmin' },
    { id: '967700000003@s.whatsapp.net' },
    { id: '123456789@lid', admin: 'admin' }
  ]
};

test('مقارنة المستخدمين مع اللاحقات', () => {
  assert.equal(sameUser('123:4@s.whatsapp.net', '123@s.whatsapp.net'), true);
  assert.equal(sameUser('123456789@lid', '123456789@lid'), true);
  assert.equal(sameUser('123@lid', '123@s.whatsapp.net'), true);
  assert.equal(sameUser('123@lid', '456@lid'), false);
});

test('صلاحيات المشرفين', () => {
  assert.equal(isGroupAdmin(meta, '967700000001@s.whatsapp.net'), true);
  assert.equal(isGroupAdmin(meta, '967700000002@s.whatsapp.net'), true);
  assert.equal(isGroupAdmin(meta, '967700000003@s.whatsapp.net'), false);
  assert.equal(isGroupAdmin(meta, '967700000009@s.whatsapp.net'), true); // المالك
  assert.equal(isGroupAdmin(meta, '123456789@lid'), true);
  assert.equal(isGroupAdmin(null, '967700000001@s.whatsapp.net'), false);
});

test('هل البوت مشرف', () => {
  assert.equal(isBotAdmin(meta, '967700000001:5@s.whatsapp.net'), true);
  assert.equal(isBotAdmin(meta, '967700000003@s.whatsapp.net'), false);
});

test('صلاحية الأوامر الإدارية', () => {
  const owners = ['967700000099'];
  assert.equal(canRunAdminCommand({ metadata: meta, senderJid: '967700000099@s.whatsapp.net', owners }), true);
  assert.equal(canRunAdminCommand({ metadata: meta, senderJid: '967700000003@s.whatsapp.net', owners }), false);
  assert.equal(isOwner(owners, '967700000099@s.whatsapp.net'), true);
  assert.equal(isOwner([], '967700000099@s.whatsapp.net'), false);
});
