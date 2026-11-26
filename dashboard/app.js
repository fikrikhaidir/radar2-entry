/* Token Radar page. It runs RadarModel.buildBoard (app-model.js) on the snapshot that main.ts wrote
   to ../data.js, so every number on screen is the one board.json carries. View state lives in the
   URL hash (#tab=board&cat=RWA&grow=1&sort=growth&p=<slug>), so each view can be linked or captured. */
(function () {
  'use strict';
  var M = window.RadarModel, snap = window.RADAR_SNAPSHOT;
  var app = document.getElementById('app');
  if (!M || !snap) { app.innerHTML = '<p class="empty">No snapshot found: run main.ts to write ../data.js.</p>'; return; }

  var R = M.buildBoard(snap);
  var money = M.money;
  var DEFAULT = { tab: 'board', q: '', cat: '', chain: '', watch: '', grow: '', fresh: '', sort: 'iv', dir: 'desc', p: '' };
  var st = {};

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pct(x) { return x == null ? '<span class="na">n/a</span>' : '<span class="' + (x >= 0 ? 'up' : 'down') + '">' + (x > 0 ? '+' : '') + x.toFixed(Math.abs(x) < 1 ? 2 : 1) + '%</span>'; }
  function months(m) { return m == null ? '<span class="na">not recorded</span>' : m < 1 ? '&lt;1 mo' : Math.round(m) + ' mo'; }
  // Chain colour: a fixed hue for the well-known chains, a stable hash of the name for the rest.
  var HUES = { Ethereum: 228, Solana: 160, Base: 215, Binance: 48, Tron: 355, Arbitrum: 200, Optimism: 350, Polygon: 268,
    Avalanche: 4, Bitcoin: 32, Sui: 195, Ink: 280, Monad: 255, Hyperliquid: 170, Plasma: 150, Sonic: 25, Stellar: 205, Algorand: 120 };
  function chainHue(name) {
    if (HUES[name] != null) return HUES[name];
    for (var i = 0, h = 7; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
    return h;
  }
  function chain(name) { return '<span class="chn" style="--h:' + chainHue(name) + '">' + esc(name) + '</span>'; }
  function x2(v) { return '×' + v.toFixed(2); }

  function readHash() {
    var h = new URLSearchParams(location.hash.slice(1));
    st = {};
    Object.keys(DEFAULT).forEach(function (k) { st[k] = h.get(k) || DEFAULT[k]; });
  }
  function writeHash() {
    var h = new URLSearchParams();
    Object.keys(DEFAULT).forEach(function (k) { if (st[k] !== DEFAULT[k]) h.set(k, st[k]); });
    var s = h.toString();
    history.replaceState(null, '', s ? '#' + s : location.pathname + location.search);
  }
  function set(patch) { Object.assign(st, patch); writeHash(); render(); }

  // Board columns: key, label, sort value, cell, right-aligned
  var COLS = [
    ['rank', '#', function (r) { return r.rank; }, function (r) { return '<span class="rk' + (r.rank <= 3 ? ' top' : '') + '">' + r.rank + '</span>'; }],
    ['name', 'Protocol', function (r) { return r.name.toLowerCase(); }, function (r) {
      return '<span class="nm">' + esc(r.name) + '</span>' + (r.watchlist ? '<span class="wl">WATCH</span>' : '') +
        '<div class="cat">' + esc(r.category) + '</div>'; }],
    ['chain', 'Chains', function (r) { return r.chains.length; }, function (r) {
      return r.chains.slice(0, 2).map(chain).join('') +
        (r.chains.length > 2 ? '<span class="more">+' + (r.chains.length - 2) + '</span>' : ''); }],
    ['tvl', 'TVL', function (r) { return r.tvl_usd; }, function (r) { return '<span class="num">' + money(r.tvl_usd) + '</span>'; }, 1],
    ['growth', '7d TVL', function (r) { return r.change_7d == null ? -1e9 : r.change_7d; }, function (r) { return '<span class="num">' + pct(r.change_7d) + '</span>'; }, 1],
    ['age', 'No token for', function (r) { return r.months_no_token == null ? -1 : r.months_no_token; }, function (r) { return '<span class="num">' + months(r.months_no_token) + '</span>'; }, 1],
    ['mult', 'Value/TVL', function (r) { return r.multiple * r.growth_factor * r.age_factor; }, function (r) {
      return '<span class="num" title="category multiple x growth x age">' + x2(r.multiple * r.growth_factor * r.age_factor) + '</span>'; }, 1],
    ['iv', 'Implied value', function (r) { return r.implied_value_usd; }, function (r) {
      return '<div class="ivc"><div class="bar-t"><div class="bar-f" style="width:' + bar(r.implied_value_usd) + '%"></div></div><span class="num">' + money(r.implied_value_usd) + '</span></div>'; }, 1],
    ['perk', 'Pool/$1k TVL', function (r) { return r.plan.per_1k; }, function (r) { return '<span class="num">' + money(r.plan.per_1k) + '</span>'; }, 1],
    ['farm', 'Farm: cost · hold', function (r) { return r.plan.round_trip; }, function (r) { return '<span class="num">' + money(r.plan.round_trip) + ' · ' + r.plan.hold_days + 'd</span>'; }, 1]
  ];
  var lnMax = Math.log(R.rows[0].implied_value_usd), lnMin = Math.log(R.rows[R.rows.length - 1].implied_value_usd);
  function bar(v) { return Math.max(4, Math.round(100 * (Math.log(v) - lnMin) / (lnMax - lnMin || 1))); }

  function filtered() {
    var q = st.q.toLowerCase();
    var rows = R.rows.filter(function (r) {
      return (!q || r.name.toLowerCase().indexOf(q) >= 0 || r.slug.indexOf(q) >= 0) &&
        (!st.cat || r.category === st.cat) && (!st.chain || r.chains.indexOf(st.chain) >= 0) &&
        (!st.watch || r.watchlist) && (!st.grow || r.change_7d >= 0.5) &&
        (!st.fresh || (r.months_no_token != null && r.months_no_token < 12));
    });
    var col = COLS.filter(function (c) { return c[0] === st.sort; })[0] || COLS[7];
    var sign = st.dir === 'asc' ? 1 : -1;
    return rows.sort(function (a, b) {
      var x = col[2](a), y = col[2](b);
      return (x < y ? -1 : x > y ? 1 : 0) * sign || a.rank - b.rank;
    });
  }

  function options(values, chosen, all) {
    return '<option value="">' + all + '</option>' + values.map(function (v) {
      return '<option' + (v === chosen ? ' selected' : '') + ' value="' + esc(v) + '">' + esc(v) + '</option>';
    }).join('');
  }
  function tally(key) {
    var n = {};
    R.rows.forEach(function (r) { [].concat(r[key]).forEach(function (v) { n[v] = (n[v] || 0) + 1; }); });
    return Object.keys(n).sort(function (a, b) { return n[b] - n[a] || (a < b ? -1 : 1); });
  }
  var CATS = tally('category'), CHAINS = tally('chains');

  function chip(key, label) { return '<button class="chip" data-chip="' + key + '" aria-pressed="' + (st[key] ? 'true' : 'false') + '">' + label + '</button>'; }

  function boardView() {
    var rows = filtered();
    var head = COLS.map(function (c) {
      var on = st.sort === c[0];
      return '<th data-k="' + c[0] + '" class="' + (c[4] ? 'r ' : '') + (on ? 'on' + (st.dir === 'asc' ? ' asc' : '') : '') + '">' + c[1] + '</th>';
    }).join('');
    var body = rows.map(function (r) {
      return '<tr data-slug="' + esc(r.slug) + '"' + (r.slug === st.p ? ' class="sel"' : '') + '>' + COLS.map(function (c) {
        return '<td' + (c[4] ? ' class="r"' : '') + '>' + c[3](r) + '</td>';
      }).join('') + '</tr>';
    }).join('');
    return '<div class="bar">' +
      '<input class="field" id="q" type="search" placeholder="Search protocols" value="' + esc(st.q) + '">' +
      '<select class="field" id="cat">' + options(CATS, st.cat, 'All categories') + '</select>' +
      '<select class="field" id="chain">' + options(CHAINS, st.chain, 'All chains') + '</select>' +
      chip('watch', 'Watchlist ' + R.watch_size) + chip('grow', 'TVL +0.5% in 7d') + chip('fresh', 'No token &lt; 12 mo') +
      (rows.length < R.rows.length ? '<button class="chip" id="reset">Reset</button>' : '') +
      '<span class="count">Showing <b>' + rows.length + '</b> of ' + R.rows.length + ' ranked &middot; sort by any column</span></div>' +
      '<div class="tc tbl"><div class="in"><div class="scroll"><table><thead><tr>' + head + '</tr></thead><tbody>' +
      (body || '<tr><td colspan="10" class="empty">No protocol matches these filters.</td></tr>') + '</tbody></table></div></div></div>';
  }

  function liveView() {
    var used = R.live.filter(function (l) { return l.ratio != null; });
    var body = used.map(function (l) {
      return '<tr><td><span class="nm">' + esc(l.name) + '</span> <span class="tok">' + esc(l.symbol || '') + '</span><div class="cat">' + esc(l.category || 'Uncategorised') +
        '</div></td><td class="r num">' + money(l.tvl_usd) + '</td><td class="r num">' + money(l.mcap_usd) + '</td><td class="r num">' + x2(l.ratio) +
        '</td><td class="r num">' + pct(l.change_7d) + '</td></tr>';
    }).join('');
    var aside = R.aside.slice(0, 60).map(function (a) {
      return '<tr><td><span class="nm">' + esc(a.name) + '</span></td><td class="cat">' + esc(a.reason) + '</td><td class="r num">' + money(a.tvl_usd) + '</td></tr>';
    }).join('');
    return '<div class="grid2"><div class="tc tbl"><div class="in"><div class="pad"><h2>Tokens that already trade</h2><p>' + R.live.length +
      ' protocols in the snapshot record a token. They are never ranked; the ' + used.length +
      ' with a market cap set each category\'s mcap/TVL multiple.</p></div><div class="scroll"><table><thead><tr><th>Protocol</th><th class="r">TVL</th><th class="r">Mcap</th><th class="r">Mcap/TVL</th><th class="r">7d TVL</th></tr></thead><tbody>' +
      body + '</tbody></table></div></div></div>' +
      '<div class="tc tbl"><div class="in"><div class="pad"><h2>Set aside</h2><p>' + R.aside.length +
      ' protocols record no token but are products of something that has one (exchanges, liquid staking, bridges, wrapped or versioned deployments), so they are not ranked. Largest 60 shown.</p></div>' +
      '<div class="scroll"><table><thead><tr><th>Protocol</th><th>Why</th><th class="r">TVL</th></tr></thead><tbody>' + aside + '</tbody></table></div></div></div></div>';
  }

  function modelView() {
    var cats = Object.keys(R.calib).filter(function (k) { return k !== '_global'; }).sort(function (a, b) { return R.calib[b].n - R.calib[a].n; });
    var g = R.calib._global;
    var rows = cats.map(function (c) {
      var k = R.calib[c];
      return '<tr><td>' + esc(c) + '</td><td class="r num">' + k.n + '</td><td class="r num">' + x2(k.raw) + '</td><td class="r num">' + x2(k.multiple) + '</td></tr>';
    }).join('');
    return '<div class="grid2"><div class="tc"><div class="in pad"><h2>How the implied value is built</h2>' +
      '<span class="formula">implied value = TVL &times; category multiple &times; growth(7d) &times; age(months with no token)</span>' +
      '<p><b>Category multiple</b> (<code>calibrate</code>): the median mcap/TVL of the ' + g.n + ' protocols in this snapshot whose token trades and has a market cap, per category, ' +
      'pulled toward the all-category median of ' + x2(g.multiple) + ' with a weight of 4 peers, so a category with one token cannot dominate. Ratios are clipped to 0.01-10.</p>' +
      '<p><b>Growth</b> (<code>growthFactor</code>): exp(0.5 &middot; tanh(7d% / 20)), between 0.61 and 1.65. A missing 7-day change counts as 1.</p>' +
      '<p><b>Age</b> (<code>ageFactor</code>): months from DefiLlama\'s listing to the snapshot day (' + esc(R.as_of) + '), never the clock. It rises from 0.55 to 1 over the first year ' +
      '(a young points season is less proven), holds to 24 months, then decays (long silence lowers the odds of a launch), floor 0.35. No listing date counts as 0.8.</p>' +
      '<p><b>Farm math</b> (<code>farmPlan</code>): ' + Math.round(R.pool_share * 100) + '% of the implied value is taken as the community pool; per $1,000 of TVL that sets what a deposit maps to, ' +
      'against the round-trip cost on the cheapest chain the protocol runs on.</p>' +
      '<p class="note">No protocol is named anywhere in the model; the ranking is the model\'s claim, not a forecast that any token launches.</p>' +
      '<h3>Growth factor</h3><canvas id="cv-g" width="560" height="150"></canvas><h3>Age factor</h3><canvas id="cv-a" width="560" height="150"></canvas></div></div>' +
      '<div class="tc tbl"><div class="in"><div class="pad"><h2>Calibration from trading tokens</h2><p>Raw median and the shrunk multiple each category uses.</p></div>' +
      '<div class="scroll"><table><thead><tr><th>Category</th><th class="r">Tokens</th><th class="r">Median</th><th class="r">Used</th></tr></thead><tbody>' + rows + '</tbody></table></div></div></div></div>';
  }

  function curve(id, f, x0, x1, label) {
    var cv = document.getElementById(id);
    if (!cv) return;
    var c = cv.getContext('2d'), w = cv.width, h = cv.height, pad = 26;
    var ys = [], lo = Infinity, hi = -Infinity;
    for (var i = 0; i <= 100; i++) { var y = f(x0 + (x1 - x0) * i / 100); ys.push(y); lo = Math.min(lo, y); hi = Math.max(hi, y); }
    lo = Math.min(lo, 0); hi *= 1.08;
    c.strokeStyle = 'rgba(255,255,255,.07)'; c.fillStyle = '#5d5d66'; c.font = '11px Consolas, monospace';
    for (var t = 0; t <= 4; t++) { var gy = pad / 2 + (h - pad) * t / 4; c.beginPath(); c.moveTo(pad, gy); c.lineTo(w, gy); c.stroke(); c.fillText((hi - (hi - lo) * t / 4).toFixed(1), 0, gy + 4); }
    c.fillText(label(x0), pad, h - 2); c.fillText(label(x1), w - 40, h - 2);
    var grad = c.createLinearGradient(0, 0, w, 0); grad.addColorStop(0, '#9fd23a'); grad.addColorStop(1, '#c6f35e');
    c.strokeStyle = grad; c.lineWidth = 2.5; c.beginPath();
    ys.forEach(function (y, i) { var px = pad + (w - pad) * i / 100, py = pad / 2 + (h - pad) * (1 - (y - lo) / (hi - lo)); i ? c.lineTo(px, py) : c.moveTo(px, py); });
    c.stroke();
  }

  function panel() {
    var el = document.getElementById('panel'), scrim = document.getElementById('scrim');
    var r = st.p && R.rows.filter(function (x) { return x.slug === st.p; })[0];
    el.hidden = scrim.hidden = !r;
    if (!r) { el.innerHTML = ''; return; }
    var p = r.plan;
    var peers = R.live.filter(function (l) { return l.ratio != null && (l.category || 'Uncategorised') === r.category; }).slice(0, 6);
    el.innerHTML = '<div class="ph"><div><h2>' + esc(r.name) + (r.watchlist ? ' <span class="wl">WATCH</span>' : ' <span class="ol" title="Not on the house watchlist; ranked by the same rules">off list</span>') + '</h2><p>#' + r.rank + ' of ' + R.rows.length + ' &middot; ' +
      esc(r.category) + ' &middot; ' + r.chains.slice(0, 6).map(chain).join('') + (r.chains.length > 6 ? ' +' + (r.chains.length - 6) : '') + ' &middot; DefiLlama records no token</p></div><button class="x" id="close" aria-label="Close">&times;</button></div>' +
      '<div class="big"><span class="v">' + money(r.implied_value_usd) + '</span><span class="k">implied value &middot; pool ' + money(r.implied_pool_usd) + ' at ' + Math.round(R.pool_share * 100) + '%</span></div>' +
      '<div class="eq"><div class="f"><div class="k">TVL</div><div class="v">' + money(r.tvl_usd) + '</div><div class="s nw">' + esc(R.as_of) + '</div></div>' +
      '<div class="f"><div class="k">Category</div><div class="v">' + x2(r.multiple) + '</div><div class="s">' + (r.calib_n ? r.calib_n + ' trading peer' + (r.calib_n > 1 ? 's' : '') : 'all-token median') + '</div></div>' +
      '<div class="f"><div class="k">Growth</div><div class="v">' + x2(r.growth_factor) + '</div><div class="s">7d ' + (r.change_7d == null ? 'not recorded' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(1) + '%') + '</div></div>' +
      '<div class="f"><div class="k">Age</div><div class="v">' + x2(r.age_factor) + '</div><div class="s">' + (r.months_no_token == null ? 'no listing date' : Math.round(r.months_no_token) + ' mo since <span class="nw">' + esc(r.listed_at) + '</span>') + '</div></div></div>' +
      '<h3>Farm plan on ' + esc(p.chain) + '</h3>' +
      '<div class="sum"><div><div class="k">Deposit</div><div class="v">' + money(p.deposit) + '</div></div><div><div class="k">Cost in + out</div><div class="v">' + money(p.round_trip) +
      '</div></div><div><div class="k">Setup time</div><div class="v">' + p.minutes + ' min</div></div><div><div class="k">Hold</div><div class="v">' + p.hold_days + ' days</div></div></div>' +
      '<ol class="plan">' + r.farm_steps.map(function (s) { return '<li>' + esc(s).replace(/^([^:]+:)/, '<b>$1</b>') + '</li>'; }).join('') + '</ol>' +
      (peers.length ? '<h3>Trading peers behind the multiple</h3><div class="peers">' + peers.map(function (l) { return '<span class="peer">' + esc(l.name) + ' ' + x2(Math.min(l.ratio, 10)) + '</span>'; }).join('') + '</div><p class="note">Mcap/TVL of the biggest trading peers in the category, clipped to ×10 as the model clips it.</p>' : '') +
      '<p class="note">Costs are rule-of-thumb gas and exchange fees; the value is this board\'s claim from the snapshot, never make.fun\'s or a forecast.</p>';
    document.getElementById('close').onclick = function () { set({ p: '' }); };
  }

  function kpis() {
    var top = R.rows[0], pool = R.rows.reduce(function (a, r) { return a + r.implied_pool_usd; }, 0);
    var wl = R.rows.filter(function (r) { return r.watchlist; }).length;
    function card(k, v, s, lime) { return '<div class="tc kpi"><div class="in"><div class="k">' + k + '</div><div class="v' + (lime ? ' lime' : '') + '">' + v + '</div><div class="s">' + s + '</div></div></div>'; }
    document.getElementById('kpis').innerHTML =
      card('Ranked', R.rows.length, wl + '/' + R.watch_size + ' watchlist') +
      card('Top value', money(top.implied_value_usd), esc(top.name), 1) +
      card('Pools', money(pool), Math.round(R.pool_share * 100) + '% of each value') +
      card('Calibration', x2(R.calib._global.multiple), R.calib._global.n + ' tokens, mcap/TVL');
    document.getElementById('lede').innerHTML = 'Every protocol in the ' + esc(R.as_of) + ' DefiLlama snapshot that <b>records no token</b>, scored from its TVL, 7-day growth and months without one. The ' + R.live.length + ' whose token already trades are kept apart and set the multiples.';
    document.getElementById('isl-meta').innerHTML = '<span class="sep"></span> snapshot ' + esc(R.as_of) + '<span class="sep"></span>' + snap.protocols.length + ' protocols<span class="sep"></span>' + R.rows.length + ' ranked';
  }

  function render() {
    var names = { board: 'Pre-token board ' + R.rows.length, live: 'Token trades ' + R.live.length, model: 'Value model' };
    document.querySelectorAll('#tabs button').forEach(function (b) { b.textContent = names[b.dataset.tab]; b.setAttribute('aria-selected', b.dataset.tab === st.tab ? 'true' : 'false'); });
    var on = document.querySelector('#tabs button[aria-selected="true"]'), pill = document.getElementById('tab-pill');
    if (on) { pill.style.width = on.offsetWidth + 'px'; pill.style.transform = 'translateX(' + on.offsetLeft + 'px)'; }
    var view = document.getElementById('view');
    var focus = document.activeElement && document.activeElement.id === 'q' ? document.activeElement.selectionStart : -1;
    view.innerHTML = st.tab === 'live' ? liveView() : st.tab === 'model' ? modelView() : boardView();
    if (st.tab === 'model') {
      curve('cv-g', M.growthFactor, -40, 40, function (x) { return x + '%'; });
      curve('cv-a', M.ageFactor, 0, 72, function (x) { return x + ' mo'; });
    }
    if (focus >= 0) { var q = document.getElementById('q'); q.focus(); q.setSelectionRange(focus, focus); }
    panel();
  }

  document.getElementById('tabs').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-tab]');
    if (b) set({ tab: b.dataset.tab, p: '' });
  });
  document.getElementById('view').addEventListener('click', function (e) {
    var th = e.target.closest('th[data-k]'), tr = e.target.closest('tr[data-slug]'), ch = e.target.closest('[data-chip]');
    if (th) { var k = th.dataset.k; set({ sort: k, dir: st.sort === k && st.dir === 'desc' ? 'asc' : 'desc' }); }
    else if (ch) { var o = {}; o[ch.dataset.chip] = st[ch.dataset.chip] ? '' : '1'; set(o); }
    else if (e.target.id === 'reset') set({ q: '', cat: '', chain: '', watch: '', grow: '', fresh: '' });
    else if (tr) set({ p: tr.dataset.slug });
  });
  document.getElementById('view').addEventListener('input', function (e) { if (e.target.id === 'q') set({ q: e.target.value }); });
  document.getElementById('view').addEventListener('change', function (e) {
    if (e.target.id === 'cat' || e.target.id === 'chain') { var o = {}; o[e.target.id] = e.target.value; set(o); }
  });
  document.getElementById('scrim').addEventListener('click', function () { set({ p: '' }); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && st.p) set({ p: '' }); });
  window.addEventListener('hashchange', function () { readHash(); render(); });
  window.addEventListener('resize', render);

  readHash();
  kpis();
  render();
  app.setAttribute('aria-busy', 'false');
})();
