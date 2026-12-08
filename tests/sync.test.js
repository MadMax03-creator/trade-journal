// Run: node --test tests/calc.test.js tests/sync.test.js   (made-up trades only)
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../sync.js');

const NOW = '2026-12-08T12:00:00.000Z';
const t = (id, o) => Object.assign({ id, pair: 'XAUUSD', entryTime: '2026-12-01T10:00', pnl: 10 }, o);
const h = (x) => S.hash(x);
const row = (x, at, deleted = false) => ({ id: x.id, data: deleted ? {} : x, deleted, updated_at: at });
const ids = (list) => list.map((x) => x.id).sort();

test('first sync on the laptop: local trades are sent up', () => {
  const m = S.merge([t('a'), t('b')], {}, [], NOW);
  assert.deepEqual(ids(m.trades), ['a', 'b']);
  assert.deepEqual(m.push.map((r) => r.id).sort(), ['a', 'b']);
  assert.ok(m.push.every((r) => r.deleted === false && r.updated_at === NOW));
  assert.deepEqual(m.base, {});                                 // base only moves once the send works
  assert.deepEqual(Object.keys(m.pushBase).sort(), ['a', 'b']);
});

test('first sync on an empty phone: server trades come down, nothing is sent', () => {
  const a = t('a'), b = t('b');
  const m = S.merge([], {}, [row(a, '2026-12-08T10:00:00+00:00'), row(b, '2026-12-08T10:00:00+00:00')], NOW);
  assert.deepEqual(ids(m.trades), ['a', 'b']);
  assert.equal(m.push.length, 0);
  assert.equal(m.base.a.at, '2026-12-08T10:00:00+00:00');
});

test('nothing changed anywhere: nothing moves', () => {
  const a = t('a');
  const m = S.merge([a], { a: { h: h(a), at: '2026-12-08T10:00:00.000Z' } }, [row(a, '2026-12-08T10:00:00+00:00')], NOW); // same time, other format
  assert.deepEqual(ids(m.trades), ['a']);
  assert.equal(m.push.length, 0);
});

test('server sends keys in another order: not seen as a change', () => {
  const a = t('a', { setup: 'X', notes: 'n' });
  const shuffled = { pnl: 10, notes: 'n', id: 'a', setup: 'X', entryTime: '2026-12-01T10:00', pair: 'XAUUSD' };
  const m = S.merge([a], { a: { h: h(a), at: '2026-12-08T10:00:00Z' } }, [row(shuffled, '2026-12-08T10:00:00Z')], NOW);
  assert.equal(m.push.length, 0);
});

test('edited here only: the edit is sent up', () => {
  const old = t('a'), edited = t('a', { pnl: 25, updatedAt: '2026-12-08T11:00:00Z' });
  const m = S.merge([edited], { a: { h: h(old), at: '2026-12-08T10:00:00Z' } }, [row(old, '2026-12-08T10:00:00Z')], NOW);
  assert.equal(m.push.length, 1);
  assert.equal(m.push[0].data.pnl, 25);
  assert.equal(m.base.a.h, h(old));                             // old base kept until the send works
  assert.equal(m.pushBase.a.h, h(edited));
});

test('edited on the other device only: the edit comes down', () => {
  const old = t('a'), edited = t('a', { pnl: 99 });
  const m = S.merge([old], { a: { h: h(old), at: '2026-12-08T10:00:00Z' } }, [row(edited, '2026-12-08T11:00:00Z')], NOW);
  assert.equal(m.trades[0].pnl, 99);
  assert.equal(m.push.length, 0);
});

test('edited on both: the newer edit wins', () => {
  const old = t('a');
  const base = { a: { h: h(old), at: '2026-12-08T10:00:00Z' } };
  const there = row(t('a', { pnl: 50 }), '2026-12-08T11:00:00Z');
  const olderHere = S.merge([t('a', { pnl: 7, updatedAt: '2026-12-08T10:30:00Z' })], base, [there], NOW);
  assert.equal(olderHere.trades[0].pnl, 50);
  assert.equal(olderHere.push.length, 0);
  const newerHere = S.merge([t('a', { pnl: 7, updatedAt: '2026-12-08T11:30:00Z' })], base, [there], NOW);
  assert.equal(newerHere.trades[0].pnl, 7);
  assert.equal(newerHere.push.length, 1);
});

test('deleted here: a delete is sent up', () => {
  const a = t('a');
  const m = S.merge([], { a: { h: h(a), at: '2026-12-08T10:00:00Z' } }, [row(a, '2026-12-08T10:00:00Z')], NOW);
  assert.deepEqual(m.trades, []);
  assert.equal(m.push.length, 1);
  assert.equal(m.push[0].deleted, true);
  assert.deepEqual(m.push[0].data, {});
  assert.equal(m.pushBase.a, null);
});

test('deleted on the other device: removed here', () => {
  const a = t('a');
  const m = S.merge([a], { a: { h: h(a), at: '2026-12-08T10:00:00Z' } }, [row(a, '2026-12-08T11:00:00Z', true)], NOW);
  assert.deepEqual(m.trades, []);
  assert.equal(m.push.length, 0);
  assert.equal(m.base.a, undefined);
});

test('a delete this device never had: ignored', () => {
  const m = S.merge([t('b')], {}, [row(t('a'), '2026-12-08T11:00:00Z', true)], NOW);
  assert.deepEqual(ids(m.trades), ['b']);
  assert.deepEqual(m.push.map((r) => r.id), ['b']);
});

test('deleted here but edited there later: the edit wins and comes back', () => {
  const a = t('a');
  const m = S.merge([], { a: { h: h(a), at: '2026-12-08T10:00:00Z' } }, [row(t('a', { pnl: 5 }), '2026-12-08T13:00:00Z')], NOW);
  assert.equal(m.trades[0].pnl, 5);
  assert.equal(m.push.length, 0);
});

test('a server row always keeps its own id', () => {
  const m = S.merge([], {}, [{ id: 'a', data: { pair: 'EURUSD', pnl: 1, entryTime: '2026-12-01T10:00' }, deleted: false, updated_at: NOW }], NOW);
  assert.equal(m.trades[0].id, 'a');
});

test('applyPush: new base after a send that worked', () => {
  const base = { a: { h: 'x', at: '1' }, b: { h: 'y', at: '1' } };
  assert.deepEqual(S.applyPush(base, { a: { h: 'z', at: '2' }, b: null, c: { h: 'w', at: '2' } }), { a: { h: 'z', at: '2' }, c: { h: 'w', at: '2' } });
});

test('secret keys are refused; the public key is allowed', () => {
  const jwt = (role) => 'x.' + Buffer.from(JSON.stringify({ role })).toString('base64').replace(/=+$/, '') + '.y';
  assert.equal(S.isSecretKey('sb_secret_abc'), true);
  assert.equal(S.isSecretKey(jwt('service_role')), true);
  assert.equal(S.isSecretKey(jwt('anon')), false);
  assert.equal(S.isSecretKey('sb_publishable_abc'), false);
});
