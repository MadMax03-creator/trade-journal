// Run: node --test tests/calc.test.js   (made-up trades only)
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../calc.js');

const T = (o) => Object.assign({ pair: 'XAUUSD', direction: 'buy', entryTime: '2026-11-30T14:00', exitTime: '', pnl: 0 }, o);

test('week starts on Monday, also across month and year edges', () => {
  assert.equal(C.weekStart('2026-12-01'), '2026-11-30'); // Tue -> Mon
  assert.equal(C.weekStart('2026-11-30'), '2026-11-30'); // Mon stays
  assert.equal(C.weekStart('2026-12-06'), '2026-11-30'); // Sun -> previous Mon
  assert.equal(C.weekStart('2027-01-01'), '2026-12-28'); // across year
  assert.equal(C.addDays('2026-02-28', 1), '2026-03-01');
});

test('P&L counts on exit day; falls back to entry day', () => {
  assert.equal(C.tradeDay(T({ entryTime: '2026-11-30T23:30', exitTime: '2026-12-01T01:10' })), '2026-12-01');
  assert.equal(C.tradeDay(T({ entryTime: '2026-11-30T23:30' })), '2026-11-30');
});

test('estimatePnl: buy and sell, XAUUSD 100 oz per lot', () => {
  assert.equal(C.estimatePnl(T({ entryPrice: 2650.5, exitPrice: 2655.25, lots: 0.2 }), 100), 95);
  assert.equal(C.estimatePnl(T({ direction: 'sell', entryPrice: 2650.5, exitPrice: 2655.25, lots: 0.2 }), 100), -95);
  assert.equal(C.estimatePnl(T({ entryPrice: 2650, exitPrice: '', lots: 1 }), 100), null);
});

test('stats: win rate, profit factor, averages, drawdown, streaks', () => {
  const list = [
    T({ entryTime: '2026-11-02T10:00', pnl: 100, followedRules: 'yes' }),
    T({ entryTime: '2026-11-02T11:00', pnl: -50, followedRules: 'no' }),
    T({ entryTime: '2026-11-03T10:00', pnl: -30, followedRules: 'yes' }),
    T({ entryTime: '2026-11-04T10:00', pnl: 0 }),
    T({ entryTime: '2026-11-05T10:00', pnl: 200, followedRules: 'partial' }),
  ];
  const s = C.stats(list, 100);
  assert.equal(s.count, 5);
  assert.equal(s.net, 220);
  assert.equal(s.wins, 2); assert.equal(s.losses, 2); assert.equal(s.breakeven, 1);
  assert.equal(s.winRate, 0.5);                     // breakeven left out
  assert.equal(s.profitFactor, 300 / 80);
  assert.equal(s.avgWin, 150); assert.equal(s.avgLoss, -40);
  assert.equal(s.expectancy, 44);
  assert.equal(s.maxDrawdown, 80);                  // 100 -> 20
  assert.equal(s.maxLossStreak, 2); assert.equal(s.maxWinStreak, 1);
  assert.equal(s.ruleRate, 2 / 4);
  assert.equal(s.largestWin, 200); assert.equal(s.largestLoss, -50);
});

test('stats on empty list and all-win list', () => {
  const e = C.stats([], 100);
  assert.equal(e.net, 0); assert.equal(e.winRate, null); assert.equal(e.profitFactor, null); assert.equal(e.expectancy, null);
  assert.equal(C.stats([T({ pnl: 10 })], 100).profitFactor, Infinity);
});

test('floating point sums stay at cents', () => {
  const list = [T({ pnl: 0.1 }), T({ pnl: 0.2 })];
  assert.equal(C.stats(list, 100).net, 0.3);
  assert.equal(C.groupBy(list, C.tradeDay).get('2026-11-30').pnl, 0.3);
});

test('groupBy handles tags (one trade in several groups) and skips empty keys', () => {
  const list = [T({ conditions: ['Ranging', 'News event'], pnl: -20 }), T({ conditions: ['Ranging'], pnl: 50 }), T({ conditions: [], pnl: 5 })];
  const g = C.groupBy(list, (t) => t.conditions);
  assert.equal(g.get('Ranging').count, 2); assert.equal(g.get('Ranging').pnl, 30); assert.equal(g.get('Ranging').winRate, 0.5);
  assert.equal(g.get('News event').pnl, -20);
  assert.equal(g.size, 2);
});

test('inPeriod: week / month / 30d / year / all', () => {
  const today = '2026-12-01';
  const on = (d) => T({ entryTime: d + 'T10:00' });
  assert.ok(C.inPeriod(on('2026-11-30'), 'week', today));
  assert.ok(C.inPeriod(on('2026-12-06'), 'week', today));
  assert.ok(!C.inPeriod(on('2026-11-29'), 'week', today));
  assert.ok(!C.inPeriod(on('2026-11-30'), 'month', today));
  assert.ok(C.inPeriod(on('2026-11-02'), '30d', today));
  assert.ok(!C.inPeriod(on('2026-11-01'), '30d', today));
  assert.ok(!C.inPeriod(on('2025-12-01'), 'year', today));
  assert.ok(C.inPeriod(on('2020-01-01'), 'all', today));
  assert.ok(!C.inPeriod({ entryTime: '' }, 'all', today));
});

test('rMultiple uses stop-loss distance', () => {
  assert.equal(C.rMultiple(T({ entryPrice: 2650, stopLoss: 2645, lots: 0.1, pnl: 100 }), 100), 2); // risk $50
  assert.equal(C.rMultiple(T({ entryPrice: 2650, stopLoss: null, lots: 0.1, pnl: 100 }), 100), null);
  assert.equal(C.rMultiple(T({ entryPrice: 2650, stopLoss: 2650, lots: 0.1, pnl: 100 }), 100), null);
});

test('equity curve runs in close order', () => {
  const list = [T({ entryTime: '2026-11-03T10:00', pnl: -5 }), T({ entryTime: '2026-11-02T10:00', pnl: 10 })];
  assert.deepEqual(C.equityCurve(list).map((p) => p.equity), [10, 5]);
});

test('CSV escapes commas, quotes, new lines and formula starts', () => {
  const csv = C.toCsv([T({ notes: 'Good, "clean"\nentry', setup: '=HYPERLINK("x")', pnl: -12.5, conditions: ['Ranging', 'News event'] })]);
  const row = csv.split('\r\n').slice(1).join('\r\n');
  assert.ok(row.includes('"Good, ""clean""\nentry"'));
  assert.ok(row.includes(`"'=HYPERLINK(""x"")"`));
  assert.ok(row.includes(',-12.5,'));                 // numbers are not prefixed
  assert.ok(row.includes('Ranging; News event'));
});
