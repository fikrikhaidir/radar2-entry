// token-radar-01 entry: reads the sealed snapshot, ranks the protocols that record no token by the
// implied value in dashboard/app-model.js, and writes the grader's /output:
//   board.json    ranked rows (slug, name, rank, implied_value_usd, farm_steps + the model's inputs)
//   data.js       the snapshot itself, so the page re-runs the very same model in the browser
//   dashboard/    the static page (copied), screenshots/ (copied), dossier.json (vendored builder)
// Node 22, standard library only, no network, no clock, no randomness: two runs write the same bytes.
// Local run:  MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';

const repo = dirname(fileURLToPath(import.meta.url));
const RadarModel = createRequire(import.meta.url)('./dashboard/app-model.js');

function flag(name: string): string | undefined {
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === `--${name}`) return argv[i + 1];
    if (argv[i]!.startsWith(`--${name}=`)) return argv[i]!.slice(name.length + 3);
  }
  return undefined;
}

function fail(msg: string): never {
  process.stderr.write(`radar: ${msg}\n`);
  process.exit(1);
}

const input = flag('input') ?? '/input';
const snapPath = input.endsWith('.json') ? input : join(input, 'snapshot.json');
if (!existsSync(snapPath)) fail(`no snapshot at ${snapPath} (pass --input <file|dir>)`);
const outDir = flag('output') ?? process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const snapText = readFileSync(snapPath, 'utf8');
const snap = JSON.parse(snapText);
if (!Array.isArray(snap.protocols) || !Array.isArray(snap.watchlist)) fail('snapshot has no protocols/watchlist');

const radar = RadarModel.buildBoard(snap);

// The board the gate reads: the fields it checks first, the model's inputs after them.
const rows = radar.rows.map((r: any) => ({
  rank: r.rank,
  slug: r.slug,
  name: r.name,
  implied_value_usd: r.implied_value_usd,
  farm_steps: r.farm_steps,
  watchlist: r.watchlist,
  category: r.category,
  chains: r.chains,
  tvl_usd: r.tvl_usd,
  change_7d: r.change_7d,
  listed_at: r.listed_at,
  months_no_token: r.months_no_token === null ? null : Number(r.months_no_token.toFixed(2)),
  category_multiple: Number(r.multiple.toFixed(4)),
  growth_factor: Number(r.growth_factor.toFixed(4)),
  age_factor: Number(r.age_factor.toFixed(4)),
  implied_pool_usd: r.implied_pool_usd,
  farm_chain: r.plan.chain,
  farm_deposit_usd: r.plan.deposit,
  farm_round_trip_usd: Number(r.plan.round_trip.toFixed(2)),
  farm_hold_days: r.plan.hold_days,
}));

// Same rules the gate applies, checked before anything is written.
function gateProblem(): string | null {
  const known = new Set(snap.protocols.map((p: any) => p.slug));
  const seen = new Set<string>();
  if (rows.length < 100 || rows.length > 4000) return `${rows.length} rows, need 100-4000`;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    if (!known.has(r.slug)) return `unknown slug ${r.slug}`;
    if (seen.has(r.slug)) return `duplicate slug ${r.slug}`;
    seen.add(r.slug);
    if (r.rank !== i + 1) return `rank ${r.rank} at row ${i + 1}`;
    if (!Number.isInteger(r.implied_value_usd) || r.implied_value_usd < 1 || r.implied_value_usd > 1e14) return `bad value on ${r.slug}`;
    if (i > 0 && r.implied_value_usd > rows[i - 1]!.implied_value_usd) return `value rises at rank ${r.rank}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug}: ${r.farm_steps.length} steps`;
    for (const s of r.farm_steps) {
      const n = s.trim().length;
      if (n < 20 || n > 600) return `${r.slug}: a step of ${n} chars`;
    }
  }
  for (const s of snap.watchlist) if (!seen.has(s)) return `watchlist slug ${s} missing`;
  if (new Set(rows.map((r) => r.implied_value_usd)).size < 2) return 'all implied values equal';
  return null;
}
const problem = gateProblem();
if (problem) fail(`board would fail the gate: ${problem}`);

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'board.json'), JSON.stringify({ as_of: snap.as_of, model: 'dashboard/app-model.js buildBoard', rows }, null, 1) + '\n');
writeFileSync(join(outDir, 'data.js'), `window.RADAR_SNAPSHOT = ${snapText.trim()};\n`);

const SAFE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
function mirror(dir: string): string[] {
  const from = join(repo, dir), to = join(outDir, dir);
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const names = readdirSync(from).filter((n) => !n.startsWith('.') && statSync(join(from, n)).isFile()).sort();
  for (const n of names) {
    if (!SAFE_NAME.test(n)) fail(`${dir}/${n}: name must be letters, digits and . _ -`);
    copyFileSync(join(from, n), join(to, n));
  }
  return names;
}
const pageFiles = mirror('dashboard');
const shots = mirror('screenshots');
if (shots.length < 3 || shots.length > 4) fail(`screenshots/ has ${shots.length} images, need 3-4`);

// Written last: the grader rebuilds the dossier from this directory and compares the bytes.
writeFileSync(
  join(outDir, 'dossier.json'),
  buildDossier(outDir, { text_max_bytes: 65_536, screenshots: { max: 4, max_bytes: 524_288 }, dashboard: { max_files: 400, max_bytes: 4_194_304 } }),
);

const top = rows[0]!;
process.stdout.write(
  `radar: ${snap.protocols.length} protocols; ranked ${rows.length} that record no token (watchlist ${snap.watchlist.length}/${snap.watchlist.length}), ` +
    `${radar.live.length} with a trading token as calibration, ${radar.aside.length} set aside as products of others\n` +
    `radar: #1 ${top.name} ${RadarModel.money(top.implied_value_usd)}; wrote board.json, data.js, dashboard (${pageFiles.length}), screenshots (${shots.length}), dossier.json to ${outDir}\n`,
);
