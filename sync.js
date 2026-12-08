// Phone <-> laptop sync rules. No DOM and no network here, so they can be tested with Node.
// The browser side (sign in, fetch, send) is in app.js.
(function (root) {
  'use strict';

  // Same trade -> same text, whatever order the keys come in (the database re-orders them).
  const hash = (t) => JSON.stringify(t, Object.keys(t).sort());
  const ms = (s) => { const n = Date.parse(s); return Number.isFinite(n) ? n : 0; };

  // local:  trades on this device now (sample trades left out by the caller).
  // base:   { id: { h, at } } = each trade as it was at the last sync, and the server time it had then.
  // remote: server rows { id, data, deleted, updated_at }.
  // Returns trades to keep here, rows to send, the base to keep now, and base changes to add once the send works.
  function merge(local, base, remote, nowIso) {
    const L = new Map(local.map((t) => [t.id, t]));
    const R = new Map(remote.map((r) => [r.id, r]));
    const ids = new Set([...L.keys(), ...Object.keys(base), ...R.keys()]);
    const trades = [], push = [], nextBase = {}, pushBase = {};
    for (const id of ids) {
      const l = L.get(id), b = base[id], r = R.get(id);
      const changedHere = l ? !b || b.h !== hash(l) : !!b;
      const changedThere = !!r && (!b || ms(r.updated_at) !== ms(b.at));
      // Both changed: the newer one wins. A delete here counts as made now.
      const takeRemote = changedThere && (!changedHere || ms(r.updated_at) >= ms(l ? l.updatedAt || l.createdAt : nowIso));
      if (takeRemote) {
        if (r.deleted) continue;
        const t = Object.assign({}, r.data, { id });
        trades.push(t);
        nextBase[id] = { h: hash(t), at: r.updated_at };
      } else if (changedHere) {
        if (b) nextBase[id] = b; // keep the old base until the send works
        if (l) {
          trades.push(l);
          push.push({ id, data: l, deleted: false, updated_at: nowIso });
          pushBase[id] = { h: hash(l), at: nowIso };
        } else {
          push.push({ id, data: {}, deleted: true, updated_at: nowIso });
          pushBase[id] = null;
        }
      } else if (l) {
        trades.push(l);
        nextBase[id] = b;
      }
    }
    return { trades, push, base: nextBase, pushBase };
  }

  function applyPush(base, pushBase) {
    const out = Object.assign({}, base);
    for (const [id, v] of Object.entries(pushBase)) { if (v) out[id] = v; else delete out[id]; }
    return out;
  }

  // The secret / service_role key must never be in the website. Old keys are JWTs with a role inside.
  function isSecretKey(k) {
    if (/^sb_secret_/.test(k)) return true;
    try {
      const part = k.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      const text = typeof atob === 'function' ? atob(part) : Buffer.from(part, 'base64').toString();
      return JSON.parse(text).role === 'service_role';
    } catch (e) { return false; }
  }

  const TJSync = { hash, merge, applyPush, isSecretKey };
  if (typeof module !== 'undefined' && module.exports) module.exports = TJSync; else root.TJSync = TJSync;
})(typeof window !== 'undefined' ? window : globalThis);
