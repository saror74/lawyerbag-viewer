'use strict';
/* منطق العارض بلا واجهة: فكّ التشفير (WebCrypto) وتجميع المواعيد. يعمل في المتصفح وفي Node للاختبار. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LBCore = factory();
}(typeof self !== 'undefined' ? self : this, () => {
  const AAD = new TextEncoder().encode('LBM1');
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  async function decrypt(envelopeText, password, subtle = globalThis.crypto.subtle) {
    let e;
    try { e = JSON.parse(envelopeText); } catch { throw new Error('الملف ليس نسخة صالحة من حقيبة المحامي'); }
    if (e.app !== 'LawyerBagAI' || e.v !== 1) throw new Error('الملف ليس نسخة صالحة من حقيبة المحامي');
    const base = await subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
    const key = await subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(e.salt), iterations: e.iter },
      base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    let plain;
    try {
      plain = await subtle.decrypt({ name: 'AES-GCM', iv: unb64(e.iv), additionalData: AAD }, key, unb64(e.ct));
    } catch { throw new Error('كلمة المرور غير صحيحة أو الملف تالف'); }
    return JSON.parse(new TextDecoder().decode(plain));
  }

  const pad = (n) => String(n).padStart(2, '0');
  /** تاريخ محلي YYYY-MM-DD من نص الموعد (YYYY-MM-DDTHH:MM). */
  const dayKey = (startsAt) => String(startsAt).slice(0, 10);
  const todayKey = (now = new Date()) => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

  /** يقسم المواعيد إلى قادمة (مجمّعة بالأيام تصاعديًا) وسابقة (الأحدث أولًا). */
  function groupHearings(hearings, now = new Date()) {
    const t = todayKey(now);
    const up = hearings.filter((h) => dayKey(h.starts_at) >= t).sort((a, b) => String(a.starts_at).localeCompare(String(b.starts_at)));
    const past = hearings.filter((h) => dayKey(h.starts_at) < t).sort((a, b) => String(b.starts_at).localeCompare(String(a.starts_at)));
    const days = [];
    for (const h of up) {
      const k = dayKey(h.starts_at);
      if (!days.length || days[days.length - 1].day !== k) days.push({ day: k, items: [] });
      days[days.length - 1].items.push(h);
    }
    return { days, past };
  }

  /** عمر النسخة بالساعات؛ تُحذَّر الواجهة إن تجاوز 48 ساعة. */
  const ageHours = (generatedAt, now = new Date()) => (now.getTime() - Date.parse(generatedAt)) / 3600000;

  const norm = (s) => String(s ?? '').replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').toLowerCase();
  /** بحث متسامح مع التشكيل والهمزات والتاء المربوطة. */
  const matches = (q, ...fields) => { const n = norm(q).trim(); return !n || fields.some((f) => norm(f).includes(n)); };

  return { decrypt, groupHearings, ageHours, dayKey, todayKey, norm, matches };
}));
