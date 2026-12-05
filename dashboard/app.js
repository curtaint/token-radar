// Token Radar dashboard (radar-2). Reads window.RADAR from data.js and renders
// the ranked board, filters, a per-protocol detail drawer and the live-token
// tab. No network: every byte shown is in data.js. The farm plan and the
// model breakdown below are the same derivations main.ts writes to
// board.json: category, chains, TVL and age decide the action, the capital,
// the hold and every cost and time. No protocol name is special-cased.
(function () {
  'use strict';
  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var drawer = document.getElementById('drawer');
  var scrim = document.getElementById('scrim');
  var state = { q: '', category: 'all', chain: 'all', minTvl: 0, watchOnly: false, tab: 'pre-token', sort: 'implied', dir: -1, selected: null };
  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) { if (n === null || n === undefined || !isFinite(n)) return 'n/a'; return (n > 0 ? '+' : '') + n.toFixed(2) + '%'; }
  function fmtAge(d) { if (d === null || d === undefined) return 'unknown'; if (d >= 365) return (d / 365).toFixed(1) + 'y'; return Math.max(0, Math.round(d)) + 'd'; }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); }
  // Model mirrors, for the drawer's recompute check (see lib/model.ts).
  function maturityOf(age) {
    var d = (age === null || age === undefined) ? 365 : age;
    if (d < 90) return 0.55 + (d / 90) * 0.15;
    if (d < 365) return 0.7 + ((d - 90) / 275) * 0.15;
    return Math.min(1, 0.85 + ((d - 365) / 730) * 0.15);
  }
  function chainOfMult(n) { return [0.92, 0.97, 1.0, 1.04, 1.07, 1.1][Math.min(Math.max(n, 1), 6) - 1]; }
  function productOf(r) { return ['Bridge', 'Canonical Bridge', 'Cross Chain Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC'].indexOf(r.category || '') >= 0 ? 0.01 : 1; }
  function impliedOf(r) {
    var g = Math.min(120, Math.max(-60, r.change_7d === null ? 0 : r.change_7d));
    return Math.max(1, Math.round(r.tvl_usd * 0.25 * (1 + (g / 100) * 0.5) * maturityOf(r.age_days) * chainOfMult(r.chains ? r.chains.length : 0) * productOf(r)));
  }
  // Farm plan mirror of lib/model.ts farmSteps.
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 500; if (p.tvl_usd >= 1e9) return 250; if (p.tvl_usd >= 5e8) return 200;
    if (p.tvl_usd >= 1e8) return 100; if (p.tvl_usd >= 5e7) return 75; return 50;
  }
  function holdFor(age) { if (age === null || age === undefined) return 45; if (age < 90) return 75; if (age < 180) return 60; if (age < 365) return 45; if (age < 730) return 30; return 21; }
  function cat(p) { return (p.category || '').toLowerCase(); }
  function actionFor(p, capital, chain) {
    var c = cat(p), n = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + capital + ' of USDC to ' + n + ' on ' + chain + ' and keep the supply position open.';
    if (c.indexOf('dex') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Provide $' + capital + ' of liquidity to ' + n + "'s main pool on " + chain + ' and keep the position open.';
    if (c.indexOf('bridge') >= 0) return 'Bridge $' + capital + ' of USDC into ' + chain + ' through ' + n + ' and use the bridged funds inside its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return 'Stake $' + capital + " of the chain's staking asset through " + n + ' and keep the receipt token.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('options') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + n + ' on ' + chain + ' and open one small hedged trade.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' and place one market position on ' + n + ' on ' + chain + '.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('risk') >= 0) return 'Deposit $' + capital + ' into a ' + n + ' vault on ' + chain + ' and keep the vault shares.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + n + ' on ' + chain + '.';
    if (c.indexOf('rwa') >= 0) return 'Mint $' + capital + " of the protocol's yield-bearing asset on " + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + n + ' on ' + chain + ' and keep the policy active.';
    if (c.indexOf('yield') >= 0 || c.indexOf('farm') >= 0) return 'Deposit $' + capital + " of USDC into " + n + "'s main yield vault on " + chain + '.';
    if (c.indexOf('payment') >= 0 || c.indexOf('card') >= 0) return 'Load $' + capital + ' onto ' + n + ' on ' + chain + ' and make one real payment with it.';
    if (c.indexOf('governance') >= 0) return 'Deposit $' + capital + ' into ' + n + ' on ' + chain + ' and vote on one live proposal.';
    return 'Deposit $' + capital + ' of USDC into ' + n + ' on ' + chain + ' and keep the position open.';
  }
  function secondFor(p, capital) {
    var c = cat(p), n = p.name, half = Math.max(25, Math.round(capital / 2));
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Borrow $' + half + ' against the supply on ' + n + ', then repay it within a week so the borrow is on record.';
    if (c.indexOf('dex') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Swap $' + half + " through " + n + "'s main pool in two trades on different days.";
    if (c.indexOf('bridge') >= 0) return 'Bridge $' + half + ' back out through ' + n + ' so both directions of the route are used.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return 'Use the receipt token in one more step, such as supplying it to a lending market.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('options') >= 0) return 'Close the first trade after a few days and open a second one half the size.';
    if (c.indexOf('prediction') >= 0) return 'Place a second, smaller position on a different market on ' + n + '.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('risk') >= 0) return 'Deposit $' + half + ' into a second ' + n + ' vault with a different risk profile.';
    if (c.indexOf('stable') >= 0) return 'Redeem a small test amount, $' + half + ', back to USDC to prove the mint-and-redeem path works.';
    if (c.indexOf('rwa') >= 0) return 'Check the yield accrual on the holding after one week and top it up by $' + half + ' if it paid out.';
    if (c.indexOf('insurance') >= 0) return 'File one test claim check on ' + n + ' to learn the claims flow before cover is ever needed.';
    if (c.indexOf('yield') >= 0 || c.indexOf('farm') >= 0) return 'Harvest or compound the yield once after two weeks instead of letting it sit idle.';
    if (c.indexOf('payment') >= 0 || c.indexOf('card') >= 0) return 'Make a second payment of $' + half + ' in a different week so usage spans two billing cycles.';
    if (c.indexOf('governance') >= 0) return 'Comment or delegate on a second proposal so participation is not a one-off.';
    return null;
  }
  function weeklyFor(p) {
    var c = cat(p);
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0) return 'a supply top-up, a borrow, a repayment or a vote';
    if (c.indexOf('dex') >= 0) return 'a swap, a liquidity top-up or a pool vote';
    if (c.indexOf('bridge') >= 0) return 'a bridge in either direction';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return 'a stake top-up or a receipt-token use';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return 'a trade, a margin top-up or a close';
    if (c.indexOf('prediction') >= 0) return 'a market position or a settlement check';
    if (c.indexOf('stable') >= 0 || c.indexOf('rwa') >= 0) return 'a mint, a redeem or a top-up';
    return 'a deposit, a swap or a vote';
  }
  function stepText(s) { var t = s.text + ' Cost: ' + s.cost + '. Time: ' + s.time + '.'; if (t.length > 600) t = t.slice(0, 596) + '...'; return t; }
  function farmSteps(p) {
    var chain = chainOf(p), capital = capitalFor(p), hold = holdFor(p.age_days);
    var extra = Math.max(0, (p.chains ? p.chains.length : 0) - 1);
    var gas = (capital >= 250 ? 9 : capital >= 100 ? 6 : 4) + (extra >= 2 ? 2 : 0);
    var steps = [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + gas + ' of gas', time: '15 minutes to set up' }
    ];
    var second = secondFor(p, capital);
    if (second) steps.push({ text: second, cost: 'about $' + Math.max(25, Math.round(capital / 2)) + ' of capital and about $3 of gas', time: '10 minutes' });
    if (p.chains && p.chains.length >= 3) steps.push({ text: 'Repeat the main position on ' + p.chains[1] + ' with half the capital, so activity is recorded on two of its ' + p.chains.length + ' chains.', cost: 'about $' + Math.max(25, Math.round(capital / 2)) + ' of capital and about $4 of gas', time: '20 minutes' });
    steps.push(
      { text: 'Make one qualifying action each week, such as ' + weeklyFor(p) + '.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', cost: 'nothing but the log', time: '5 minutes' }
    );
    return steps.map(stepText);
  }
  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') node.className = attrs[k];
      else if (k === 'text') node.textContent = attrs[k];
      else if (k === 'html') node.innerHTML = attrs[k];
      else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c === null || c === undefined) continue;
      if (Array.isArray(c)) c.forEach(function (x) { if (x) node.appendChild(x); });
      else if (typeof c === 'string') node.appendChild(document.createTextNode(c));
      else node.appendChild(c);
    }
    return node;
  }
  function readHash() {
    var params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    if (params.get('q')) state.q = params.get('q');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('minTvl')) state.minTvl = parseInt(params.get('minTvl'), 10) || 0;
    if (params.get('watch') === '1') state.watchOnly = true;
    if (params.get('tab')) state.tab = params.get('tab');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('sort')) state.sort = params.get('sort');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.minTvl) params.set('minTvl', String(state.minTvl));
    if (state.watchOnly) params.set('watch', '1');
    if (state.tab !== 'pre-token') params.set('tab', state.tab);
    if (state.selected) params.set('p', state.selected);
    if (state.sort !== 'implied') params.set('sort', state.sort);
    var next = params.toString();
    window.history.replaceState(null, '', next ? '#' + next : window.location.pathname + window.location.search);
  }
  function filtered() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && !(r.chains || []).includes(state.chain)) return false;
      if (r.tvl_usd < state.minTvl) return false;
      if (state.watchOnly && !r.is_watchlist) return false;
      if (!q) return true;
      return [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }
  function sorted(list) {
    return list.slice().sort(function (a, b) {
      var av, bv, k = state.sort;
      if (k === 'rank') { av = a.rank; bv = b.rank; }
      else if (k === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (k === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (k === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (k === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }
  function sortHeader(key, label) {
    return el('th', { scope: 'col' }, el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = key === 'rank' || key === 'age' ? 1 : -1; } writeHash(); render(); } }, label, state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' ▼' : ' ▲' }) : null));
  }
  function boardTable() {
    var list = sorted(filtered());
    document.getElementById('count').textContent = list.length + ' of ' + DATA.board_size + ' rows shown';
    if (!list.length) return el('div', { class: 'panel' }, el('div', { class: 'empty' }, el('h2', { text: 'No protocol matches that filter' }), el('p', { text: 'Clear the search or loosen a filter to see the board again.' }), el('button', { class: 'button', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.minTvl = 0; state.watchOnly = false; writeHash(); render(); } })));
    var max = Math.max.apply(null, list.map(function (r) { return r.implied_value_usd; })) || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var g = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var gc = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      tbody.appendChild(el('tr', { 'data-selected': state.selected === r.slug ? 'true' : 'false', tabindex: '0', onclick: function () { openDetail(r.slug); }, onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } } },
        el('td', { class: 'rank', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' · ' + (r.chains && r.chains.length ? r.chains.slice(0, 3).join(', ') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') : 'chain n/a') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + gc, text: g }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, el('div', { class: 'implied' }, el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })), el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) }))),
        el('td', null, r.is_watchlist ? el('span', { class: 'badge watch', text: 'WATCHLIST' }) : el('span', { class: 'badge', text: 'early · no token' }))
      ));
    });
    return el('div', { class: 'panel' }, el('div', { class: 'table-wrap' }, el('table', null,
      el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model breakdown and farm plan.' }),
      el('thead', null, el('tr', null, sortHeader('rank', 'Rank'), sortHeader('name', 'Protocol'), sortHeader('tvl', 'TVL'), sortHeader('growth', '7d'), sortHeader('age', 'Age'), sortHeader('implied', 'Implied value'), el('th', { scope: 'col', text: 'Status' }))),
      tbody)));
  }
  function liveTable() {
    document.getElementById('count').textContent = DATA.live.length + ' live-token protocols';
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', null, el('span', { class: 'badge live', text: 'LIVE' })),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' · ' + (r.chains && r.chains.length ? r.chains.slice(0, 3).join(', ') : 'chain n/a') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'sub', text: 'already trades' }))));
    });
    return el('div', { class: 'panel' }, el('div', { class: 'table-wrap' }, el('table', null,
      el('caption', { class: 'sub', text: 'Token live: these protocols already trade, so market cap is a fact, not a model. They are set aside from the pre-token ranking.' }),
      el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
      tbody)));
  }
  function facts() {
    var box = document.getElementById('facts');
    var top = DATA.rows[0];
    box.innerHTML = '';
    [['Watchlist covered', DATA.watchlist_size + ' / ' + DATA.watchlist_size], ['Pre-token rows scored', String(DATA.board_size)], ['Early rows beyond watchlist', String(DATA.early_size)], ['Live-token set aside', String(DATA.live_size)], ['Top implied value', top ? fmtUsd(top.implied_value_usd) + ' · ' + top.name : 'n/a']].forEach(function (f) {
      box.appendChild(el('div', { class: 'fact' }, el('span', { text: f[0] }), el('b', { html: esc(f[1]) })));
    });
  }
  function fillControls() {
    var cats = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var cs = document.getElementById('category');
    cats.forEach(function (c) { var o = document.createElement('option'); o.value = c; o.textContent = c; if (c === state.category) o.selected = true; cs.appendChild(o); });
    var counts = {};
    DATA.rows.forEach(function (r) { (r.chains || []).forEach(function (c) { counts[c] = (counts[c] || 0) + 1; }); });
    var chains = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; }).slice(0, 24);
    var ch = document.getElementById('chain');
    chains.forEach(function (c) { var o = document.createElement('option'); o.value = c; o.textContent = c + ' (' + counts[c] + ')'; if (c === state.chain) o.selected = true; ch.appendChild(o); });
    var q = document.getElementById('q'); q.value = state.q;
    q.addEventListener('input', function () { state.q = q.value; writeHash(); render(); });
    cs.addEventListener('change', function () { state.category = cs.value; writeHash(); render(); });
    ch.addEventListener('change', function () { state.chain = ch.value; writeHash(); render(); });
    var mt = document.getElementById('minTvl'); mt.value = String(state.minTvl);
    mt.addEventListener('change', function () { state.minTvl = parseInt(mt.value, 10) || 0; writeHash(); render(); });
    var wo = document.getElementById('watchOnly'); wo.checked = state.watchOnly;
    wo.addEventListener('change', function () { state.watchOnly = wo.checked; writeHash(); render(); });
    document.getElementById('tabPre').addEventListener('click', function () { state.tab = 'pre-token'; writeHash(); render(); });
    document.getElementById('tabLive').addEventListener('click', function () { state.tab = 'live'; writeHash(); render(); });
  }
  function closeDetail() {
    state.selected = null; drawer.classList.remove('open'); drawer.setAttribute('aria-hidden', 'true'); scrim.hidden = true; writeHash(); render();
  }
  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug; writeHash();
    var recomputed = impliedOf(row);
    var ok = recomputed === row.implied_value_usd;
    var steps = farmSteps(row);
    drawer.innerHTML = '';
    drawer.appendChild(el('div', { class: 'd-head' },
      el('div', null,
        el('span', { class: 'badge watch', text: row.is_watchlist ? 'WATCHLIST · RANK ' + row.rank + ' OF ' + DATA.board_size : 'EARLY · RANK ' + row.rank + ' OF ' + DATA.board_size }),
        el('h2', { id: 'dTitle', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') + ' · listed ' + (row.listed_at || 'date unknown') })),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: closeDetail })));
    drawer.appendChild(el('section', { class: 'd-sec' },
      el('h3', { text: 'Model breakdown — base × growth × maturity × chains × product' }),
      el('div', { class: 'eq' },
        el('div', null, el('span', { text: 'Base = TVL × 0.25' }), el('b', { text: fmtUsd(row.base_usd) })),
        el('div', null, el('span', { text: 'TVL' }), el('b', { text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: '7-day change' }), el('b', { text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Growth multiplier' }), el('b', { text: String(row.growth_multiplier) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { text: fmtAge(row.age_days) })),
        el('div', null, el('span', { text: 'Maturity multiplier' }), el('b', { text: String(row.maturity_multiplier) })),
        el('div', null, el('span', { text: 'Chains (' + (row.chains ? row.chains.length : 0) + ')' }), el('b', { text: String(row.chain_multiplier) })),
        el('div', null, el('span', { text: 'Product factor' }), el('b', { text: String(row.product_multiplier) })),
        el('div', { class: 'total' }, el('span', { text: 'Implied value' }), el('b', { text: fmtUsd(row.implied_value_usd) }))),
      el('p', { class: 'sub', text: 'The page recomputes this row as ' + fmtUsd(recomputed) + (ok ? ', the same number board.json carries.' : ' — it differs from the board, so the data would be stale.') + ' Model ' + DATA.model_version + ', snapshot ' + DATA.as_of + '. This is an estimate, not a price.' })));
    drawer.appendChild(el('section', { class: 'd-sec' },
      el('h3', { text: 'Farm plan — ' + steps.length + ' steps' }),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        return el('li', null, el('b', { text: at >= 0 ? s.slice(0, at) : s }), el('span', { class: 'cost', text: at >= 0 ? s.slice(at + 1) : '' }));
      }))));
    drawer.classList.add('open'); drawer.setAttribute('aria-hidden', 'false'); scrim.hidden = false;
  }
  function render() {
    app.textContent = '';
    document.getElementById('tabPre').setAttribute('aria-pressed', state.tab === 'pre-token' ? 'true' : 'false');
    document.getElementById('tabLive').setAttribute('aria-pressed', state.tab === 'live' ? 'true' : 'false');
    app.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    app.setAttribute('aria-busy', 'false');
    if (state.selected && state.tab === 'pre-token') { var keep = state.selected; state.selected = null; openDetail(keep); }
  }
  scrim.addEventListener('click', closeDetail);
  window.addEventListener('keydown', function (e) { if (e.key === 'Escape' && drawer.classList.contains('open')) closeDetail(); });
  readHash();
  facts();
  fillControls();
  document.getElementById('meta-date').textContent = 'Snapshot ' + DATA.as_of;
  render();
})();
