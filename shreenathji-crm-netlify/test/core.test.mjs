import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../netlify/lib/core.mjs';

const memory = () => {
  const m = new Map(); let n = 0;
  const tick = () => new Promise((r) => setTimeout(r, Math.random() * 4));
  return {
    m,
    async get(k) { await tick(); const e = m.get(k); return e ? { data: JSON.parse(e.d), etag: e.t } : null; },
    async set(k, d, etag) { await tick(); const e = m.get(k); if (etag ? !e || e.t !== etag : e) return false; m.set(k, { d: JSON.stringify(d), t: 't' + ++n }); return true; },
    async put(k, d) { m.set(k, { d: JSON.stringify(d), t: 't' + ++n }); },
    async list(p) { return [...m.keys()].filter((k) => k.startsWith(p)); },
    async del(k) { m.delete(k); },
  };
};
const MP = 'master-pass-1', T0 = Date.parse('2026-12-26T06:00:00Z');
const client = (store, now = T0, master = MP) => {
  let jar = '';
  const c = { now, async call(body) {
    const r = await handle(new Request('https://x.test/api', { method: 'POST', headers: { 'content-type': 'application/json', cookie: jar }, body: JSON.stringify(body) }), store, master, c.now);
    const s = r.headers.get('set-cookie'); if (s) { jar = s.split(';')[0]; c.cookie = s; }
    return { code: r.status, ...(await r.json()) };
  } };
  c.login = (user, pass) => c.call({ op: 'login', user, pass });
  c.save = (...ops) => c.call({ op: 'save', ops });
  return c;
};
const cust = (id, f = {}) => ({ t: 'set', k: 'cust', id, nw: true, f: { name: 'Asha ' + id, ...f } });
const book = (id, cid, f = {}, pay) => ({ t: 'set', k: 'book', id, nw: true, pay, f: { cid, type: 'Flight', title: 'AMD to DEL', date: '2027-01-05', cost: 1000, sc: 100, amount: 1100, ...f } });
const pay = (id, pid, amt) => ({ t: 'pay', id, p: { id: pid, amt, mode: 'UPI', date: '2026-12-26' } });
const partner = (id, user, f = {}) => ({ t: 'set', k: 'users', id, nw: true, f: { name: user, user, pass: 'partner-' + user, active: true, perms: ['dash', 'cust', 'book', 'pay', 'msg', 'tasks', 'leads'], svc: ['Flight', 'Hotel', 'Service Package'], ...f } });
const setup = async (...users) => {
  const store = memory(), m = client(store); await m.login('master', MP);
  if (users.length) assert.equal((await m.save(...users)).code, 200);
  return { store, m };
};

test('first login needs the Netlify password setting, and wrong passwords lock the login', async () => {
  const store = memory();
  assert.equal((await client(store, T0, '').login('master', '')).code, 503);
  const c = client(store);
  assert.equal((await c.login('master', 'master@123')).code, 400);
  assert.equal((await c.login('master', MP)).code, 200);
  assert.match(c.cookie, /HttpOnly; SameSite=Strict.*Secure/);
  for (let i = 0; i < 8; i++) await c.login('master', 'wrong');
  assert.equal((await c.login('master', MP)).code, 429);
  c.now += 16 * 6e4;
  assert.equal((await c.login('master', MP)).code, 200);
  assert.equal((await client(store, T0 + 2e6, 'new-master-pass').login('master', 'new-master-pass')).code, 200);
});

test('booking numbers continue over months, restart with the year, and are never reused', async () => {
  const { m } = await setup();
  await m.save(cust('c1'));
  const nos = async (...o) => (await m.save(...o)).state.book.map((b) => b.no);
  assert.deepEqual(await nos(book('b1', 'c1')), ['SAW-26-12-0001']);
  m.now = Date.parse('2026-12-31T18:29:00Z');
  assert.equal((await nos(book('b2', 'c1')))[0], 'SAW-26-12-0002');
  m.now = Date.parse('2026-12-31T18:31:00Z'); // already 1 January in India
  assert.equal((await nos(book('b3', 'c1')))[0], 'SAW-27-01-0001');
  m.now = Date.parse('2027-01-10T06:00:00Z'); await m.login('master', MP);
  await m.save({ t: 'del', k: 'book', id: 'b3' });
  m.now = Date.parse('2027-02-02T06:00:00Z'); await m.login('master', MP);
  const r = await m.save(book('b4', 'c1'));
  assert.equal(r.state.book[0].no, 'SAW-27-02-0002');
  assert.equal(r.state.book[0].inv, 'SAW-2027-02-001');
});

test('partners saving at the same moment lose nothing and get different numbers', async () => {
  const { store, m } = await setup(partner('u1', 'rutvik'), partner('u2', 'arpit'));
  await m.save(cust('c1', {}), { t: 'set', k: 'cust', id: 'c1', f: {}, owner: 'u1' });
  const a = client(store), b = client(store); await a.login('rutvik', 'partner-rutvik'); await b.login('arpit', 'partner-arpit');
  await a.save(cust('ca')); await b.save(cust('cb'));
  const r = await Promise.all([0, 1, 2, 3].flatMap((i) => [a.save(book('ba' + i, 'ca')), b.save(book('bb' + i, 'cb'))]));
  assert.ok(r.every((x) => x.code === 200));
  const s = (await m.call({ op: 'get' })).state;
  assert.equal(new Set(s.book.map((x) => x.no)).size, 8);
  assert.equal(new Set(s.book.map((x) => x.inv)).size, 8);
});

test('a save repeated after a lost connection does not double a booking or a payment', async () => {
  const { m } = await setup();
  const ops = [cust('c1'), book('b1', 'c1', {}, [{ id: 'p1', amt: 300, mode: 'Cash', date: '2026-12-26' }]), pay('b1', 'p2', 200)];
  await m.save(...ops);
  const b = (await m.save(...ops)).state.book;
  assert.equal(b.length, 1); assert.equal(b[0].no, 'SAW-26-12-0001'); assert.deepEqual(b[0].pay.map((p) => p.amt), [300, 200]);
  const r = await m.save(pay('b1', 'p3', 5000));
  assert.equal(r.state.book[0].pay[2].amt, 600); assert.equal(r.warn.length, 1);
});

test('partners see and change only what they are allowed to', async () => {
  const { store, m } = await setup(partner('u1', 'rutvik'), partner('u2', 'arpit', { perms: ['cust'] }));
  const a = client(store), b = client(store); await a.login('rutvik', 'partner-rutvik'); await b.login('arpit', 'partner-arpit');
  const s = (await a.save(cust('ca'), book('ba', 'ca'))).state;
  assert.equal(s.cust[0].by, undefined); assert.equal(s.users.length, 1); assert.deepEqual(s.log, []);
  assert.ok(!JSON.stringify(s).includes('hash'));
  const ms = (await m.call({ op: 'get' })).state;
  assert.equal(ms.cust[0].by, 'rutvik'); assert.equal(ms.book[0].by, 'rutvik'); assert.ok(!JSON.stringify(ms).includes('"hash"'));
  assert.equal((await b.call({ op: 'get' })).state.cust.length, 0);
  const denied = async (c, ...o) => assert.equal((await c.save(...o)).code, 403);
  await denied(b, { t: 'set', k: 'cust', id: 'ca', f: { name: 'X' } });
  await denied(b, pay('ba', 'p1', 10));
  await denied(b, { t: 'set', k: 'tasks', id: 't1', nw: true, f: { text: 'x', due: '2026-12-26' } });
  await denied(a, book('bv', 'ca', { type: 'Visa' }));
  await denied(a, { t: 'del', k: 'cust', id: 'ca' });
  await denied(a, { t: 'set', k: 'users', id: 'u1', f: { perms: ['del'] } });
  await denied(a, { t: 'co', f: { upi: 'thief@upi' } });
  assert.equal((await a.call({ op: 'import', id: 'i1', data: {} })).code, 403);
  assert.equal((await m.save({ t: 'set', k: 'users', id: 'u0', f: { active: false } })).code, 403);
  await m.save({ t: 'set', k: 'users', id: 'u1', f: { active: false } });
  assert.equal((await a.call({ op: 'get' })).code, 401);
});

test('bad values are refused and mobile is optional', async () => {
  const { m } = await setup();
  const r = await m.save(cust('c1', { wa: false, remark: 'Window seat' }), cust('c2'));
  assert.deepEqual(r.state.cust.map((c) => [c.wa, c.phone]), [[false, undefined], [false, undefined]]);
  for (const f of [{ type: 'Combo Plan' }, { date: '<b>' }, { cost: 'abc' }, { status: 'x' }, { cid: 'nope' }]) assert.equal((await m.save(book('b1', 'c1', f))).code, 400);
  assert.equal((await m.save({ t: 'set', k: 'constructor', id: 'c1', f: {} })).code, 400);
});

test('old browser data is imported once, without the demo records', async () => {
  const { m } = await setup();
  const data = {
    users: [{ id: 'u0', role: 'master', user: 'master' }, { id: 'u1', role: 'user', name: 'Rutvik Patel', user: 'rutvik', active: true, perms: ['book', 'cust'], svc: ['Combo Plan'] }],
    cust: [{ id: 'c1', owner: 'u1', name: 'Rajesh Patel', phone: '9825012345' }, { id: 'c1006', owner: 'u1', name: 'Real', phone: '9000000001', dob: 'junk' }],
    leads: [], tasks: [{ id: 't1', text: 'Collect balance from Rajesh Patel', due: '2026-12-27' }],
    book: [{ id: 'b1010', owner: 'u1', cid: 'c1006', type: 'Combo Plan', title: 'Dubai', date: '2027-01-02', idate: '2026-12-02', cost: 500, sc: 50, amount: 550, status: 'Confirmed', inv: 'SAW-2026-12-001', x: { hotel: 'Atlantis', vstat: 'Applied' }, pay: [{ amt: 100, mode: 'UPI', date: '2026-12-02' }] },
      { id: 'b1007', owner: 'u1', cid: 'c1006', type: 'Bus', title: 'Older', date: '2026-11-20', idate: '2026-11-15', cost: 10, amount: 12, status: 'Completed', inv: 'SAW-2026-11-001', pay: [] },
      { id: 'b1001', owner: 'u1', cid: 'c1', type: 'Flight', title: 'x', date: '2026-12-02', cost: 16900, amount: 18500, pay: [] }], log: [],
  };
  const r = await m.call({ op: 'import', id: 'i1', data });
  assert.equal(r.code, 200, r.error);
  assert.deepEqual(r.state.book.map((b) => [b.title, b.type, b.no, b.inv]), [['Dubai', 'Service Package', 'SAW-26-12-0002', 'SAW-2026-12-001'], ['Older', 'Bus', 'SAW-26-11-0001', 'SAW-2026-11-001']]);
  assert.equal(r.state.book[0].x.hotel, 'Atlantis');
  assert.deepEqual(r.state.cust.map((c) => [c.name, c.wa]), [['Real', true]]);
  assert.equal(r.report.demo, 3);
  const u = r.state.users.find((x) => x.user === 'rutvik');
  assert.deepEqual([u.haspw, u.svc], [false, ['Service Package']]);
  assert.equal((await m.call({ op: 'import', id: 'i1', data })).code, 400);
  assert.deepEqual((await m.call({ op: 'import', id: 'i2', data })).report.inv.length, 2);
  assert.equal((await m.save(book('bn', r.state.cust[0].id))).state.book[0].inv, 'SAW-2026-12-002');
});
