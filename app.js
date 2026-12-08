(() => {
  'use strict';
  const C = window.TJ;
  const TRADES_KEY = 'tj.trades.v1';
  const SETTINGS_KEY = 'tj.settings.v1';
  const VIEWS = ['dashboard', 'calendar', 'trades', 'analytics', 'settings'];
  const CONDITIONS = ['Trending up', 'Trending down', 'Ranging', 'Choppy', 'High volatility', 'Low volatility', 'News event', 'Breakout', 'Reversal'];
  const MISTAKES = ['Early entry', 'Late entry', 'No stop loss', 'Moved stop loss', 'Oversized', 'Overtraded', 'Revenge trade', 'FOMO', 'Exited too early', 'Held too long', 'Ignored plan'];
  const COMMON_PAIRS = ['XAUUSD', 'XAGUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'BTCUSD', 'NAS100', 'US30'];
  const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const RULE_LABEL = { yes: 'Followed rules', partial: 'Partly followed', no: 'Broke rules' };

  // ---------- storage (browser only; wrapped because private mode can block it) ----------
  function load(key, fallback) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
  }
  function store(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (e) { toast('Could not save: browser storage is blocked or full. Export a backup now.'); return false; }
  }

  let trades = load(TRADES_KEY, []);
  if (!Array.isArray(trades)) trades = [];
  const settings = Object.assign({ contractSize: 100, defaultPair: 'XAUUSD', theme: 'auto' }, load(SETTINGS_KEY, {}));
  const ui = { view: 'dashboard', period: { dash: '30d', trades: 'all', ana: 'all' }, calMode: 'week', calAnchor: C.todayKey(), grp: 'day', editingId: null, dayKey: null };
  const charts = {};

  // ---------- small helpers ----------
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
  const sign = (n) => (n > 0 ? '+' : n < 0 ? '−' : '');
  const money = (n) => (n === null || n === undefined ? '—' : sign(n) + usd.format(Math.abs(n)));
  const moneyShort = (n) => {
    const a = Math.abs(n);
    const s = a >= 1000 ? '$' + (a / 1000).toFixed(a >= 10000 ? 0 : 1) + 'k' : '$' + (a >= 100 ? a.toFixed(0) : a.toFixed(a % 1 ? 2 : 0));
    return sign(n) + s;
  };
  // Short form for the month grid (cells are ~42px on a phone): cents under $100, whole dollars to $999, then k / M.
  const moneyTiny = (n) => {
    const a = Math.abs(n);
    const s = a >= 1e6 ? (a / 1e6).toFixed(1) + 'M' : a >= 1e4 ? Math.round(a / 1000) + 'k' : a >= 1000 ? (a / 1000).toFixed(1) + 'k' : a >= 100 ? String(Math.round(a)) : a.toFixed(2);
    return sign(n) + '$' + s;
  };
  const cls = (n) => (n > 0 ? 'pos' : n < 0 ? 'neg' : '');
  const pct = (v) => (v === null || v === undefined ? '—' : Math.round(v * 100) + '%');
  const dShort = (key) => { const d = C.parseKey(key); return d.getDate() + ' ' + MONTHS[d.getMonth()]; };
  const dLong = (key) => { const d = C.parseKey(key); return DOW[(d.getDay() + 6) % 7] + ', ' + d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear(); };
  const dt = (s) => (s ? dShort(s.slice(0, 10)) + ' ' + s.slice(11, 16) : '');
  const nowLocal = () => { const d = new Date(); return C.toKey(d) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const newId = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const byPeriod = (scope) => { const today = C.todayKey(); return trades.filter((t) => C.inPeriod(t, ui.period[scope], today)); };
  const newestFirst = (list) => C.sortByClose(list).reverse();

  let toastTimer;
  function toast(msg) {
    const el = $('#toast'); el.textContent = msg; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
  }
  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function saveTrades() { store(TRADES_KEY, trades); refreshDatalists(); render(); queueSync(); }

  // ---------- theme ----------
  function applyTheme() {
    const r = document.documentElement;
    if (settings.theme === 'auto') r.removeAttribute('data-theme'); else r.setAttribute('data-theme', settings.theme);
    $('meta[name="theme-color"]').content = cssVar('--surface') || '#191919';
  }

  // ---------- routing ----------
  function setView(v) {
    if (!VIEWS.includes(v)) v = 'dashboard';
    ui.view = v;
    $$('.view').forEach((s) => { s.hidden = s.id !== 'view-' + v; });
    $$('.nav a').forEach((a) => a.classList.toggle('on', a.dataset.view === v));
    render();
  }
  function render() {
    ({ dashboard: renderDashboard, calendar: renderCalendar, trades: renderTrades, analytics: renderAnalytics, settings: renderSettings })[ui.view]();
  }

  // ---------- KPI tiles ----------
  function kpis(list, extended) {
    const s = C.stats(list, settings.contractSize);
    const days = [...C.groupBy(list, C.tradeDay).values()];
    const best = days.reduce((m, g) => (!m || g.pnl > m.pnl ? g : m), null);
    const worst = days.reduce((m, g) => (!m || g.pnl < m.pnl ? g : m), null);
    const greenDays = days.filter((g) => g.pnl > 0).length;
    const pf = s.profitFactor === null ? '—' : s.profitFactor === Infinity ? '∞' : s.profitFactor.toFixed(2);
    const tile = (k, v, sub, c = '', hero = false) => `<div class="kpi${hero ? ' hero' : ''}"><div class="k">${k}</div><div class="v ${c}">${v}</div><div class="s">${sub}</div></div>`;
    const tiles = [
      tile('Net P&amp;L', money(s.net), `${s.count} trade${s.count === 1 ? '' : 's'}`, cls(s.net), true),
      tile('Win rate', pct(s.winRate), `${s.wins} won · ${s.losses} lost${s.breakeven ? ` · ${s.breakeven} even` : ''}`),
      tile('Profit factor', pf, 'money won ÷ money lost'),
      tile('Avg win / avg loss', money(s.avgWin), `avg loss ${money(s.avgLoss)}`, 'pos'),
      tile('Per trade (expectancy)', money(s.expectancy), 'average result of one trade', cls(s.expectancy)),
      tile('Max drawdown', s.maxDrawdown ? money(-s.maxDrawdown) : '$0.00', 'biggest drop from a high', s.maxDrawdown ? 'neg' : ''),
      tile('Winning days', days.length ? `${greenDays} of ${days.length}` : '—', days.length ? `${pct(greenDays / days.length)} of trading days` : 'no trading days'),
      tile('Followed rules', pct(s.ruleRate), s.ruleRated ? `${s.ruleYes} of ${s.ruleRated} rated trades` : 'not rated yet'),
    ];
    if (extended) {
      tiles.push(
        tile('Largest win', money(s.largestWin || null), 'single trade', 'pos'),
        tile('Largest loss', money(s.largestLoss || null), 'single trade', 'neg'),
        tile('Best day', best ? money(best.pnl) : '—', best ? dShort(best.key) : '', best ? cls(best.pnl) : ''),
        tile('Worst day', worst ? money(worst.pnl) : '—', worst ? dShort(worst.key) : '', worst ? cls(worst.pnl) : ''),
        tile('Longest streak', `${s.maxWinStreak}W / ${s.maxLossStreak}L`, 'wins / losses in a row'),
        tile('Avg R-multiple', s.avgR === null ? '—' : (s.avgR > 0 ? '+' : '') + s.avgR.toFixed(2) + 'R', s.rCount ? `${s.rCount} trades with a stop loss` : 'add stop loss to see this', cls(s.avgR)),
        tile('Gross profit', money(s.grossProfit), 'all winning trades', 'pos'),
        tile('Gross loss', money(-s.grossLoss), 'all losing trades', s.grossLoss ? 'neg' : ''),
      );
    }
    return tiles.join('');
  }

  // ---------- charts ----------
  function chartNote(box, text) { const n = document.createElement('div'); n.className = 'chart-note'; n.textContent = text; box.appendChild(n); }
  function drawChart(id, config, emptyText) {
    const canvas = document.getElementById(id);
    if (charts[id]) { charts[id].destroy(); delete charts[id]; }
    const box = canvas.parentElement;
    const old = box.querySelector('.chart-note'); if (old) old.remove();
    if (!window.Chart) { canvas.hidden = true; chartNote(box, 'Charts could not load. They need an internet connection the first time.'); return; }
    if (!config) { canvas.hidden = true; chartNote(box, emptyText || 'No trades in this period.'); return; }
    canvas.hidden = false;
    charts[id] = new Chart(canvas, config);
  }
  function baseOptions(tooltipCallbacks) {
    const t2 = cssVar('--text-2'), grid = cssVar('--grid');
    return {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: 'index', intersect: false },
      plugins: { legend: { display: false }, tooltip: { displayColors: false, callbacks: tooltipCallbacks } },
      scales: {
        x: { grid: { display: false }, border: { color: grid }, ticks: { color: t2, maxRotation: 0, autoSkip: true, autoSkipPadding: 10 } },
        y: { border: { display: false }, ticks: { color: t2, callback: (v) => moneyShort(v), maxTicksLimit: 6 },
          grid: { color: (c) => (c.tick && c.tick.value === 0 ? t2 : grid) } },
      },
    };
  }
  function pnlBars(labels, values, titles, extra) {
    if (!values.length) return null;
    const pos = cssVar('--pos'), neg = cssVar('--neg');
    return {
      type: 'bar',
      data: { labels, datasets: [{ data: values, backgroundColor: values.map((v) => (v >= 0 ? pos : neg)), borderRadius: 4, maxBarThickness: 32, minBarLength: 2 }] },
      options: baseOptions({
        title: (items) => (titles ? titles[items[0].dataIndex] : items[0].label),
        label: (i) => money(i.raw),
        afterLabel: extra ? (i) => extra[i.dataIndex] : undefined,
      }),
    };
  }
  function equityChart(list) {
    const pts = C.equityCurve(list);
    if (!pts.length) return null;
    const cfg = {
      type: 'line',
      data: {
        labels: ['Start'].concat(pts.map((p) => dShort(p.time.slice(0, 10)))),
        datasets: [{ data: [0].concat(pts.map((p) => p.equity)), borderColor: cssVar('--accent'), borderWidth: 2, pointRadius: 0, pointHoverRadius: 4, pointHitRadius: 12, tension: 0 }],
      },
      options: baseOptions({
        title: (items) => (items[0].dataIndex === 0 ? 'Start of period' : 'After trade ' + items[0].dataIndex + ' · ' + dt(pts[items[0].dataIndex - 1].time)),
        label: (i) => 'Running total ' + money(i.raw),
      }),
    };
    return cfg;
  }
  function groupedSeries(list, grp) {
    const keyFn = grp === 'week' ? (t) => C.weekStart(C.tradeDay(t)) : grp === 'month' ? (t) => C.monthKey(C.tradeDay(t)) : C.tradeDay;
    const groups = [...C.groupBy(list, keyFn).values()].sort((a, b) => a.key.localeCompare(b.key));
    const label = (k) => (grp === 'month' ? MONTHS[Number(k.slice(5, 7)) - 1] + ' ' + k.slice(2, 4) : dShort(k));
    const title = (k) => (grp === 'month' ? MONTHS[Number(k.slice(5, 7)) - 1] + ' ' + k.slice(0, 4) : grp === 'week' ? 'Week of ' + dLong(k) : dLong(k));
    return { groups, labels: groups.map((g) => label(g.key)), titles: groups.map((g) => title(g.key)) };
  }
  const groupExtra = (g) => `${g.count} trade${g.count === 1 ? '' : 's'} · ${pct(g.winRate)} win rate`;

  // ---------- trade rows ----------
  function tradeRow(t) {
    const p = C.num(t.pnl) || 0;
    const dir = t.direction === 'sell' ? 'sell' : 'buy';
    const sameDay = t.exitTime && t.exitTime.slice(0, 10) === t.entryTime.slice(0, 10);
    const when = dt(t.entryTime) + (t.exitTime ? ' → ' + (sameDay ? t.exitTime.slice(11, 16) : dt(t.exitTime)) : '');
    const prices = t.entryPrice !== null && t.entryPrice !== undefined ? `${t.entryPrice}${t.exitPrice !== null && t.exitPrice !== undefined ? ' → ' + t.exitPrice : ''}` : '';
    const parts = [when, t.lots ? t.lots + ' lot' : '', prices].filter(Boolean).map(esc).join(' · ');
    const setup = t.setup ? `<span class="setup" title="${esc(t.setup)}">${esc(t.setup)}</span>` : '';
    const rule = t.followedRules ? `<span class="badge r-${esc(t.followedRules)}">${t.followedRules === 'yes' ? '✓ rules' : t.followedRules === 'no' ? '✗ rules' : '~ rules'}</span>` : '';
    return `<button class="trade" data-id="${esc(t.id)}"><span class="t1">${esc(t.pair)} <span class="badge ${dir}">${dir}</span>${rule}${t.sample ? '<span class="badge">sample</span>' : ''}</span>` +
      `<span class="t2"><span class="meta">${parts}</span>${setup}</span><span class="pnl ${cls(p)}">${money(p)}</span></button>`;
  }

  // ---------- calendar pieces ----------
  function dayCell(key, g, mode, outside) {
    const today = key === C.todayKey() ? ' today' : '';
    const state = g ? (g.pnl > 0 ? ' pos' : g.pnl < 0 ? ' neg' : ' flat') : '';
    const d = C.parseKey(key);
    const name = mode === 'month' ? d.getDate() : `<b>${DOW[(d.getDay() + 6) % 7]}</b> ${dShort(key)}`;
    const pnl = g ? (mode === 'month' ? moneyTiny(g.pnl) : money(g.pnl)) : '';
    const trades = g ? `${g.count} trade${g.count === 1 ? '' : 's'}` : '';
    const count = g && mode === 'week' ? `${trades} · ${pct(g.winRate)} won` : trades;
    const aria = `${dLong(key)}: ${g ? money(g.pnl) + ', ' + trades : 'no trades'}`;
    return `<button class="day${state}${g ? '' : ' none'}${today}${outside ? ' out' : ''}" data-day="${key}" aria-label="${esc(aria)}"><span class="dn">${name}</span>` +
      `<span class="dp ${g ? cls(g.pnl) : ''}">${pnl}</span><span class="dc">${count}</span></button>`;
  }
  function weekGrid(startKey, dayMap) {
    let html = '<div class="week-grid">';
    for (let i = 0; i < 7; i++) { const k = C.addDays(startKey, i); html += dayCell(k, dayMap.get(k), 'week'); }
    return html + '</div>';
  }
  function rangeSummary(list) {
    const s = C.stats(list, settings.contractSize);
    const days = [...C.groupBy(list, C.tradeDay).values()];
    const green = days.filter((g) => g.pnl > 0).length;
    return `<span>Net <b class="${cls(s.net)}">${money(s.net)}</b></span><span><b>${s.count}</b> trade${s.count === 1 ? '' : 's'}</span>` +
      `<span>Win rate <b>${pct(s.winRate)}</b></span><span>Green days <b>${green} of ${days.length}</b></span>` +
      `<span>Rules followed <b>${pct(s.ruleRate)}</b></span>`;
  }
  const inRange = (from, to) => trades.filter((t) => { const d = C.tradeDay(t); return d >= from && d <= to; });

  // ---------- views ----------
  function renderDashboard() {
    const list = byPeriod('dash');
    $('#dash-empty').hidden = trades.length > 0;
    $('#dash-kpis').innerHTML = kpis(list, false);
    const start = C.weekStart(C.todayKey());
    $('#dash-week').innerHTML = `<div class="cal-summary">${rangeSummary(inRange(start, C.addDays(start, 6)))}</div>` + weekGrid(start, C.groupBy(trades, C.tradeDay));
    drawChart('ch-equity', equityChart(list));
    const s = groupedSeries(list, 'day');
    drawChart('ch-daily', pnlBars(s.labels, s.groups.map((g) => g.pnl), s.titles, s.groups.map(groupExtra)));
    const recent = newestFirst(trades).slice(0, 5);
    $('#dash-recent').innerHTML = recent.length ? recent.map(tradeRow).join('') : '<p class="muted">No trades yet.</p>';
  }

  function renderCalendar() {
    $$('[data-cal]').forEach((b) => b.classList.toggle('on', b.dataset.cal === ui.calMode));
    const dayMap = C.groupBy(trades, C.tradeDay);
    if (ui.calMode === 'week') {
      const start = C.weekStart(ui.calAnchor), end = C.addDays(start, 6);
      $('#cal-title').textContent = `${dShort(start)} – ${dShort(end)} ${end.slice(0, 4)}`;
      $('#cal-summary').innerHTML = rangeSummary(inRange(start, end));
      $('#cal-body').innerHTML = weekGrid(start, dayMap);
      return;
    }
    const month = ui.calAnchor.slice(0, 7);
    const first = month + '-01';
    const d = C.parseKey(first);
    const last = C.toKey(new Date(d.getFullYear(), d.getMonth() + 1, 0));
    $('#cal-title').textContent = MONTHS[d.getMonth()] + ' ' + d.getFullYear();
    $('#cal-summary').innerHTML = rangeSummary(inRange(first, last));
    let html = '<div class="month-grid">' + DOW.map((n) => `<div class="hd">${n}</div>`).join('') + '<div class="hd wkh">Week</div>';
    for (let w = C.weekStart(first); w <= last; w = C.addDays(w, 7)) {
      let wkPnl = 0, wkCount = 0;
      for (let i = 0; i < 7; i++) {
        const k = C.addDays(w, i), g = dayMap.get(k);
        if (g) { wkPnl += g.pnl; wkCount += g.count; }
        html += dayCell(k, g, 'month', k.slice(0, 7) !== month);
      }
      html += wkCount
        ? `<div class="wk"><span class="wl">Week</span><b class="${cls(wkPnl)}">${moneyTiny(C.round2(wkPnl))}</b><span class="muted">${wkCount} trade${wkCount === 1 ? '' : 's'}</span></div>`
        : '<div class="wk" aria-label="No trades this week"></div>';
    }
    $('#cal-body').innerHTML = html + '</div>';
  }

  function renderTrades() {
    const q = $('#f-search').value.trim().toLowerCase();
    const res = $('#f-result').value, rules = $('#f-rules').value;
    const all = byPeriod('trades');
    const list = newestFirst(all).filter((t) => {
      const p = C.num(t.pnl) || 0;
      if (res === 'win' && !(p > 0)) return false;
      if (res === 'loss' && !(p < 0)) return false;
      if (res === 'be' && p !== 0) return false;
      if (rules && t.followedRules !== rules) return false;
      if (q) {
        const hay = [t.pair, t.setup, t.notes, t.emotion, t.session, (t.conditions || []).join(' '), (t.mistakes || []).join(' ')].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const net = C.round2(list.reduce((a, t) => a + (C.num(t.pnl) || 0), 0));
    $('#trades-count').innerHTML = `Showing ${list.length} of ${all.length} · net <b class="${cls(net)}">${money(net)}</b>`;
    $('#trades-list').innerHTML = list.length ? list.map(tradeRow).join('') : `<p class="muted">${trades.length ? 'No trades match these filters.' : 'No trades yet. Tap + Add trade.'}</p>`;
  }

  function breakdownTable(title, list, keyFn, note) {
    const groups = [...C.groupBy(list, keyFn).values()].sort((a, b) => b.pnl - a.pnl);
    if (!groups.length) return `<div class="card"><h2>${title}</h2><p class="muted small">Nothing logged for this yet.</p></div>`;
    const max = Math.max(...groups.map((g) => Math.abs(g.pnl))) || 1;
    const rows = groups.map((g) => `<tr><td>${esc(g.key)}</td><td class="n">${g.count}</td><td class="n">${pct(g.winRate)}</td>` +
      `<td class="n bar-cell"><span class="${cls(g.pnl)}">${money(g.pnl)}</span><div class="bar ${g.pnl < 0 ? 'neg' : 'pos'}" style="width:${Math.max(2, (Math.abs(g.pnl) / max) * 100)}%;margin-left:auto"></div></td></tr>`).join('');
    return `<div class="card"><h2>${title}</h2><div class="table-scroll"><table><thead><tr><th></th><th class="n">Trades</th><th class="n">Win %</th><th class="n">Net P&amp;L</th></tr></thead><tbody>${rows}</tbody></table></div>${note ? `<p class="muted small">${note}</p>` : ''}</div>`;
  }

  function renderAnalytics() {
    const list = byPeriod('ana');
    $('#ana-kpis').innerHTML = kpis(list, true);
    $$('[data-grp]').forEach((b) => b.classList.toggle('on', b.dataset.grp === ui.grp));

    const s = groupedSeries(list, ui.grp);
    drawChart('ch-period', pnlBars(s.labels, s.groups.map((g) => g.pnl), s.titles, s.groups.map(groupExtra)));
    $('#tbl-period').innerHTML = s.groups.length
      ? `<div class="table-scroll"><table><thead><tr><th>Period</th><th class="n">Trades</th><th class="n">Win %</th><th class="n">Net P&amp;L</th></tr></thead><tbody>` +
        s.groups.slice().reverse().map((g, i) => `<tr><td>${esc(s.titles[s.groups.length - 1 - i])}</td><td class="n">${g.count}</td><td class="n">${pct(g.winRate)}</td><td class="n ${cls(g.pnl)}">${money(g.pnl)}</td></tr>`).join('') +
        '</tbody></table></div>'
      : '<p class="muted small">No trades in this period.</p>';

    // Day of week: Mon–Fri always; weekend only if traded.
    const dow = C.groupBy(list, C.dayOfWeek);
    const dowIdx = [0, 1, 2, 3, 4].concat([5, 6].filter((i) => dow.has(i)));
    drawChart('ch-dow', list.length ? pnlBars(dowIdx.map((i) => DOW[i]), dowIdx.map((i) => (dow.get(i) || { pnl: 0 }).pnl), null,
      dowIdx.map((i) => (dow.get(i) ? groupExtra(dow.get(i)) : 'no trades'))) : null);

    const hours = C.groupBy(list, C.entryHour);
    const hKeys = [...hours.keys()].sort((a, b) => a - b);
    const hRange = hKeys.length ? Array.from({ length: hKeys[hKeys.length - 1] - hKeys[0] + 1 }, (_, i) => hKeys[0] + i) : [];
    drawChart('ch-hour', pnlBars(hRange.map((h) => pad(h) + ':00'), hRange.map((h) => (hours.get(h) || { pnl: 0 }).pnl),
      hRange.map((h) => `Entries ${pad(h)}:00–${pad(h)}:59`), hRange.map((h) => (hours.get(h) ? groupExtra(hours.get(h)) : 'no trades'))));

    const multi = 'A trade with several tags counts once under each tag.';
    $('#ana-breakdowns').innerHTML = [
      breakdownTable('Rules followed vs broken', list, (t) => RULE_LABEL[t.followedRules] || 'Not rated'),
      breakdownTable('By setup / strategy', list, (t) => t.setup || '(no setup)'),
      breakdownTable('By session', list, (t) => t.session || '(not set)'),
      breakdownTable('By market condition', list, (t) => (t.conditions && t.conditions.length ? t.conditions : '(none)'), multi),
      breakdownTable('Cost of mistakes', list, (t) => (t.mistakes && t.mistakes.length ? t.mistakes : 'No mistake tagged'), multi),
      breakdownTable('By emotion', list, (t) => t.emotion || '(not set)'),
      breakdownTable('Buy vs sell', list, (t) => (t.direction === 'sell' ? 'Sell / short' : 'Buy / long')),
      breakdownTable('By pair', list, (t) => t.pair),
    ].join('');
  }

  function renderSettings() {
    $('#s-pair').value = settings.defaultPair;
    $('#s-contract').value = settings.contractSize;
    $('#s-theme').value = settings.theme;
    const samples = trades.filter((t) => t.sample).length;
    paintSync();
    $('#s-count').textContent = `${trades.length} trades on this device${samples ? ` (${samples} are sample trades)` : ''}.`;
    const setups = [...C.groupBy(trades, (t) => t.setup).values()].sort((a, b) => b.count - a.count);
    $('#s-setups').innerHTML = setups.length
      ? setups.map((g) => `<li><span class="nm">${esc(g.key)}</span><span class="muted small">${g.count} trade${g.count === 1 ? '' : 's'}</span><button class="btn ghost small" data-rm-setup="${esc(g.key)}" aria-label="Remove ${esc(g.key)}">✕</button></li>`).join('')
      : '<li class="muted small">No strategies yet. They appear here after you save a trade with a setup.</li>';
  }

  // ---------- trade form ----------
  const dlg = $('#trade-dialog');
  const form = $('#trade-form');

  function buildChips() {
    $$('[data-chips]').forEach((box) => {
      const name = box.dataset.chips;
      const items = name === 'conditions' ? CONDITIONS : MISTAKES;
      box.innerHTML = items.map((v) => `<label><input type="checkbox" name="${name}" value="${esc(v)}"><span>${esc(v)}</span></label>`).join('');
    });
  }
  function paintStars() {
    const v = Number((form.querySelector('input[name="rating"]:checked') || {}).value || 0);
    $$('.stars span', form).forEach((s, i) => s.classList.toggle('lit', i < v));
  }
  function openTrade(t, presetDay) {
    form.reset();
    $('#form-error').textContent = '';
    $('#estimate-note').textContent = '';
    ui.editingId = t ? t.id : null;
    $('#td-title').textContent = t ? 'Edit trade' : 'Add trade';
    $('#delete-trade').hidden = !t;
    const v = t || {
      pair: settings.defaultPair, direction: 'buy',
      entryTime: presetDay ? presetDay + 'T' + nowLocal().slice(11) : nowLocal(),
    };
    for (const el of form.elements) {
      if (!el.name) continue;
      const val = v[el.name];
      if (el.type === 'radio') el.checked = String(val) === el.value;
      else if (el.type === 'checkbox') el.checked = Array.isArray(val) && val.includes(el.value);
      else el.value = val === undefined || val === null ? '' : val;
    }
    if (!form.querySelector('input[name="direction"]:checked')) form.querySelector('input[name="direction"][value="buy"]').checked = true;
    paintStars();
    dlg.showModal();
    if (window.matchMedia('(min-width: 900px)').matches) form.elements.pair.focus();
  }
  function readForm() {
    const fd = new FormData(form);
    const str = (k) => String(fd.get(k) || '').trim();
    return {
      pair: str('pair').toUpperCase(),
      direction: fd.get('direction') === 'sell' ? 'sell' : 'buy',
      entryTime: str('entryTime'), exitTime: str('exitTime'),
      entryPrice: C.num(fd.get('entryPrice')), exitPrice: C.num(fd.get('exitPrice')), lots: C.num(fd.get('lots')),
      stopLoss: C.num(fd.get('stopLoss')), takeProfit: C.num(fd.get('takeProfit')), pnl: C.num(fd.get('pnl')),
      setup: str('setup'), session: str('session'), followedRules: str('followedRules'),
      conditions: fd.getAll('conditions'), mistakes: fd.getAll('mistakes'),
      emotion: str('emotion'), rating: Number(fd.get('rating')) || 0, notes: str('notes'), link: str('link'),
    };
  }
  function validate(t) {
    if (!t.pair) return 'Enter the pair, e.g. XAUUSD.';
    if (!t.entryTime) return 'Enter the entry date and time.';
    if (t.exitTime && t.exitTime < t.entryTime) return 'Exit time is before entry time.';
    if (t.pnl === null) return 'Enter the profit or loss in $ (use a minus sign for a loss). Or tap Estimate.';
    if (t.link && !/^https?:\/\//i.test(t.link)) return 'Chart link must start with http:// or https://';
    return '';
  }
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const t = readForm();
    const err = validate(t);
    if (err) { $('#form-error').textContent = err; return; }
    const i = trades.findIndex((x) => x.id === ui.editingId);
    const now = new Date().toISOString();
    if (i >= 0) trades[i] = Object.assign({}, trades[i], t, { updatedAt: now });
    else trades.push(Object.assign({ id: newId(), createdAt: now }, t));
    dlg.close();
    saveTrades();
    toast(i >= 0 ? 'Trade updated' : 'Trade saved');
  });
  $('#estimate').addEventListener('click', () => {
    const t = readForm();
    const est = C.estimatePnl(t, settings.contractSize);
    if (est === null) { $('#estimate-note').textContent = 'Fill in entry price, exit price and lot size first.'; return; }
    form.elements.pnl.value = est;
    $('#estimate-note').textContent = `Estimate: (exit − entry) × ${t.lots} lot × ${settings.contractSize} = ${money(est)}. Spread, commission and swap are not included. Put your broker's real figure if it differs.`;
  });
  $('#delete-trade').addEventListener('click', () => {
    if (!confirm('Delete this trade? This cannot be undone.')) return;
    trades = trades.filter((t) => t.id !== ui.editingId);
    dlg.close();
    saveTrades();
    toast('Trade deleted');
  });
  form.addEventListener('change', (e) => { if (e.target.name === 'rating') paintStars(); });

  // ---------- day dialog ----------
  const dayDlg = $('#day-dialog');
  function openDay(key) {
    ui.dayKey = key;
    const list = newestFirst(trades.filter((t) => C.tradeDay(t) === key));
    $('#dd-title').textContent = dLong(key);
    $('#dd-summary').innerHTML = list.length ? rangeSummary(list) : '';
    $('#dd-list').innerHTML = list.length ? list.map(tradeRow).join('') : '<p class="muted">No trades on this day.</p>';
    if (!dayDlg.open) dayDlg.showModal();
  }
  $('#dd-add').addEventListener('click', () => { dayDlg.close(); openTrade(null, ui.dayKey); });
  dayDlg.addEventListener('click', (e) => { if (e.target === dayDlg) dayDlg.close(); });

  // ---------- sample data (made-up numbers, for trying the app) ----------
  function sampleTrades() {
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
    const setups = ['Breakout retest', 'Trend pullback', 'Range fade', 'News spike fade'];
    const out = [];
    let price = 2650;
    const today = C.todayKey();
    for (let back = 55; back >= 0; back--) {
      const day = C.addDays(today, -back);
      const dow = (C.parseKey(day).getDay() + 6) % 7;
      if (dow > 4) continue;
      const n = Math.floor(rnd() * 3.4);
      for (let j = 0; j < n; j++) {
        const h = 12 + Math.floor(rnd() * 9), m = Math.floor(rnd() * 60);
        const dir = rnd() < 0.55 ? 'buy' : 'sell';
        const lots = pick([0.1, 0.2, 0.3, 0.5]);
        const follow = rnd() < 0.7 ? 'yes' : rnd() < 0.5 ? 'partial' : 'no';
        const edge = follow === 'yes' ? 0.58 : 0.38;
        const win = rnd() < edge;
        const move = C.round2((win ? 2 + rnd() * 9 : -(1.5 + rnd() * 6)) * (dir === 'buy' ? 1 : -1));
        const entry = C.round2(price + (rnd() - 0.5) * 8);
        const exit = C.round2(entry + move);
        price = exit;
        const sl = C.round2(entry - (dir === 'buy' ? 1 : -1) * 6);
        const t = {
          id: 'sample-' + day + '-' + j, sample: true, pair: 'XAUUSD', direction: dir,
          entryTime: `${day}T${pad(h)}:${pad(m)}`, exitTime: `${day}T${pad(Math.min(h + 1 + Math.floor(rnd() * 2), 23))}:${pad(Math.floor(rnd() * 60))}`,
          entryPrice: entry, exitPrice: exit, lots, stopLoss: sl, takeProfit: null,
          setup: pick(setups), session: h < 17 ? 'London' : h < 20 ? 'London–NY overlap' : 'New York',
          followedRules: follow, conditions: [pick(['Trending up', 'Trending down', 'Ranging', 'Choppy']), ...(rnd() < 0.25 ? ['News event'] : [])],
          mistakes: follow === 'yes' ? [] : [pick(MISTAKES)], emotion: pick(['Calm', 'Confident', 'Anxious', 'Frustrated']),
          rating: win ? 4 : 2, notes: 'Sample trade (made-up numbers).', link: '',
        };
        t.pnl = C.estimatePnl(t, 100);
        out.push(t);
      }
    }
    return out;
  }
  function loadSamples() {
    trades = trades.filter((t) => !t.sample).concat(sampleTrades());
    saveTrades();
    toast('Sample trades loaded');
  }

  // ---------- settings actions ----------
  $('#s-export').addEventListener('click', () => {
    download(`trade-journal-backup-${C.todayKey()}.json`, JSON.stringify({ app: 'trade-journal', version: 1, exportedAt: new Date().toISOString(), trades }, null, 2), 'application/json');
  });
  $('#s-csv').addEventListener('click', () => download(`trades-${C.todayKey()}.csv`, '﻿' + C.toCsv(trades), 'text/csv'));
  $('#s-import-btn').addEventListener('click', () => $('#s-import').click());
  $('#s-import').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    let incoming;
    try { const d = JSON.parse(await file.text()); incoming = Array.isArray(d) ? d : d.trades; } catch (err) { incoming = null; }
    if (!Array.isArray(incoming)) { toast('That file is not a Trade Journal backup.'); return; }
    const valid = incoming.filter((t) => t && typeof t === 'object' && typeof t.entryTime === 'string' && t.entryTime.length >= 10 && C.num(t.pnl) !== null);
    if (!valid.length) { toast('No valid trades found in that file.'); return; }
    const ids = new Set(trades.map((t) => t.id));
    const updates = valid.filter((t) => t.id && ids.has(t.id)).length;
    if (!confirm(`Import ${valid.length} of ${incoming.length} trades in the file?\n${valid.length - updates} new, ${updates} will replace a trade with the same ID.\nYour other trades stay.`)) return;
    const map = new Map(trades.map((t) => [t.id, t]));
    for (const t of valid) { const id = t.id || newId(); map.set(id, Object.assign({}, t, { id })); }
    trades = [...map.values()];
    saveTrades();
    toast(`Imported ${valid.length} trades`);
  });
  $('#s-pair').addEventListener('change', (e) => { settings.defaultPair = e.target.value.trim().toUpperCase() || 'XAUUSD'; store(SETTINGS_KEY, settings); renderSettings(); });
  $('#s-contract').addEventListener('change', (e) => { const n = C.num(e.target.value); if (n && n > 0) { settings.contractSize = n; store(SETTINGS_KEY, settings); } renderSettings(); });
  $('#s-theme').addEventListener('change', (e) => { settings.theme = e.target.value; store(SETTINGS_KEY, settings); applyTheme(); render(); });
  $('#s-setups').addEventListener('click', (e) => {
    const b = e.target.closest('[data-rm-setup]');
    if (!b) return;
    const name = b.dataset.rmSetup;
    const n = trades.filter((t) => t.setup === name).length;
    if (!confirm(`Remove the strategy "${name}"?
It will be cleared from ${n} trade${n === 1 ? '' : 's'}. The trades themselves stay.`)) return;
    const now = new Date().toISOString();
    trades = trades.map((t) => (t.setup === name ? Object.assign({}, t, { setup: '', updatedAt: now }) : t));
    saveTrades();
    toast(`Removed "${name}" from ${n} trade${n === 1 ? '' : 's'}`);
  });
  $('#s-sample').addEventListener('click', loadSamples);
  $('#dash-sample').addEventListener('click', loadSamples);
  $('#s-unsample').addEventListener('click', () => {
    const n = trades.filter((t) => t.sample).length;
    if (!n) { toast('No sample trades to remove.'); return; }
    trades = trades.filter((t) => !t.sample); saveTrades(); toast(`Removed ${n} sample trades`);
  });
  $('#s-clear').addEventListener('click', () => {
    if (!trades.length) { toast('No trades to delete.'); return; }
    if (!confirm(`Delete all ${trades.length} trades on this device?\nExport a backup first. This cannot be undone.`)) return;
    trades = []; saveTrades(); toast('All trades deleted');
  });

  // ---------- online sync (Supabase). Off when config.js is empty. ----------
  const SYNC_KEY = 'tj.sync.v1';
  const S = window.TJSync;
  const cfg = window.TJ_CONFIG || {};
  const sync = { client: null, user: null, busy: false, again: false, timer: null, last: null, error: '', on: !!(cfg.supabaseUrl && cfg.supabaseAnonKey) };
  const loginDlg = $('#login-dialog');
  const netMsg = (e) => (/fetch|network/i.test((e && e.message) || '') ? 'could not reach the sync server (no internet, or wrong Project URL in config.js)' : (e && e.message) || 'unknown error');
  const loginForm = $('#login-form');

  function paintSync() {
    let msg;
    if (!sync.on) msg = 'Off. Trades are saved only in this browser on this device. To share them between phone and laptop, set up sync (see README).';
    else if (!sync.client) msg = sync.error;
    else if (!sync.user) msg = 'Not signed in. Trades are saved only on this device until you sign in.';
    else msg = `Signed in as ${sync.user.email}. ` + (sync.busy ? 'Syncing…' : sync.error
      ? `Last sync failed: ${sync.error}. Your trades are safe on this device and will be sent next time.`
      : sync.last ? `Phone and laptop share these trades. Last synced ${pad(sync.last.getHours())}:${pad(sync.last.getMinutes())}.` : '');
    $('#sync-status').textContent = msg;
    $('#sync-now').hidden = !sync.user;
    $('#sync-out').hidden = !sync.user;
    $('#sync-in').hidden = !sync.client || !!sync.user;
  }

  // Supabase gives at most 1000 rows per request, so read in pages.
  async function fetchAll() {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sync.client.from('trades').select('id,data,deleted,updated_at').order('id').range(from, from + 999);
      if (error) throw error;
      rows.push(...data);
      if (data.length < 1000) return rows;
    }
  }

  async function syncNow() {
    if (!sync.client || !sync.user) return;
    if (sync.busy) { sync.again = true; return; }
    sync.busy = true; sync.again = false; paintSync();
    const userId = sync.user.id;
    try {
      const remote = await fetchAll();
      const saved = load(SYNC_KEY, {});
      const base = saved.user === userId ? saved.base || {} : {};
      const m = S.merge(trades.filter((t) => !t.sample), base, remote, new Date().toISOString());
      trades = m.trades.concat(trades.filter((t) => t.sample));
      store(TRADES_KEY, trades);
      store(SYNC_KEY, { user: userId, base: m.base });
      refreshDatalists(); render();
      if (m.push.length) {
        const { error } = await sync.client.from('trades').upsert(m.push.map((r) => Object.assign({ user_id: userId }, r)), { onConflict: 'user_id,id' });
        if (error) throw error;
        store(SYNC_KEY, { user: userId, base: S.applyPush(m.base, m.pushBase) });
      }
      sync.error = ''; sync.last = new Date();
    } catch (e) {
      sync.error = netMsg(e);
    }
    sync.busy = false;
    paintSync();
    if (sync.again) syncNow();
  }
  function queueSync() {
    if (!sync.user) return;
    clearTimeout(sync.timer);
    sync.timer = setTimeout(syncNow, 1500);
  }

  function setupSync() {
    if (!sync.on) return;
    if (S.isSecretKey(cfg.supabaseAnonKey)) { sync.error = 'Sync is blocked: config.js holds the SECRET key. Put the anon / publishable key there, and rotate the secret key in Supabase now.'; return; }
    if (!window.supabase) { sync.error = 'Sync could not start: the sync library did not load. Check the internet connection and reload.'; return; }
    sync.client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
    sync.client.auth.onAuthStateChange((event, session) => {
      const user = session ? session.user : null;
      const changed = (user && user.id) !== (sync.user && sync.user.id);
      sync.user = user;
      paintSync();
      if (changed && user) setTimeout(syncNow, 0); // not inside this callback: the library can lock up
      if (event === 'INITIAL_SESSION' && !user) loginDlg.showModal();
    });
  }

  function loginMsg(text, ok) { const el = $('#login-error'); el.textContent = text; el.classList.toggle('ok', !!ok); }
  async function login(create) {
    const email = loginForm.elements.email.value.trim(), password = loginForm.elements.password.value;
    if (!/^\S+@\S+\.\S+$/.test(email)) { loginMsg('Enter your email address.'); return; }
    if (password.length < 8) { loginMsg('Password must be at least 8 characters.'); return; }
    loginMsg(create ? 'Creating account…' : 'Signing in…', true);
    const { data, error } = create
      ? await sync.client.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } })
      : await sync.client.auth.signInWithPassword({ email, password });
    if (error) { const m = netMsg(error); loginMsg(m[0].toUpperCase() + m.slice(1) + '.'); return; }
    if (!data.session) { loginMsg('Account created. Open the link in the email Supabase sent you, then sign in here.', true); return; }
    loginForm.reset(); loginMsg(''); loginDlg.close();
    toast('Signed in. Syncing your trades…');
  }
  loginForm.addEventListener('submit', (e) => { e.preventDefault(); login(false); });
  $('#login-signup').addEventListener('click', () => login(true));
  $('#sync-in').addEventListener('click', () => { loginMsg(''); loginDlg.showModal(); });
  $('#sync-now').addEventListener('click', syncNow);
  $('#sync-out').addEventListener('click', async () => {
    const saved = load(SYNC_KEY, {});
    const base = saved.base || {};
    const own = trades.filter((t) => !t.sample);
    const unsent = own.filter((t) => !base[t.id] || base[t.id].h !== S.hash(t)).length + Object.keys(base).filter((id) => !own.some((t) => t.id === id)).length;
    const warn = unsent ? `\n\n${unsent} change${unsent === 1 ? ' is' : 's are'} NOT synced yet and will be lost. Tap Cancel, then Sync now.` : '';
    if (!confirm(`Sign out?\nYour trades will be removed from this device. They stay in your account.${warn}`)) return;
    await sync.client.auth.signOut();
    trades = []; store(TRADES_KEY, trades);
    try { localStorage.removeItem(SYNC_KEY); } catch (e) { /* storage blocked */ }
    refreshDatalists(); render(); paintSync();
    toast('Signed out');
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow(); });
  window.addEventListener('online', syncNow);

  // ---------- wiring ----------
  function refreshDatalists() {
    const pairs = [...new Set(trades.map((t) => t.pair).concat(COMMON_PAIRS))];
    const setups = [...new Set(trades.map((t) => t.setup).filter(Boolean))];
    $('#pair-list').innerHTML = pairs.map((p) => `<option value="${esc(p)}">`).join('');
    $('#setup-list').innerHTML = setups.map((p) => `<option value="${esc(p)}">`).join('');
  }

  document.addEventListener('click', (e) => {
    const close = e.target.closest('[data-close]');
    if (close) { close.closest('dialog').close(); return; }
    const row = e.target.closest('.trade[data-id]');
    if (row) { const t = trades.find((x) => x.id === row.dataset.id); if (t) { if (dayDlg.open) dayDlg.close(); openTrade(t); } return; }
    const day = e.target.closest('[data-day]');
    if (day) { openDay(day.dataset.day); return; }
    const cal = e.target.closest('[data-cal]');
    if (cal) { ui.calMode = cal.dataset.cal; renderCalendar(); return; }
    const grp = e.target.closest('[data-grp]');
    if (grp) { ui.grp = grp.dataset.grp; renderAnalytics(); }
  });
  $$('select.period').forEach((sel) => sel.addEventListener('change', () => { ui.period[sel.dataset.scope] = sel.value; render(); }));
  ['#f-search', '#f-result', '#f-rules'].forEach((s) => $(s).addEventListener('input', renderTrades));
  $('#cal-prev').addEventListener('click', () => { shiftCal(-1); });
  $('#cal-next').addEventListener('click', () => { shiftCal(1); });
  $('#cal-today').addEventListener('click', () => { ui.calAnchor = C.todayKey(); renderCalendar(); });
  function shiftCal(dir) {
    if (ui.calMode === 'week') ui.calAnchor = C.addDays(ui.calAnchor, 7 * dir);
    else { const d = C.parseKey(ui.calAnchor); ui.calAnchor = C.toKey(new Date(d.getFullYear(), d.getMonth() + dir, 1)); }
    renderCalendar();
  }
  $('#add-trade').addEventListener('click', () => openTrade(null));
  window.addEventListener('hashchange', () => setView(location.hash.slice(1)));
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { applyTheme(); render(); });
  window.addEventListener('storage', (e) => { if (e.key === TRADES_KEY) { trades = load(TRADES_KEY, []); render(); } });

  if (window.Chart) Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  buildChips();
  applyTheme();
  refreshDatalists();
  setView(location.hash.slice(1));
  setupSync();
  paintSync();

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
