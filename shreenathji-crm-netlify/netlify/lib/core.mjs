// Rules of the CRM: login, permissions, numbering, saving and importing.
// `store` is anything with get / set / put / list / del (Netlify Blobs in production, memory in tests).
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const TYPES = ['Flight', 'Train', 'Bus', 'Hotel', 'Service Package', 'Visa', 'Holiday Package', 'Insurance'];
const MODES = ['UPI', 'Cash', 'Bank', 'Card'];
const BST = ['Confirmed', 'In progress', 'Completed', 'Cancelled'];
const STG = ['New', 'Contacted', 'Quoted', 'Won', 'Lost'];
const PERMS = ['dash', 'leads', 'cust', 'book', 'pay', 'msg', 'tasks', 'rep', 'set', 'del'];
const CO0 = { name: 'SHREENATHJI AIRWAYS', addr: '01, Khodaldham Society, Near Vadli Chowk, Mendarda, Junagadh, Gujarat - 362260', phone: '+91 84691 02590', email: 'shreenathjiairways@gmail.com', sup: 'Gujarat', gst: '', bank: 'HDFC Bank Ltd.', acname: 'CHHODVADIYA RUTVIK RAMANIKBHAI', acno: '50100574239502', ifsc: 'HDFC0009389', upi: 'rutvikchhodvadiya3064-2@oksbi' };
const KEY = 'db', DAYS = 14, MAX_FAIL = 8, LOCK_MS = 15 * 6e4, KEEP_BACKUPS = 30, MAX_LOG = 3000;

class Refuse extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const no = (msg, code = 403) => { throw new Refuse(code, msg); };
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/* ---------- dates and numbers ---------- */
export const istDay = (now) => new Date(now + 5.5 * 36e5).toISOString().slice(0, 10);
const nextNo = (db, day) => {
  const y = day.slice(0, 4), n = (db.seq.book[y] = (db.seq.book[y] || 0) + 1);
  return `SAW-${day.slice(2, 4)}-${day.slice(5, 7)}-${String(n).padStart(4, '0')}`;
};
const nextInv = (db, day) => {
  const m = day.slice(0, 7), n = (db.seq.inv[m] = (db.seq.inv[m] || 0) + 1);
  return `SAW-${m}-${String(n).padStart(3, '0')}`;
};

/* ---------- passwords and sessions ---------- */
export const hash = (p) => { const s = randomBytes(16); return s.toString('hex') + ':' + scryptSync(String(p), s, 32).toString('hex'); };
const DUMMY = hash('no such user');
const check = (p, h) => {
  const [s, k] = (h || DUMMY).split(':');
  return timingSafeEqual(scryptSync(String(p), Buffer.from(s, 'hex'), 32), Buffer.from(k, 'hex')) && !!h;
};
const sign = (db, t) => createHmac('sha256', db.secret).update(t).digest('hex');
const token = (db, u, now) => { const t = `${u.id}.${u.pv || 0}.${now + DAYS * 864e5}`; return t + '.' + sign(db, t); };
const session = (db, tok, now) => {
  const m = /^([a-z0-9]+)\.(\d+)\.(\d+)\.([0-9a-f]{64})$/.exec(tok || '');
  if (!m || !timingSafeEqual(Buffer.from(sign(db, `${m[1]}.${m[2]}.${m[3]}`)), Buffer.from(m[4])) || +m[3] < now) return null;
  const u = db.users.find((x) => x.id === m[1]);
  return u && u.active && (u.pv || 0) === +m[2] ? u : null;
};
const goodPass = (p) => (typeof p === 'string' && p.length >= 8 && p.length <= 200) || no('Password must have at least 8 characters.', 400);

/* ---------- checking the values people save ---------- */
const bad = (f) => no('Invalid value: ' + f, 400);
const str = (n) => (v, f) => { v = v == null ? '' : String(v); return v.length <= n ? v : bad(f); };
const need = (n) => (v, f) => { v = str(n)(v, f).trim(); return v || bad(f); };
const date = (v, f) => (!v ? '' : /^\d{4}-\d\d-\d\d$/.test(v) && !isNaN(new Date(v)) ? v : bad(f));
const dateReq = (v, f) => date(v, f) || bad(f);
const time = (v, f) => (!v ? '' : /^\d\d:\d\d$/.test(v) ? v : bad(f));
const num = (v, f) => { const n = Number(v); return v !== '' && Number.isFinite(n) && Math.abs(n) < 1e11 ? n : bad(f); };
const pos = (v, f) => { const n = num(v, f); return n >= 0 ? n : bad(f); };
const bool = (v) => v === true;
const one = (a) => (v, f) => (a.includes(v) ? v : bad(f));
const some = (a) => (v, f) => (Array.isArray(v) ? a.filter((x) => v.includes(x)) : bad(f));
const extra = (v, f) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return bad(f);
  const e = Object.entries(v);
  if (e.length > 60) bad(f);
  return Object.fromEntries(e.map(([k, w]) => (/^[a-z]{1,12}$/.test(k) ? [k, str(3000)(w, k)] : bad(k))));
};
const FIELDS = {
  cust: { name: need(200), phone: str(20), city: str(100), email: str(200), addr: str(500), pin: str(100), gst: str(30), ppno: str(30), nat: str(60), dob: date, pexp: date, wa: bool, remark: str(3000) },
  leads: { name: need(200), phone: str(20), interest: str(500), stage: one(STG), note: str(3000) },
  book: { cid: str(40), type: one(TYPES), title: need(500), date: dateReq, time, end: date, cost: num, sc: num, amount: num, status: one(BST), x: extra },
  tasks: { text: need(1000), due: dateReq, done: bool },
};
const DEF = { cust: { wa: false }, leads: { stage: 'New' }, book: { status: 'Confirmed', x: {} }, tasks: { done: false } };
const MUST = { cust: ['name'], leads: ['name'], book: ['cid', 'type', 'title', 'date', 'cost', 'amount'], tasks: ['text', 'due'] };
const ID = /^[a-z][a-z0-9]{1,30}$/;

export const paid = (b) => b.pay.reduce((s, p) => s + p.amt, 0);
const due = (b) => (b.status === 'Cancelled' ? 0 : b.amount - paid(b));

/* ---------- who may see and do what ---------- */
const boss = (u) => u.role === 'master';
const can = (u, ...k) => boss(u) || k.some((p) => (u.perms || []).includes(p));
const svc = (u, t) => boss(u) || (u.svc || TYPES).includes(t);
const mine = (u, r) => boss(u) || r.owner === u.id;
const seesBook = (u, b) => mine(u, b) && svc(u, b.type);
const seesCust = (db, u, c) => mine(u, c) || db.book.some((b) => b.cid === c.id && seesBook(u, b));

const noBy = ({ by, at, ...r }) => r;
export function view(db, u) {
  const m = boss(u), user = ({ hash: h, pv, ...x }) => ({ ...x, haspw: !!h });
  const book = db.book.filter((b) => seesBook(u, b)), ids = new Set(book.map((b) => b.cid));
  return {
    v: db.v, me: { id: u.id, name: u.name },
    users: (m ? db.users : [u]).map(user),
    cust: db.cust.filter((c) => mine(u, c) || ids.has(c.id)).map((r) => (m ? r : noBy(r))),
    leads: can(u, 'leads', 'dash') ? db.leads.filter((r) => mine(u, r)).map((r) => (m ? r : noBy(r))) : [],
    tasks: can(u, 'tasks', 'dash') ? db.tasks.filter((r) => mine(u, r)).map((r) => (m ? r : noBy(r))) : [],
    book: m ? book : book.map((b) => ({ ...noBy(b), pay: b.pay.map(noBy) })),
    log: m ? db.log : [], co: db.co,
  };
}

/* ---------- saving ---------- */
const addLog = (db, u, a, d, now, id) => {
  if (id && db.log.some((l) => l.id === id)) return;
  db.log.unshift({ id: id || 'g' + randomBytes(6).toString('hex'), t: new Date(now).toISOString(), u: u.name, a: String(a).slice(0, 200), d: String(d || '').slice(0, 500) });
  if (db.log.length > MAX_LOG) db.log.length = MAX_LOG;
};
const clean = (k, f) => {
  const o = {};
  for (const n of Object.keys(FIELDS[k])) if (own(f, n)) o[n] = FIELDS[k][n](f[n], n);
  return o;
};
function addPay(b, p, u, now, warn) {
  if (!p || !ID.test(p.id || '')) bad('payment');
  if (b.pay.some((q) => q.id === p.id)) return; // the same payment sent twice after a lost connection
  const left = due(b), amt = Math.min(pos(p.amt, 'amount'), left);
  if (amt <= 0) { if (+p.amt > 0) warn.push(`Payment not added: ${b.no} has no balance due.`); return; }
  if (amt < +p.amt) warn.push(`Only ₹${amt} was added to ${b.no}, because that was the balance due.`);
  b.pay.push({ id: p.id, amt, mode: one(MODES)(p.mode, 'mode'), date: dateReq(p.date, 'date'), by: u.name, at: new Date(now).toISOString() });
}

function saveUser(db, u, op) {
  if (!boss(u)) no('Only the master admin can manage partners.');
  const f = op.f || {}, t = db.users.find((x) => x.id === op.id);
  if (t && boss(t)) no('The master admin cannot be changed.');
  if (!t && !op.nw) return;
  const r = t || { id: op.id, role: 'user', active: true, perms: [], svc: [...TYPES] };
  if (own(f, 'name')) r.name = need(100)(f.name, 'name');
  if (own(f, 'user')) {
    r.user = need(60)(f.user, 'username').toLowerCase();
    if (db.users.some((x) => x !== r && x.user === r.user)) no('Username already used.', 400);
  }
  if (own(f, 'active')) r.active = bool(f.active);
  if (own(f, 'perms')) r.perms = some(PERMS)(f.perms, 'pages');
  if (own(f, 'svc')) r.svc = some(TYPES)(f.svc, 'services');
  if (op.hash) { r.hash = op.hash; r.pv = (r.pv || 0) + 1; }
  if (!t) { if (!r.name || !r.user || !r.hash) no('Name, username and password are required.', 400); db.users.push(r); }
}

const WRITE = { cust: ['cust'], leads: ['leads'], book: ['book'], tasks: ['tasks'] };
const NEW = { ...WRITE, cust: ['cust', 'book', 'leads'], leads: ['leads'] };
const DENY = 'You do not have permission for this action. Please ask the master admin.';

function apply(db, u, op, now, warn) {
  if (!op || typeof op !== 'object') bad('request');
  if (op.t === 'log') return addLog(db, u, op.a, op.d, now, ID.test(op.id || '') ? op.id : null);
  if (op.t === 'co') {
    if (!boss(u)) no(DENY);
    for (const k of Object.keys(CO0)) if (own(op.f || {}, k)) db.co[k] = str(300)(op.f[k], k);
    return;
  }
  if (!ID.test(op.id || '')) bad('id');
  if (op.k === 'users' && op.t === 'set') return saveUser(db, u, op);
  if (op.k === 'users' && op.t === 'del') {
    const t = db.users.find((x) => x.id === op.id);
    if (!boss(u) || (t && boss(t))) no(DENY);
    db.users = db.users.filter((x) => x !== t);
    return;
  }
  const k = op.t === 'pay' || op.t === 'sent' ? 'book' : op.k;
  if (!own(FIELDS, k || '')) bad('record');
  const r = db[k].find((x) => x.id === op.id);
  const sees = r && (k === 'book' ? seesBook(u, r) : mine(u, r));
  if (r && !sees) no(DENY);

  if (op.t === 'pay') {
    if (!can(u, 'pay')) no(DENY);
    if (!r) return void warn.push('A booking was deleted by someone else, so its payment was not saved.');
    return addPay(r, op.p, u, now, warn);
  }
  if (op.t === 'sent') {
    if (!can(u, 'msg')) no(DENY);
    if (!r) return;
    if (!['rem', 'ret', 'ty', 'bill'].includes(op.m)) bad('message');
    r.sent = { ...(r.sent || {}), [op.m]: istDay(now) };
    return;
  }
  if (op.t === 'del') {
    if (!r) return;
    if (!can(u, 'del')) no(DENY);
    if (k === 'cust') {
      if (db.book.some((b) => b.cid === r.id && !seesBook(u, b))) no('This customer has bookings of another partner, so only the master admin can delete it.');
      db.book = db.book.filter((b) => b.cid !== r.id);
    }
    db[k] = db[k].filter((x) => x !== r);
    return;
  }
  if (op.t !== 'set') bad('request');

  const f = clean(k, op.f || {});
  if (boss(u) && own(op.f || {}, 'owner')) f.owner = db.users.some((x) => x.id === op.f.owner) ? op.f.owner : bad('owner');
  if (!r && !op.nw) return void warn.push('A record was deleted by someone else, so your change to it was not saved.');
  if (!can(u, ...(r ? (op.nw ? NEW : WRITE) : NEW)[k])) no(DENY);
  if (k === 'book') {
    if (own(f, 'type') && !svc(u, f.type)) no(DENY);
    if (own(f, 'cid')) { const c = db.cust.find((x) => x.id === f.cid); if (!c || !(seesCust(db, u, c))) no('Customer not found.', 400); }
  }
  let t = r;
  if (r) Object.assign(r, f);
  else {
    for (const n of MUST[k]) if (!own(f, n)) bad(n);
    t = { id: op.id, owner: u.id, ...DEF[k], ...f, by: u.name, at: new Date(now).toISOString() };
    if (k === 'book') {
      const d = istDay(now);
      Object.assign(t, { no: nextNo(db, d), inv: nextInv(db, d), idate: d, pay: [] });
    }
    k === 'tasks' ? db[k].push(t) : k === 'cust' ? db[k].push(t) : db[k].unshift(t);
  }
  if (k === 'book') {
    if (t.sc != null) t.amount = t.cost + t.sc;
    if (op.nw) for (const p of op.pay || []) addPay(t, p, u, now, warn);
  }
}

/* ---------- old data kept in one browser ---------- */
const DEMO = {
  cust: { c1: '9825012345', c2: '9898076543', c3: '9726011122' }, leads: { l1: '9879012345', l2: '9638045678', l3: '9825099887' },
  book: { b1001: 18500, b1002: 64000, b1003: 22000, b1004: 1400, b1005: 4200 },
  tasks: { t1: 'Collect balance from Rajesh Patel', t2: 'Follow up Kavita Shah on Dubai package', t3: 'Submit Hiren Vyas visa documents' },
};
const demo = (k, r) => own(DEMO[k], r.id) && DEMO[k][r.id] === (k === 'book' ? r.amount : k === 'tasks' ? r.text : r.phone);
const soft = (k, r, fix = {}) => { // keep every usable value, drop only what cannot be stored
  const o = {}, s = { ...r, ...fix };
  for (const n of Object.keys(FIELDS[k])) if (own(s, n)) try { o[n] = FIELDS[k][n](s[n], n); } catch { /* skip */ }
  return o;
};
export function importOld(db, u, src, importId, now) {
  if (!boss(u)) no(DENY);
  if (!ID.test(importId || '')) bad('import');
  if (db.imports.includes(importId)) no('The old data of this browser was already imported.', 400);
  if (!src || typeof src !== 'object') bad('import');
  const arr = (a) => (Array.isArray(a) ? a.filter((r) => r && typeof r === 'object') : []);
  const id = (p) => p + randomBytes(7).toString('hex');
  const type = (t) => (t === 'Combo Plan' ? 'Service Package' : t);
  const out = { cust: 0, leads: 0, book: 0, tasks: 0, demo: 0, skipped: 0, users: [], inv: [] };

  const um = {};
  for (const o of arr(src.users)) {
    const name = String(o.user || '').trim().toLowerCase();
    let t = o.role === 'master' ? u : db.users.find((x) => x.user === name);
    if (!t && name) {
      t = { id: id('u'), name: String(o.name || name).slice(0, 100), user: name.slice(0, 60), role: 'user', active: !!o.active, perms: PERMS.filter((p) => (o.perms || []).includes(p)), svc: Array.isArray(o.svc) ? TYPES.filter((x) => o.svc.map(type).includes(x)) : [...TYPES] };
      db.users.push(t); out.users.push(t.name);
    }
    if (t) um[o.id] = t.id;
  }
  const owner = (r) => um[r.owner] || u.id;

  const books = arr(src.book).filter((b) => (demo('book', b) ? (out.demo++, false) : true));
  const used = new Set(books.map((b) => b.cid)), cm = {};
  for (const c of arr(src.cust)) {
    if (demo('cust', c) && !used.has(c.id)) { out.demo++; continue; }
    const n = { id: id('c'), owner: owner(c), ...soft('cust', c, { wa: true, name: String(c.name || '').trim() || 'No name' }) };
    cm[c.id] = n.id; db.cust.push(n); out.cust++;
  }
  for (const [k, p] of [['leads', 'l'], ['tasks', 't']]) for (const r of arr(src[k])) {
    if (demo(k, r)) { out.demo++; continue; }
    const f = soft(k, r);
    if (MUST[k].some((m) => !own(f, m))) { out.skipped++; continue; }
    db[k].push({ id: id(p), owner: owner(r), ...DEF[k], ...f }); out[k]++;
  }
  // Oldest first, so the new booking numbers follow the order in which bookings were made.
  const today = istDay(now), nOf = (b) => +String(b.id).slice(1) || 0;
  const day = (b) => [b.idate, b.date].find((d) => /^\d{4}-\d\d-\d\d$/.test(d || '')) || today;
  for (const b of books.sort((a, c) => nOf(a) - nOf(c))) {
    const pay = arr(b.pay).map((p) => ({ id: id('p'), amt: Number(p.amt) || 0, mode: MODES.includes(p.mode) ? p.mode : 'Cash', date: /^\d{4}-\d\d-\d\d$/.test(p.date || '') ? p.date : day(b) })).filter((p) => p.amt);
    const f = soft('book', b, { type: type(b.type), cid: cm[b.cid] || '', cost: Number(b.cost) || 0, amount: Number(b.amount) || 0, title: String(b.title || '').trim() || type(b.type), date: b.date || day(b), ...(b.sc != null ? { sc: Number(b.sc) || 0 } : {}) });
    if (!f.cid || MUST.book.some((m) => !own(f, m))) { out.skipped++; continue; }
    const d = day(b), m = /^SAW-(\d{4}-\d\d)-(\d{1,6})$/.exec(b.inv || '');
    let inv = m ? b.inv : nextInv(db, d);
    if (m) {
      // Two browsers may have issued the same bill number. Keep it recognisable and tell the master.
      for (let c = 66; db.book.some((x) => x.inv === inv) && c < 91; c++) inv = b.inv + '-' + String.fromCharCode(c);
      if (inv !== b.inv) out.inv.push(`${b.inv} → ${inv}`);
      db.seq.inv[m[1]] = Math.max(db.seq.inv[m[1]] || 0, +m[2]);
    } else while (db.book.some((x) => x.inv === inv)) inv = nextInv(db, d);
    const sent = Object.fromEntries(Object.entries(b.sent || {}).filter(([k, v]) => ['rem', 'ret', 'ty', 'bill'].includes(k) && /^\d{4}-\d\d-\d\d$/.test(v)));
    db.book.unshift({ id: id('b'), owner: owner(b), ...DEF.book, ...f, no: nextNo(db, d), inv, idate: d, sent, pay });
    out.book++;
  }
  const old = arr(src.log).filter((l) => !isNaN(new Date(l.t))).map((l) => ({ id: id('g'), t: new Date(l.t).toISOString(), u: String(l.u || '-').slice(0, 100), a: String(l.a || '').slice(0, 200), d: String(l.d || '').slice(0, 500) }));
  db.log = [...db.log, ...old].sort((a, b) => (a.t < b.t ? 1 : -1)).slice(0, MAX_LOG);
  if (src.co && Object.keys(CO0).every((k) => db.co[k] === CO0[k])) for (const k of Object.keys(CO0)) if (typeof src.co[k] === 'string') db.co[k] = src.co[k].slice(0, 300);
  db.imports.push(importId);
  addLog(db, u, 'Imported old browser data', `${out.cust} customers, ${out.book} bookings`, now);
  return out;
}

/* ---------- storage ---------- */
export async function mutate(store, now, fn) {
  for (let i = 0; i < 15; i++) {
    const cur = await store.get(KEY);
    if (!cur) no('Please sign in again.', 401);
    const before = JSON.stringify(cur.data), db = cur.data, res = fn(db);
    if (JSON.stringify(db) === before) return { db, res };
    const day = istDay(now);
    if (db.bday !== day) {
      await store.put('backup/' + day, JSON.parse(before));
      db.bday = day;
      const keys = (await store.list('backup/')).sort();
      for (const k of keys.slice(0, Math.max(0, keys.length - KEEP_BACKUPS))) await store.del(k);
    }
    db.v++;
    if (await store.set(KEY, db, cur.etag)) return { db, res };
    await new Promise((r) => setTimeout(r, 20 + Math.random() * 60 * (i + 1)));
  }
  no('The server is busy. Please try again.', 503);
}

async function open(store, master, now) {
  const cur = await store.get(KEY);
  if (cur) return cur.data;
  if (master.length < 8) no('First set CRM_MASTER_PASSWORD (at least 8 characters) in the Netlify site settings, then deploy again.', 503);
  const h = hash(master);
  await store.set(KEY, { v: 1, secret: randomBytes(32).toString('hex'), seq: { book: {}, inv: {} }, imports: [], bday: istDay(now), envHash: h, users: [{ id: 'u0', name: 'Master Admin', user: 'master', role: 'master', active: true, perms: PERMS, hash: h, pv: 0 }], cust: [], leads: [], book: [], tasks: [], log: [], co: { ...CO0 } }, null);
  return (await store.get(KEY)).data;
}

async function login(store, master, body, now) {
  let db = await open(store, master, now);
  const name = String(body.user || '').trim().toLowerCase().slice(0, 60), pass = String(body.pass || '').slice(0, 200);
  let u = db.users.find((x) => x.user === name);
  const fk = u && 'fail/' + u.id, f = u && ((await store.get(fk)) || {}).data;
  if (f && f.until > now) no('Too many wrong attempts. Please try again after 15 minutes.', 429);
  // Changing CRM_MASTER_PASSWORD in Netlify is the way back in when the master password is forgotten.
  const reset = u && boss(u) && master.length >= 8 && pass === master && !check(master, db.envHash);
  if (!reset && !check(pass, u && u.hash)) {
    if (u) { const n = ((f && f.until < now && f.until ? 0 : f && f.n) || 0) + 1; await store.put(fk, { n, until: n >= MAX_FAIL ? now + LOCK_MS : 0 }); }
    no('Wrong username or password.', 400);
  }
  if (!u.active) no('This login is inactive. Please contact the master admin.');
  if (f) await store.del(fk);
  const h = reset && hash(master);
  ({ db } = await mutate(store, now, (d) => {
    u = d.users.find((x) => x.user === name);
    if (!u) no('Wrong username or password.', 400);
    if (h) { u.hash = d.envHash = h; u.pv = (u.pv || 0) + 1; }
    u.last = new Date(now).toISOString();
    addLog(d, u, 'Signed in', '', now);
  }));
  return { db, u };
}

/* ---------- requests from the page ---------- */
export async function handle(req, store, master = '', now = Date.now()) {
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : '';
  const cookie = (v, age) => `crm=${v}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure}`;
  const send = (code, o, c) => new Response(JSON.stringify(o), { status: code, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...(c ? { 'set-cookie': c } : {}) } });
  let db, u;
  try {
    if (req.method !== 'POST' || !(req.headers.get('content-type') || '').startsWith('application/json')) no('Not allowed.', 405);
    const body = await req.json().catch(() => bad('request')) || {};
    if (body.op === 'login') {
      ({ db, u } = await login(store, master, body, now));
      return send(200, { state: view(db, u) }, cookie(token(db, u, now), DAYS * 86400));
    }
    const tok = (/(?:^|;\s*)crm=([^;]+)/.exec(req.headers.get('cookie') || '') || [])[1];
    const auth = (d) => session(d, tok, now) || no('Please sign in.', 401);
    if (body.op === 'logout') {
      if (tok) await mutate(store, now, (d) => addLog(d, auth(d), 'Signed out', '', now)).catch(() => {});
      return send(200, {}, cookie('', 0));
    }
    const cur = tok && (await store.get(KEY));
    if (!cur) no('Please sign in.', 401);
    db = cur.data; u = auth(db);
    if (body.op === 'get') return send(200, body.v === db.v ? { same: true } : { state: view(db, u) });
    if (body.op === 'save') {
      const ops = Array.isArray(body.ops) && body.ops.length <= 2000 ? body.ops : bad('request');
      for (const o of ops) if (o && o.k === 'users') {
        delete o.hash;
        if (boss(u) && o.f && o.f.pass) { goodPass(o.f.pass); o.hash = hash(o.f.pass); }
      }
      const r = await mutate(store, now, (d) => { const w = [], me = auth(d); for (const o of ops) apply(d, me, o, now, w); return w; });
      return send(200, { state: view(r.db, auth(r.db)), warn: [...new Set(r.res)] });
    }
    if (body.op === 'pw') {
      if (!check(body.cur, u.hash)) no('Current password is wrong.', 400);
      goodPass(body.nw);
      const h = hash(body.nw);
      const r = await mutate(store, now, (d) => { const me = auth(d); me.hash = h; me.pv = (me.pv || 0) + 1; addLog(d, me, 'Changed own password', '', now); return me; });
      return send(200, { state: view(r.db, r.res) }, cookie(token(r.db, r.res, now), DAYS * 86400));
    }
    if (body.op === 'import') {
      const r = await mutate(store, now, (d) => importOld(d, auth(d), JSON.parse(JSON.stringify(body.data || null)), body.id, now));
      return send(200, { state: view(r.db, auth(r.db)), report: r.res });
    }
    bad('request');
  } catch (e) {
    if (!(e instanceof Refuse)) { console.error(e); return send(500, { error: 'Server error. Please try again.' }); }
    // A refused save also returns the real data, so the page can drop the refused change.
    return send(e.code, { error: e.message, ...(e.code !== 401 && u && db ? { state: view(db, u) } : {}) });
  }
}
