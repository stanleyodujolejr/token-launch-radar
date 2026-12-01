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

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) fail(`no snapshot at ${inputFile}; pass --input <snapshot.json|directory>`);
const out = arg('toutput', process.env.MAKEFUN_OUTPUT_DIR ?<€œ½½ÕÑÁÕÐœ¤ì()±•ÐÍ¹…ÁÍ¡½Ðì)ÑÉäì(€Í¹…ÁÍ¡½Ð€ôÁ…ÉÍ•M¹…ÁÍ¡½Ð¡É•…‘¥±•Må¹Œ¡¥¹ÁÕÑ¥±”°€ÕÑ˜àœ¤¤ì)ô…Ñ €¡•ÉÉ½È¤ì(€™…¥°¡•ÉÉ½È¥¹ÍÑ…¹•½˜M¹…ÁÍ¡½ÑÉÉ½È€ü•ÉÉ½È¹µ•ÍÍ…”€è½Õ±¹½ÐÉ•…€‘í¥¹ÁÕÑ¥±•ôè€‘íMÑÉ¥¹œ¡•ÉÉ½È¥õ€¤ì)ô()½¹ÍÐì‰½…É°É…‘…Èô€ô‰Õ¥±‘I…‘…È¡Í¹…ÁÍ¡½Ð¤ì)½¹ÍÐ¥ÍÍÕ”€ô‰½…É‘%ÍÍÕ”¡‰½…É°Í¹…ÁÍ¡½Ð¤ì)¥˜€¡¥ÍÍÕ”€„ôô¹Õ±°¤™…¥°¡Ñ¡”µ½‘•°ÝÉ½Ñ”„‰½…ÉÑ¡”…Ñ”É•™ÕÍ•Ìè€‘í¥ÍÍÕ•õ€¤ì()µ­‘¥ÉMå¹Œ¡½ÕÐ°ìÉ•ÕÉÍ¥Ù”èÑÉÕ”ô¤ì)ÝÉ¥Ñ•¥±•Må¹Œ¡©½¥¸¡½ÕÐ°€‰½…É¹©Í½¸œ¤°€‘í)M=8¹ÍÑÉ¥¹¥™ä¡ìÉ½ÝÌè‰½…Éô¥õq¹€¤ì)ÝÉ¥Ñ•¥±•Må¹Œ¡©½¥¸¡½ÕÐ°€‘…Ñ„¹©Ìœ¤°‘…Ñ…MÉ¥ÁÐ¡É…‘…È¤¤ì((¼¨¨½ÁäÉ•Õ±…È™¥±•Ì™É½´½¹”‘¥É•Ñ½Éä¥¹Ñ¼…¹½Ñ¡•È°Í­¥ÁÁ¥¹œ‘½Ð¹…µ•ÌìÉ•ÑÕÉ¸Ý¡…ÐÝ…Ì½Á¥•¸€¨¼)™Õ¹Ñ¥½¸½Áå¥È¡™É½´èÍÑÉ¥¹œ°Ñ¼èÍÑÉ¥¹œ¤èÍÑÉ¥¹mtì(€¥˜€ …•á¥ÍÑÍMå¹Œ¡™É½´¤¤É•ÑÕÉ¸mtì(€¥˜€¡•á¥ÍÑÍMå¹Œ¡Ñ¼¤¤ÉµMå¹Œ¡Ñ¼°ìÉ•ÕÉÍ¥Ù”èÑÉÕ”°™½É”èÑÉÕ”ô¤ì(€µ­‘¥ÉMå¹Œ¡Ñ¼°ìÉ•ÕÉÍ¥Ù”èÑÉÕ”ô¤ì(€½¹ÍÐ¹…µ•ÌèÍÑÉ¥¹mt€ômtì(€™½È€¡½¹ÍÐ¹…µ”½˜É•…‘‘¥ÉMå¹Œ¡™É½´¤¹Í½ÉÐ ¤¤ì(€€€¥˜€¡¹…µ”¹ÍÑ…ÉÑÍ]¥Ñ  œ¸œ¤¤½¹Ñ¥¹Õ”ì(€€€½¹ÍÐÁ…Ñ €ô©½¥¸¡™É½´°¹…µ”¤ì(€€€¥˜€ …ÍÑ…ÑMå¹Œ¡Á…Ñ ¤¹¥Í¥±” ¤¤½¹Ñ¥¹Õ”ì(€€€½Áå¥±•Må¹Œ¡Á…Ñ °©½¥¸¡Ñ¼°¹…µ”¤¤ì(€€€¹…µ•Ì¹ÁÕÍ ¡¹…µ”¤ì(€ô(€É•ÑÕÉ¸¹…µ•Ìì)ô()½¹ÍÐÁ…•¥±•Ì€ô½Áå¥È¡©½¥¸é¡•É”°€‘…Í¡‰½…Éœ¤°©½¥¸¡½ÕÐ°€‘…Í¡‰½…Éœ¤¤ì)¥˜€ …Á…•¥±•Ì¹¥¹±Õ‘•Ì ¥¹‘•à¹¡Ñµ°œ¤¤™…¥° ‘…Í¡‰½…É½¥¹‘•à¹¡Ñµ°¥Ìµ¥ÍÍ¥¹œœ¤ì)¥˜€ …Á…•¥±•Ì¹Í½µ” ¡¸¤€ôø¸¹•¹‘Í]¥Ñ  œ¹ÍÌœ¤¤ñð€…Á…•¥±•Ì¹Í½µ” ¡¸¤€ôø¸¹•¹‘Í]¥Ñ  œ¹©Ìœ¤¤¤ì(€™…¥° ‘…Í¡‰½…É¼¹••‘Ì…Ð±•…ÍÐ½¹”€¹ÍÌ…¹½¹”€¹©Ì™¥±”èÑ¡”…Ñ”¡•­Ì™½È‰½Ñ œ¤ì)ô)½¹ÍÐÍ¡½ÑÌ€ô½Áå¥È¡©½¥¸¡¡•É”°€ÍÉ••¹Í¡½ÑÌœ¤°©½¥¸¡½ÕÐ°€ÍÉ••¹Í¡½ÑÌœ¤¤ì)™½È€¡½¹ÍÐ¹…µ”½˜Í¡½ÑÌ¤¥˜€ …%5}95¹Ñ•ÍÐ¡¹…µ”¤¤ÁÉ½•ÍÌ¹ÍÑ‘•ÉÈ¹ÝÉ¥Ñ”¡Ñ½­•¸É…‘…ÈèÝ…É¹¥¹œèÍÉ••¹Í¡½ÑÌ¼‘í¹…µ•ô¡…Ì„¹…µ”Ñ¡”…Ñ”É•™ÕÍ•Íq¹€¤ì()½¹ÍÐÝ…Ñ¡±¥ÍÑ½Ù•É•€ôÍ¹…ÁÍ¡½Ð¹Ý…Ñ¡±¥ÍÐ¹™¥±Ñ•È ¡Í±Õœ¤€ôø‰½…É¹Í½µ” ¡È¤€ôøÈ¹Í±Õœ€ôôôÍ±Õœ¤¤¹±•¹Ñ ì)±•Ð‘½ÍÍ¥•É	åÑ•Ìè¹Õµ‰•Èð¹Õ±°€ô¹Õ±°ì)¥˜€¡Í¡½ÑÌ¹±•¹Ñ €øô€Ì¤ì(€ÝÉ¥Ñ•¥±•Må¹Œ (€€€©½¥¸¡½ÕÐ°€‘½ÍÍ¥•È¹©Í½¸œ¤°(€€€‰Õ¥±‘½ÍÍ¥•È¡½ÕÐ°ìÑ•áÑ}µ…á}‰åÑ•ÌèQaQ}5a}	eQL°ÍÉ••¹Í¡½ÑÌèMI9M!=Q}@°‘…Í¡‰½…ÉèM!	=I}@ô¤°(€€¤ì(€‘½ÍÍ¥•É	åÑ•Ì€ôÍÑ…ÑMå¹Œ¡©½¥¸¡½ÕÐ°€‘½ÍÍ¥•È¹©Í½¸œ¤¤¹Í¥é”ì)ô•±Í”ì(€ÁÉ½•ÍÌ¹ÍÑ‘•ÉÈ¹ÝÉ¥Ñ” (€€€Ñ½­•¸É…‘…ÈèÍÉ••¹Í¡½ÑÌ¼¡½±‘Ì€‘íÍ¡½ÑÌ¹±•¹Ñ¡ô¥µ…”‘íÍ¡½ÑÌ¹±•¹Ñ €ôôô€Ä€ü€œœ€è€Ìôì€€¬(€€€€€‘½ÍÍ¥•È¹©Í½¸¥ÌÝÉ¥ÑÑ•¸½¹”Ñ¡É•”…É”¥¸Á±…”€¡Ñ¡”…Ñ”Ý…¹ÑÌÑ¡”‰½…É°„‘•Ñ…¥°Ù¥•Ü…¹„™¥±Ñ•É•Ù¥•Ü¥q¹€°(€€¤ì)ô()½¹ÍÐÑ½À€ô‰½…É‘lÁt„ì)½¹ÍÐ™¥ÉÍÑ…É±ä€ô‰½…É¹™¥¹ ¡È¤€ôø€…Í¹…ÁÍ¡½Ð¹Ý…Ñ¡±¥ÍÐ¹¥¹±Õ‘•Ì¡È¹Í±Õœ¤¤ì)ÁÉ½•ÍÌ¹ÍÑ‘½ÕÐ¹ÝÉ¥Ñ” (€Ñ½­•¸É…‘…Èè€‘íÍ¹…ÁÍ¡½Ð¹ÁÉ½Ñ½½±Ì¹±•¹Ñ¡ôÁÉ½Ñ½½±Ì¥¸Ñ¡”Í¹…ÁÍ¡½Ð°€‘íÍ¹…ÁÍ¡½Ð¹Ý…Ñ¡±¥ÍÐ¹±•¹Ñ¡ô½¸Ñ¡”Ý…Ñ¡±¥ÍÐ°€‘íÉ…‘…È¹ÁÉ•}Ñ½­•¹}½Õ¹ÑôÁÉ”µÑ½­•¹q¹€€¬(€€€Ñ½­•¸É…‘…Èè‰½…É€‘í‰½…É¹±•¹Ñ¡ôÉ½ÝÌ€ ‘íÝ…Ñ¡±¥ÍÑ½Ù•É•‘ô¼‘íÍ¹…ÁÍ¡½Ð¹Ý…Ñ¡±¥ÍÐ¹±•¹Ñ¡ôÝ…Ñ¡±¥ÍÐ°€‘íÉ…‘…È¹•…É±å}Í¥é•ô•…É±ä¤°€€¬(€€€Ñ½À€‘íÑ½À¹¹…µ•ô…Ð€‘íÑ½À¹¥µÁ±¥•‘}Ù…±Õ•}ÕÍ¹Ñ½1½…±•MÑÉ¥¹œ •¸µULœ¥õ€€¬(€€€€‘í™¥ÉÍÑ…É±ä€ôôôÕ¹‘•™¥¹•€ü€œœ€è€°™¥ÉÍÐ•…É±äÉ½Ü€‘í™¥ÉÍÑ…É±ä¹¹…µ•ô€ Œ‘í™¥ÉÍÑ…É±ä¹É…¹­ô¥õq¹€€¬(€€€Ñ½­•¸É…‘…Èè€‘íÉ…‘…È¹±¥Ù•}½Õ¹Ñô±¥Ù”µÑ½­•¸ÁÉ½Ñ½½±ÌÍ•Ð…Í¥‘”™É½´Ñ¡”É…¹­¥¹q¹€€¬(€€€Ñ½­•¸É…‘…ÈèÝÉ½Ñ”‰½…É¹©Í½¸°‘…Ñ„¹©Ì°‘…Í¡‰½…É¼€ ‘íÁ…•¥±•Ì¹±•¹Ñ¡ô™¥±•Ì¤°ÍÉ••¹Í¡½ÑÌ¼€ ‘íÍ¡½ÑÌ¹±•¹Ñ¡ô¥€€¬(€€€€‘í‘½ÍÍ¥•É	åÑ•Ì€ôôô¹Õ±°€ü€œœ€è€°‘½ÍÍ¥•È¹©Í½¸€ ‘í‘½ÍÍ¥•É	åÑ•Íô‰åÑ•Ì¥õq¹€°(¤ì