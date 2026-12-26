/**
 * ملف: src/plugins/owner.js
 * الوظيفة: أوامر المالك المحمية (تظهر للمالك فقط): التحديث من GitHub،
 *         إعادة التشغيل، الإعدادات، قائمة السماح وقائمة الحظر
 *         (بأرقام/جهات)، وعرض القائمتين.
 * ملاحظة 1.10.1: «.المطور» انتقل نهائيًا إلى src/plugins/about.js وأصبح
 *         متاحًا للجميع (بطاقة جهة اتصال)؛ حُذفت نسخته القديمة المحمية هنا.
 */

import { DEVELOPER, DIVIDER, kv } from '../lib/frames.js';
import { normalizeArabic, jidUser } from '../lib/text.js';
import { logicalUptime, formatUptime } from '../lib/tools.js';
