/* Token Radar value model. One file, two hosts: main.ts loads it with createRequire to write
   board.json, and the page loads it as a classic script to draw the same board from the same
   snapshot. Nothing in here names a protocol: every number comes from the snapshot's figures.

   implied value (FDV, USD) = TVL x category multiple x growth factor x no-token-age factor
     category multiple: median mcap/TVL of the snapshot's own protocols whose token trades,
                        per category, shrunk toward the all-category median (calibrate)
     growth factor:     exp(0.5 * tanh(change_7d / 20)), 0.61..1.65; null 7d -> 1 (growthFactor)
     age factor:        ramps 0.55 -> 1 over the first 12 months with no token, flat to 24,
                        then decays (floor 0.35); null listed_at -> 0.8 (ageFactor)
   The board ranks only protocols that record no token; tokens that trade are the calibration set. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RadarModel = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var POOL_SHARE = 0.07;          // assumed community/airdrop share of the implied FDV
  var SHRINK_K = 4;               // pseudo-count pulling thin categories toward the global median
  var RATIO_MIN = 0.01, RATIO_MAX = 10;   // one odd token cannot swing a category
  var ASIDE_CATEGORIES = ['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX'];
  var EXCHANGES = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
  var WRAPPER_WORD = /\b(wrapped|staked|staking)\b/i;
  var VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

  // Gas per transaction in USD on each chain, rounded rules of thumb (Nov 2026), and whether a
  // centralised exchange withdraws to it directly. Unknown chains fall back to DEFAULT_CHAIN.
  var CHAINS = {
    Ethereum: [3.5, 1], Bitcoin: [2.5, 1], Tron: [1.5, 1], Binance: [0.08, 1], Solana: [0.01, 1],
    Avalanche: [0.05, 1], Polygon: [0.02, 1], Arbitrum: [0.03, 1], Base: [0.02, 1], Optimism: [0.03, 1],
    Sui: [0.01, 1], Aptos: [0.01, 1], Algorand: [0.002, 1], Ripple: [0.001, 1], Stellar: [0.001, 1],
    Ton: [0.02, 1], Near: [0.01, 1], Sonic: [0.02, 1], Hyperliquid: [0.02, 1], Monad: [0.02, 1],
    Plasma: [0.01, 1], Ink: [0.02, 0], Flare: [0.01, 0], Mezo: [0.05, 0], Noble: [0.02, 0],
    Bittensor: [0.05, 1], Berachain: [0.02, 0], CORE: [0.02, 0]
  };
  var DEFAULT_CHAIN = [0.1, 0];
  var CEX_FEE = { Ethereum: 4, Bitcoin: 3 };   // withdrawal fee; others ~1 USD
  var BRIDGE_FEE = 1.5;                        // extra hop from Ethereum to a chain no exchange serves

  // What farming means per category: action, transactions it takes, minutes, days to hold.
  var PLAYS = {
    Lending: ['Supply USDC, then borrow 10-20% of it against the supply so the account shows both sides', 3, 10, 90],
    Dexs: ['Add liquidity to its deepest stablecoin or major pair and leave the range wide', 3, 15, 60],
    Derivatives: ['Open and close small hedged positions each week to build trading volume', 8, 20, 45],
    'Prediction Market': ['Take a few small positions on liquid markets each week', 6, 20, 45],
    RWA: ['Complete the issuer onboarding (KYC can take 1-5 days), then subscribe at its stated minimum', 2, 30, 120],
    Chain: ['Bridge in and use three of its largest apps: swap, lend and provide liquidity', 6, 30, 60],
    CDP: ['Deposit collateral and mint its stablecoin at a collateral ratio far above the minimum', 3, 15, 90],
    'Dual-Token Stablecoin': ['Mint or buy its stablecoin and hold it in the protocol\'s own savings module', 2, 10, 90],
    Payments: ['Open a channel or account and route a few small payments each week', 4, 30, 60],
    Insurance: ['Stake into its underwriting pool, or buy a small cover on a position you already hold', 2, 15, 90],
    Restaking: ['Delegate the supported asset to an operator through its app', 2, 10, 90],
    'Staking Pool': ['Stake the native asset through its pool rather than directly', 2, 10, 90],
    'Collateral Markets': ['Deposit the supported collateral into one of its live vaults', 2, 10, 90]
  };
  var VAULT_PLAY = ['Deposit USDC into its largest stablecoin vault on that chain', 2, 10, 90];
  ['Risk Curators', 'Onchain Capital Allocator', 'Yield', 'Yield Aggregator', 'Basis Trading', 'Stablecoin Wrapper',
    'Liquidity Manager', 'Farm', 'Leveraged Farming', 'CeDeFi', 'Governance Incentives', 'Anchor BTC',
    'Decentralized BTC'].forEach(function (c) { PLAYS[c] = VAULT_PLAY; });

  function hasToken(p) { return p.gecko_id != null || p.symbol != null; }

  /** Why a no-token protocol is a product of something else, or null when it stands alone. */
  function asideReason(p) {
    if (ASIDE_CATEGORIES.indexOf(p.category) >= 0) return p.category + ' product';
    if (WRAPPER_WORD.test(p.name)) return 'wrapped or staked product';
    if (EXCHANGES.test(p.name)) return 'exchange product';
    if (VERSIONED.test(p.name)) return 'versioned deployment';
    return null;
  }

  function median(xs) {
    var s = xs.slice().sort(function (a, b) { return a - b; });
    var n = s.length;
    return n === 0 ? NaN : n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  }
  function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }

  /** Category multiples from the protocols whose token trades: log-median mcap/TVL, shrunk. */
  function calibrate(protocols) {
    var by = {}, all = [];
    protocols.forEach(function (p) {
      if (!hasToken(p) || !(p.mcap_usd > 0) || !(p.tvl_usd > 0)) return;
      var ln = Math.log(clamp(p.mcap_usd / p.tvl_usd, RATIO_MIN, RATIO_MAX));
      var c = p.category || 'Uncategorised';
      (by[c] = by[c] || []).push(ln);
      all.push(ln);
    });
    var g = median(all);
    var table = { _global: { n: all.length, raw: Math.exp(g), multiple: Math.exp(g) } };
    Object.keys(by).sort().forEach(function (c) {
      var n = by[c].length, m = median(by[c]);
      table[c] = { n: n, raw: Math.exp(m), multiple: Math.exp((n * m + SHRINK_K * g) / (n + SHRINK_K)) };
    });
    return table;
  }

  function growthFactor(change7d) {
    return change7d == null ? 1 : Math.exp(0.5 * Math.tanh(change7d / 20));
  }

  function monthsBetween(from, to) {
    return (Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / (30.4375 * 864e5);
  }

  function ageFactor(months) {
    if (months == null) return 0.8;
    var ramp = 0.55 + 0.45 * Math.min(Math.max(months, 0), 12) / 12;
    var decay = months > 24 ? Math.max(0.35, Math.exp(-(months - 24) / 36)) : 1;
    return ramp * decay;
  }

  function addDays(day, n) {
    return new Date(Date.parse(day + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  }
  function money(x) {
    var a = Math.abs(x);
    if (a >= 1e9) return '$' + (x / 1e9).toFixed(a >= 1e10 ? 1 : 2) + 'B';
    if (a >= 1e6) return '$' + (x / 1e6).toFixed(a >= 1e8 ? 0 : 1) + 'M';
    if (a >= 1e4) return '$' + Math.round(x / 1e3) + 'k';
    if (a >= 100) return '$' + Math.round(x).toLocaleString('en-US');
    return '$' + x.toFixed(a >= 10 ? 0 : 2);
  }

  /** The cheapest of the protocol's chains to farm on, with its costs. */
  function farmChain(chains) {
    var best = null;
    (chains.length ? chains : ['Ethereum']).forEach(function (name) {
      var c = CHAINS[name] || DEFAULT_CHAIN;
      var fund = c[1] ? (CEX_FEE[name] || 1) : CEX_FEE.Ethereum + CHAINS.Ethereum[0] + BRIDGE_FEE;
      var cand = { name: name, gas: c[0], direct: !!c[1], fund: fund };
      if (!best || cand.gas + cand.fund < best.gas + best.fund) best = cand;
    });
    return best;
  }

  /** A costed plan: 6 steps, each with what it costs and how long it takes. */
  function farmPlan(p, value, asOf) {
    var play = PLAYS[p.category] || VAULT_PLAY;
    var ch = farmChain(p.chains);
    var gasIn = play[1] * ch.gas;
    var roundTrip = 2 * (ch.fund + gasIn);
    var deposit = Math.min(10000, Math.max(250, Math.ceil(roundTrip * 50 / 250) * 250));
    var perK = value.pool / p.tvl_usd * 1000;
    var mine = perK * deposit / 1000;
    var breakEven = roundTrip / (perK / 1000);
    var holdTo = addDays(asOf, play[3]);
    var others = p.chains.length > 1 ? ' (the cheapest of its ' + p.chains.length + ' chains)' : '';
    var steps = [
      'Fund: move ' + money(deposit) + ' USDC to ' + ch.name + others + '. ' +
        (ch.direct ? 'Withdraw from an exchange that supports ' + ch.name + ' withdrawals, about ' + money(ch.fund) + ', 10 min; if yours does not, withdraw to Ethereum and bridge instead.'
          : 'Few exchanges serve ' + ch.name + ': withdraw to Ethereum and bridge, about ' + money(ch.fund) + ' in fees, 20-30 min.'),
      'Use it on ' + p.name + ': ' + play[0].charAt(0).toLowerCase() + play[0].slice(1) + ', with the ' + money(deposit) +
        '. ' + play[1] + ' transactions at about ' +
        money(ch.gas) + ' each = ' + money(gasIn) + ' gas, about ' + play[2] + ' min.',
      'Track: in ' + p.name + '\'s app, look for a points or rewards page and log your balance every week (free, 5 min a week). ' +
        'DefiLlama records no token for it; there may be no points program at all.',
      'Hold at least ' + play[3] + ' days, to ' + holdTo + '. Check the 7-day TVL change weekly (it reads ' +
        (p.change_7d == null ? 'not recorded' : (p.change_7d > 0 ? '+' : '') + p.change_7d.toFixed(1) + '%') +
        ' on ' + asOf + ') and exit early if TVL drops more than 25% in a week.',
      'Model math: 7% of the ' + money(value.fdv) + ' implied value is ' + money(value.pool) + ', about ' + money(perK) +
        ' per $1,000 of TVL, so ' + money(deposit) + ' maps to about ' + money(mine) + ' if a token ever launches at that value. ' +
        'Round trip costs about ' + money(roundTrip) + '; it breaks even from about ' + money(breakEven) + ' deposited.',
      'Risk cap: put in only money you can lose (contract, depeg and no-token risk). Read its latest audit before depositing ' +
        '(15 min). The implied value is this board\'s claim, not a forecast.'
    ];
    return {
      steps: steps, chain: ch.name, deposit: deposit, gas: gasIn, fund: ch.fund, round_trip: roundTrip,
      minutes: 10 + play[2] + (ch.direct ? 0 : 15), hold_days: play[3], per_1k: perK, mine: mine, break_even: breakEven
    };
  }

  /** Score one protocol that records no token. */
  function value(p, calib, asOf) {
    var cal = calib[p.category || 'Uncategorised'] || calib._global;
    var months = p.listed_at ? Math.max(0, monthsBetween(p.listed_at, asOf)) : null;
    var g = growthFactor(p.change_7d), a = ageFactor(months);
    var fdv = Math.max(1, Math.round(p.tvl_usd * cal.multiple * g * a));
    return { fdv: fdv, pool: fdv * POOL_SHARE, multiple: cal.multiple, calib_n: cal === calib._global ? 0 : cal.n,
      growth: g, age: a, months: months };
  }

  /** The whole radar from a snapshot: ranked pre-token rows, the trading set and the set-aside list. */
  function buildBoard(snap) {
    var watch = {};
    snap.watchlist.forEach(function (s) { watch[s] = true; });
    var calib = calibrate(snap.protocols);
    var rows = [], live = [], aside = [];
    snap.protocols.forEach(function (p) {
      if (hasToken(p)) {
        live.push({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd,
          change_7d: p.change_7d, mcap_usd: p.mcap_usd, symbol: p.symbol,
          ratio: p.mcap_usd > 0 && p.tvl_usd > 0 ? p.mcap_usd / p.tvl_usd : null });
        return;
      }
      var why = watch[p.slug] ? null : asideReason(p);
      if (why) { aside.push({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, reason: why }); return; }
      var v = value(p, calib, snap.as_of);
      var plan = farmPlan(p, v, snap.as_of);
      rows.push({ slug: p.slug, name: p.name, category: p.category || 'Uncategorised', chains: p.chains,
        tvl_usd: p.tvl_usd, change_7d: p.change_7d, listed_at: p.listed_at, watchlist: !!watch[p.slug],
        implied_value_usd: v.fdv, implied_pool_usd: Math.round(v.pool), multiple: v.multiple, calib_n: v.calib_n,
        growth_factor: v.growth, age_factor: v.age, months_no_token: v.months, plan: plan, farm_steps: plan.steps });
    });
    rows.sort(function (x, y) {
      return y.implied_value_usd - x.implied_value_usd || y.tvl_usd - x.tvl_usd || (x.slug < y.slug ? -1 : 1);
    });
    rows.forEach(function (r, i) { r.rank = i + 1; });
    live.sort(function (x, y) { return (y.mcap_usd || 0) - (x.mcap_usd || 0) || y.tvl_usd - x.tvl_usd; });
    aside.sort(function (x, y) { return y.tvl_usd - x.tvl_usd; });
    return { as_of: snap.as_of, source: snap.source, floor_usd: snap.floor_usd, watch_size: snap.watchlist.length,
      pool_share: POOL_SHARE, calib: calib, rows: rows, live: live, aside: aside };
  }

  return { buildBoard: buildBoard, calibrate: calibrate, growthFactor: growthFactor, ageFactor: ageFactor,
    farmPlan: farmPlan, value: value, money: money, asideReason: asideReason, POOL_SHARE: POOL_SHARE };
});
