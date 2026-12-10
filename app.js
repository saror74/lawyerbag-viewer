'use strict';
/* عارض الهاتف للقراءة فقط. كل نص يُدرج بـ textContent، فلا HTML من البيانات يُنفَّذ. */
(() => {
  const { decrypt, groupHearings, ageHours, matches } = window.LBCore;
  const KIND = { hearing: 'جلسة محكمة', appealDeadline: 'موعد طعن', filingDeadline: 'موعد تقديم لائحة', meeting: 'اجتماع', personal: 'موعد شخصي', task: 'مهمة قانونية' };
  const CUR = { IQD: { sym: 'د.ع', dec: 0 }, USD: { sym: '$', dec: 2 } };
  const root = document.getElementById('app');
  const S = { snap: null, tab: 'hearings', seg: 'up', q: '', stack: [], err: '', busy: false };

  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'class') e.className = v;
      else e.setAttribute(k, v);
    }
    for (const c of kids.flat(Infinity)) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
    return e;
  }

  // ---- تخزين النسخة المشفّرة محليًا (IndexedDB). لا تُخزَّن البيانات مفكوكة ولا كلمة المرور ----
  const idb = () => new Promise((res, rej) => {
    const r = indexedDB.open('lbm', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  async function kv(mode, fn) {
    const db = await idb();
    return new Promise((res, rej) => {
      const t = db.transaction('kv', mode);
      const out = fn(t.objectStore('kv'));
      t.oncomplete = () => res(out && out.result);
      t.onerror = () => rej(t.error);
    });
  }
  const saveEnv = (text) => kv('readwrite', (s) => s.put(text, 'env')).catch(() => {}); // قد يفشل في التصفح الخاص؛ لا يمنع العرض
  const loadEnv = () => kv('readonly', (s) => s.get('env')).catch(() => null);
  const clearEnv = () => kv('readwrite', (s) => s.delete('env'));

  const money = (n, cur) => {
    const c = CUR[cur] || { sym: cur, dec: 2 };
    return `${Number(n).toLocaleString('ar-IQ', { minimumFractionDigits: c.dec, maximumFractionDigits: c.dec })} ${c.sym}`;
  };
  const fmtDay = (k) => new Date(`${k}T12:00:00`).toLocaleDateString('ar-IQ', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const fmtTime = (s) => (String(s).length > 10 ? String(s).slice(11, 16) : '');
  const fmtDate = (s) => (s ? new Date(`${String(s).slice(0, 10)}T12:00:00`).toLocaleDateString('ar-IQ') : '');
  const telOk = (p) => /^[+\d\s\-()]{5,}$/.test(String(p || ''));
  const byId = (arr, id) => arr.find((x) => x.id === id);

  const row = (k, v) => (v ? h('div', { class: 'row' }, h('div', { class: 'k' }, k), h('div', { class: 'v' }, v)) : null);

  // ---------- شاشة القفل ----------
  async function showLock() {
    const stored = await loadEnv();
    const pw = h('input', { type: 'password', placeholder: 'كلمة مرور العارض', autocomplete: 'current-password' });
    const msg = h('div');
    const open = async (text, persist) => {
      msg.replaceChildren();
      if (!pw.value) { msg.append(h('div', { class: 'err' }, 'اكتب كلمة المرور')); return; }
      try {
        S.snap = await decrypt(text, pw.value);
        if (persist) await saveEnv(text);
        S.stack = []; S.tab = 'hearings'; S.q = '';
        render();
      } catch (e) { msg.append(h('div', { class: 'err' }, e.message)); }
    };
    const file = h('input', { type: 'file', accept: '.lbm,application/json,text/plain', class: 'hidden', onchange: async (ev) => {
      const f = ev.target.files[0]; if (!f) return;
      await open(await f.text(), true);
    } });
    root.replaceChildren(h('div', { class: 'lock' },
      h('h2', null, 'حقيبة المحامي'),
      h('p', { class: 'hint' }, stored ? 'أدخل كلمة المرور لفتح آخر نسخة محفوظة على هذا الهاتف.' : 'اختر ملف النسخة (LawyerBag-mobile.lbm) من Google Drive ثم أدخل كلمة المرور.'),
      pw, msg,
      stored ? h('button', { class: 'btn', onclick: () => open(stored, false) }, 'فتح') : null,
      h('label', { class: `btn ${stored ? 'alt' : ''}` }, stored ? 'اختيار ملف أحدث من Drive' : 'اختيار الملف', file),
      stored ? h('button', { class: 'btn alt', onclick: async () => { await clearEnv(); showLock(); } }, 'حذف النسخة من هذا الهاتف') : null,
      h('p', { class: 'hint' }, 'هذه الصفحة للقراءة فقط. بياناتك تُفكّ داخل هاتفك ولا تُرسل إلى أي خادم.')));
    // التركيز على الحقل فقط عند وجود نسخة محفوظة
    if (stored) pw.focus();
  }

  // ---------- الواجهة ----------
  const TABS = [['hearings', 'المواعيد'], ['cases', 'القضايا'], ['clients', 'الموكلون'], ['powers', 'التوكيلات'], ['accounts', 'الحسابات']];

  function render() {
    if (!S.snap) { showLock(); return; }
    const top = S.stack[S.stack.length - 1];
    const title = top ? (top.type === 'case' ? 'تفاصيل القضية' : 'تفاصيل الموكل') : TABS.find((t) => t[0] === S.tab)[1];
    const fresh = ageHours(S.snap.generatedAt);
    const file = h('input', { type: 'file', accept: '.lbm,application/json,text/plain', class: 'hidden', onchange: async (ev) => {
      const f = ev.target.files[0]; if (!f) return;
      const pw = prompt('كلمة مرور العارض'); if (!pw) return;
      try { S.snap = await decrypt(await f.text(), pw); await saveEnv(await f.text()); render(); } catch (e) { alert(e.message); }
    } });
    root.replaceChildren(
      h('header', null,
        top ? h('button', { onclick: () => { S.stack.pop(); render(); } }, 'رجوع') : null,
        h('h1', null, title),
        h('label', { class: 'hbtn' }, 'تحديث', file),
        h('button', { onclick: () => { S.snap = null; render(); } }, 'قفل')),
      h('main', null,
        fresh > 48 ? h('div', { class: 'warn' }, `النسخة قديمة: آخر تحديث ${new Date(S.snap.generatedAt).toLocaleString('ar-IQ')}. افتح الحاسبة وتأكد أن المزامنة تعمل.`) : null,
        top ? detail(top) : tabView()),
      h('nav', null, ...TABS.map(([k, l]) => h('button', { class: S.tab === k && !top ? 'on' : '', onclick: () => { S.tab = k; S.stack = []; S.q = ''; render(); } }, l))));
    window.scrollTo(0, 0);
  }

  const search = (ph) => h('input', { type: 'search', placeholder: ph, value: S.q, oninput: (e) => { S.q = e.target.value; refreshList(); } });
  let listHost = null;
  function refreshList() { if (listHost) listHost.replaceChildren(...listBody()); }
  function withList(ph) { listHost = h('div'); refreshList(); return [search(ph), listHost]; }

  function tabView() {
    if (S.tab === 'hearings') return hearingsView();
    if (S.tab === 'cases' || S.tab === 'clients' || S.tab === 'powers') return h('div', null, ...withList(S.tab === 'cases' ? 'بحث: رقم الدعوى، الموكل، الخصم، المحكمة' : S.tab === 'clients' ? 'بحث: الاسم أو الهاتف' : 'بحث: الموكل، رقم التوكيل، الجهة'));
    return accountsView();
  }
  function listBody() {
    const sn = S.snap;
    if (S.tab === 'cases') {
      const rows = sn.cases.filter((c) => matches(S.q, c.case_number, c.client_name, c.opponent_name, c.court_name, c.subject));
      return rows.length ? rows.map(caseCard) : [h('div', { class: 'empty' }, 'لا توجد نتائج')];
    }
    if (S.tab === 'clients') {
      const rows = sn.clients.filter((c) => matches(S.q, c.full_name, c.phone));
      return rows.length ? rows.map((c) => h('div', { class: 'card tap', onclick: () => open('client', c.id) },
        h('h3', null, c.full_name), c.phone ? h('div', { class: 'sub' }, h('span', { class: 'num' }, c.phone)) : null)) : [h('div', { class: 'empty' }, 'لا توجد نتائج')];
    }
    if (S.tab === 'powers') {
      const rows = sn.powers.filter((p) => matches(S.q, p.client_name, p.number, p.issuer, p.scope));
      return rows.length ? rows.map(powerCard) : [h('div', { class: 'empty' }, 'لا توجد توكيلات')];
    }
    return [];
  }
  function open(type, id) { S.stack.push({ type, id }); render(); }

  const caseCard = (c) => h('div', { class: 'card tap', onclick: () => open('case', c.id) },
    h('h3', null, `دعوى ${c.case_number || 'بلا رقم'}`, h('span', { class: `badge ${c.status}` }, c.status_label)),
    h('div', { class: 'sub' }, c.client_name), c.court_name ? h('div', { class: 'sub' }, c.court_name) : null,
    c.opponent_name ? h('div', { class: 'sub' }, `الخصم: ${c.opponent_name}`) : null);

  const powerCard = (p) => h('div', { class: 'card' },
    h('h3', null, p.client_name, h('span', { class: `badge ${p.status}` }, p.status_label)),
    h('div', { class: 'sub' }, [p.kind, p.number ? `رقم ${p.number}` : ''].filter(Boolean).join(' — ')),
    p.expires_on ? h('div', { class: 'sub' }, `ينتهي: ${fmtDate(p.expires_on)}`) : h('div', { class: 'sub' }, 'بلا تاريخ انتهاء'),
    p.lawyer_name ? h('div', { class: 'sub' }, `الوكيل: ${p.lawyer_name}`) : null,
    p.scope ? h('div', { class: 'sub' }, p.scope) : null);

  const hearingCard = (x) => h('div', { class: 'card' },
    h('h3', null, h('span', { class: 'time' }, fmtTime(x.starts_at) || '—'), ' ', x.title,
      x.done ? h('span', { class: 'badge decided' }, 'منجز') : null),
    h('div', { class: 'sub' }, KIND[x.kind] || x.kind),
    x.case_number ? h('div', { class: 'sub' }, `دعوى ${x.case_number}${x.client_name ? ` — ${x.client_name}` : ''}`) : (x.client_name ? h('div', { class: 'sub' }, x.client_name) : null),
    x.location ? h('div', { class: 'sub' }, `المكان: ${x.location}`) : null,
    x.lawyer_name ? h('div', { class: 'sub' }, `المحامي: ${x.lawyer_name}`) : null,
    x.result ? h('div', { class: 'sub' }, `النتيجة: ${x.result}${x.result_note ? ` — ${x.result_note}` : ''}`) : null,
    x.notes ? h('div', { class: 'sub' }, x.notes) : null);

  function hearingsView() {
    const g = groupHearings(S.snap.hearings);
    const seg = h('div', { class: 'seg' },
      h('button', { class: S.seg === 'up' ? 'on' : '', onclick: () => { S.seg = 'up'; render(); } }, 'القادمة'),
      h('button', { class: S.seg === 'past' ? 'on' : '', onclick: () => { S.seg = 'past'; render(); } }, 'السابقة'));
    if (S.seg === 'past') return h('div', null, seg, g.past.length ? g.past.map(hearingCard) : h('div', { class: 'empty' }, 'لا توجد مواعيد سابقة'));
    return h('div', null, seg, g.days.length ? g.days.map((d) => h('div', null, h('div', { class: 'day' }, fmtDay(d.day)), d.items.map(hearingCard))) : h('div', { class: 'empty' }, 'لا توجد مواعيد قادمة'));
  }

  function accountsView() {
    const sn = S.snap;
    return h('div', null,
      sn.totals.length ? sn.totals.map((t) => h('div', { class: 'card' }, h('h3', null, t.currency === 'IQD' ? 'دينار عراقي' : 'دولار أمريكي'),
        row('الأتعاب والمصاريف المستحقة', money(t.due, t.currency)), row('المقبوض', money(t.payments, t.currency)), row('المتبقي على الموكلين', money(t.balance, t.currency)))) : h('div', { class: 'empty' }, 'لا قيود مالية'),
      h('div', { class: 'day' }, 'الموكلون المدينون'),
      sn.balances.length ? sn.balances.map((b) => h('div', { class: 'card tap', onclick: () => open('client', b.clientId) },
        h('h3', null, b.clientName), h('div', { class: 'sub' }, `المتبقي: ${money(b.balance, b.currency)}`))) : h('div', { class: 'empty' }, 'لا ديون قائمة'));
  }

  function detail(top) {
    const sn = S.snap;
    if (top.type === 'case') {
      const c = byId(sn.cases, top.id); if (!c) return h('div', { class: 'empty' }, 'غير موجودة');
      const hs = sn.hearings.filter((x) => x.case_id === c.id).sort((a, b) => String(b.starts_at).localeCompare(String(a.starts_at)));
      const ps = sn.powers.filter((p) => p.case_id === c.id);
      return h('div', null,
        h('div', { class: 'card' }, row('رقم الدعوى', c.case_number), row('الحالة', c.status_label),
          h('div', { class: 'row' }, h('div', { class: 'k' }, 'الموكل'), h('div', { class: 'v' }, h('a', { href: '#', onclick: (e) => { e.preventDefault(); open('client', c.client_id); } }, c.client_name))),
          row('الخصم', c.opponent_name), row('الموضوع', c.subject), row('النوع', c.case_type), row('المحكمة', c.court_name), row('نوع المحكمة', c.court_type),
          row('القاضي', c.judge_name), row('المرحلة', c.stage), row('رقم القرار', c.decision_number), row('تاريخ التسجيل', fmtDate(c.registration_date)), row('المحامون', c.lawyer_names)),
        h('div', { class: 'day' }, 'جلسات ومواعيد القضية'), hs.length ? hs.map(hearingCard) : h('div', { class: 'empty' }, 'لا مواعيد'),
        ps.length ? [h('div', { class: 'day' }, 'التوكيلات'), ps.map(powerCard)] : null);
    }
    const k = byId(sn.clients, top.id); if (!k) return h('div', { class: 'empty' }, 'غير موجود');
    const cs = sn.cases.filter((c) => c.client_id === k.id);
    const bal = sn.balances.filter((b) => b.clientId === k.id);
    const ps = sn.powers.filter((p) => p.client_id === k.id);
    return h('div', null,
      h('div', { class: 'card' }, h('h3', null, k.full_name), row('النوع', k.client_type),
        k.phone ? h('div', { class: 'row' }, h('div', { class: 'k' }, 'الهاتف'), h('div', { class: 'v' }, telOk(k.phone) ? h('a', { href: `tel:${k.phone.replace(/\s/g, '')}` }, h('span', { class: 'num' }, k.phone)) : k.phone)) : null,
        row('البريد', k.email), row('العنوان', k.address),
        bal.length ? row('المتبقي عليه', bal.map((b) => money(b.balance, b.currency)).join('  |  ')) : null),
      h('div', { class: 'day' }, 'قضاياه'), cs.length ? cs.map(caseCard) : h('div', { class: 'empty' }, 'لا قضايا'),
      ps.length ? [h('div', { class: 'day' }, 'التوكيلات'), ps.map(powerCard)] : null);
  }

  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
  render();
})();
