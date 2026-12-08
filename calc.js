// Pure calculation helpers. No DOM here, so they can be tested with Node.
(function (root) {
  'use strict';

  const pad = (n) => String(n).padStart(2, '0');
  const toKey = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const parseKey = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (key, n) => { const d = parseKey(key); d.setDate(d.getDate() + n); return toKey(d); };
  const todayKey = () => toKey(new Date());

  // Monday of the week that contains `key`.
  const weekStart = (key) => { const d = parseKey(key); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return toKey(d); };
  const monthKey = (key) => key.slice(0, 7);

  const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
  const pnlOf = (t) => num(t.pnl) || 0;
  const round2 = (n) => Math.round(n * 100) / 100;

  // A trade's P&L counts on the day it was closed (exit), or the entry day if no exit time.
  const closeTime = (t) => t.exitTime || t.entryTime || '';
  const tradeDay = (t) => closeTime(t).slice(0, 10);
  const entryHour = (t) => (t.entryTime && t.entryTime.length >= 13 ? Number(t.entryTime.slice(11, 13)) : null);
  const dayOfWeek = (t) => (parseKey(tradeDay(t)).getDay() + 6) % 7; // 0 = Monday

  const sortByClose = (list) => list.slice().sort((a, b) => closeTime(a).localeCompare(closeTime(b)));

  // Price move x lots x contract size. Gold: 1 lot = 100 oz at most brokers (setting).
  function estimatePnl(t, contractSize) {
    const entry = num(t.entryPrice), exit = num(t.exitPrice), lots = num(t.lots);
    if (entry === null || exit === null || lots === null) return null;
    const dir = t.direction === 'sell' ? -1 : 1;
    return round2((exit - entry) * dir * lots * contractSize);
  }

  // Result in units of planned risk (needs stop loss).
  function rMultiple(t, contractSize) {
    const entry = num(t.entryPrice), sl = num(t.stopLoss), lots = num(t.lots), pnl = num(t.pnl);
    if (entry === null || sl === null || lots === null || pnl === null) return null;
    const risk = Math.abs(entry - sl) * lots * contractSize;
    return risk > 0 ? pnl / risk : null;
  }

  function inPeriod(t, period, today) {
    const day = tradeDay(t);
    if (!day) return false;
    switch (period) {
      case 'week': { const s = weekStart(today); return day >= s && day <= addDays(s, 6); }
      case 'month': return monthKey(day) === monthKey(today);
      case '30d': return day >= addDays(today, -29) && day <= today;
      case '90d': return day >= addDays(today, -89) && day <= today;
      case 'year': return day.slice(0, 4) === today.slice(0, 4);
      default: return true;
    }
  }

  // Group trades by a key. keyFn may return one key or an array (e.g. several tags).
  function groupBy(list, keyFn) {
    const map = new Map();
    for (const t of list) {
      const keys = [].concat(keyFn(t)).filter((k) => k !== undefined && k !== null && k !== '');
      for (const k of keys) {
        let g = map.get(k);
        if (!g) { g = { key: k, pnl: 0, count: 0, wins: 0, losses: 0 }; map.set(k, g); }
        const p = pnlOf(t);
        g.pnl = round2(g.pnl + p);
        g.count++;
        if (p > 0) g.wins++; else if (p < 0) g.losses++;
      }
    }
    for (const g of map.values()) g.winRate = g.wins + g.losses ? g.wins / (g.wins + g.losses) : null;
    return map;
  }

  function stats(list, contractSize) {
    const s = {
      count: list.length, net: 0, grossProfit: 0, grossLoss: 0, wins: 0, losses: 0, breakeven: 0,
      largestWin: 0, largestLoss: 0, maxWinStreak: 0, maxLossStreak: 0, maxDrawdown: 0,
      ruleYes: 0, ruleRated: 0, rCount: 0, rSum: 0,
    };
    let equity = 0, peak = 0, winRun = 0, lossRun = 0;
    for (const t of sortByClose(list)) {
      const p = pnlOf(t);
      equity += p;
      peak = Math.max(peak, equity);
      s.maxDrawdown = Math.max(s.maxDrawdown, peak - equity);
      if (p > 0) { s.wins++; s.grossProfit += p; s.largestWin = Math.max(s.largestWin, p); winRun++; lossRun = 0; }
      else if (p < 0) { s.losses++; s.grossLoss -= p; s.largestLoss = Math.min(s.largestLoss, p); lossRun++; winRun = 0; }
      else { s.breakeven++; winRun = 0; lossRun = 0; }
      s.maxWinStreak = Math.max(s.maxWinStreak, winRun);
      s.maxLossStreak = Math.max(s.maxLossStreak, lossRun);
      if (t.followedRules) { s.ruleRated++; if (t.followedRules === 'yes') s.ruleYes++; }
      const r = rMultiple(t, contractSize);
      if (r !== null) { s.rCount++; s.rSum += r; }
    }
    s.net = round2(equity);
    s.grossProfit = round2(s.grossProfit);
    s.grossLoss = round2(s.grossLoss);
    s.maxDrawdown = round2(s.maxDrawdown);
    const decided = s.wins + s.losses; // breakeven trades are left out of win rate
    s.winRate = decided ? s.wins / decided : null;
    s.profitFactor = s.grossLoss ? s.grossProfit / s.grossLoss : (s.grossProfit ? Infinity : null);
    s.avgWin = s.wins ? s.grossProfit / s.wins : null;
    s.avgLoss = s.losses ? -s.grossLoss / s.losses : null;
    s.expectancy = s.count ? s.net / s.count : null;
    s.ruleRate = s.ruleRated ? s.ruleYes / s.ruleRated : null;
    s.avgR = s.rCount ? s.rSum / s.rCount : null;
    return s;
  }

  // Running total after each trade, in close order.
  function equityCurve(list) {
    let eq = 0;
    return sortByClose(list).map((t) => { eq = round2(eq + pnlOf(t)); return { time: closeTime(t), equity: eq }; });
  }

  function toCsv(list) {
    const cols = ['entryTime', 'exitTime', 'pair', 'direction', 'lots', 'entryPrice', 'exitPrice', 'stopLoss', 'takeProfit',
      'pnl', 'setup', 'session', 'conditions', 'followedRules', 'mistakes', 'emotion', 'rating', 'notes', 'link'];
    const cell = (v) => {
      let s = Array.isArray(v) ? v.join('; ') : v === undefined || v === null ? '' : String(v);
      if (typeof v === 'string' && /^[=+\-@]/.test(s)) s = "'" + s; // stop Excel running text as a formula
      return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    return [cols.join(',')].concat(sortByClose(list).map((t) => cols.map((c) => cell(t[c])).join(','))).join('\r\n');
  }

  const TJ = {
    toKey, parseKey, addDays, todayKey, weekStart, monthKey, num, round2, tradeDay, closeTime, entryHour, dayOfWeek,
    sortByClose, estimatePnl, rMultiple, inPeriod, groupBy, stats, equityCurve, toCsv,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = TJ; else root.TJ = TJ;
})(typeof window !== 'undefined' ? window : globalThis);
