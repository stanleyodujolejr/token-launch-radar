// The token launch radar's entry point (Node 22.18+, standard library only, run as `node main.ts`).
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
//
// It reads the sealed snapshot from --input (a snapshot.json file or the directory holding one, default
// /input), scores every pre-token protocol with lib/model.ts, and writes:
//   <out>/board.json      the ranked board the gate reads
//   <out>/data.js         the same board plus the live-token set, as window.SIGNAL for the page
//   <out>/dashboard/      the static page, copied from dashboard/
//   <out>/screenshots/    whatever screenshots/ holds (the gate wants three; none is fine while building)
//   <out>/dossier.json    buildDossier('/output', ...) from the vendored make.fun library
//
// The page loads out/data.js with a relative path and makes no network request of any kind.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot, SnapshotError } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The gate's own limits, so a run fails loudly here rather than silently at the scorer. */
const TEXT_MAX_BYTES = 65_536;
const DASHBOARD_CAP = { max_files: 400, max_bytes: 4_194_304 };
const SCREENSHOT_CAP = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** `--name value` or `--name=value`, else the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const prefixed = process.argv.find((a) => a.startsWith(`--${name}=`));
  return prefixed === undefined ? fallback : prefixed.slice(name.length + 3);
}

function fail(message: string): never {
  process.stderr.write(`token radar: ${message}\n`);
  process.exit(1);
}

/** Say what is wrong and carry on. */
function warn(message: string): void {
  process.stderr.write(`token radar: warning: ${message}\n`);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) fail(`no snapshot at ${inputFile}; pass --input <snapshot.json|directory>`);
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

let snapshot;
try {
  snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
} catch (error) {
  fail(error instanceof SnapshotError ? error.message : `could not read ${inputFile}: ${String(error)}`);
}

const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) fail(`the model wrote a board the gate refuses: ${issue}`);

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

/** Copy regular files from one directory into another, skipping dot names; return what was copied. */
function copyDir(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  if (existsSync(to)) rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  const names: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    names.push(name);
  }
  return names;
}

const pageFiles = copyDir(join(here, 'dashboard'), join(out, 'dashboard'));
if (!pageFiles.includes('index.html')) fail('dashboard/index.html is missing');
if (!pageFiles.some((n) => n.endsWith('.css')) || !pageFiles.some((n) => n.endsWith('.js'))) {
  fail('dashboard/ needs at least one .css and one .js file: the gate checks for both');
}
const shots = copyDir(join(here, 'screenshots'), join(out, 'screenshots'));
for (const name of shots) if (!IMAGE_NAME.test(name)) warn(`screenshots/${name} has a name the gate refuses`);

const watchlistCovered = snapshot.watchlist.filter((slug) => board.some((r) => r.slug === slug)).length;
let dossierBytes: number | null = null;
if (shots.length >= 3) {
  writeFileSync(
    join(out, 'dossier.json'),
    buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAP, dashboard: DASHBOARD_CAP }),
  );
  dossierBytes = statSync(join(out, 'dossier.json')).size;
} else {
  process.stderr.write(
    `token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}; ` +
      `dossier.json is written once three are in place (the gate wants the board, a detail view and a filtered view)\n`,
  );
}

const top = board[0]!;
const firstEarly = board.find((r) => !snapshot.watchlist.includes(r.slug));
process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols in the snapshot, ${snapshot.watchlist.length} on the watchlist, ${radar.pre_token_count} pre-token\n` +
    `token radar: board ${board.length} rows (${watchlistCovered}/${snapshot.watchlist.length} watchlist, ${radar.early_size} early), ` +
    `top ${top.name} at $${top.implied_value_usd.toLocaleString('en-US')}` +
    `${firstEarly === undefined ? '' : `, first early row ${firstEarly.name} (#${firstEarly.rank})`}\n` +
    `token radar: ${radar.live_count} live-token protocols set aside from the ranking\n` +
    `token radar: wrote board.json, data.js, dashboard/ (${pageFiles.length} files), screenshots/ (${shots.length})` +
    `${dossierBytes === null ? '' : `, dossier.json (${dossierBytes} bytes)`}\n`,
);
