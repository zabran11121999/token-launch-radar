// Token launch radar — entrypoint.
//
// Reads a sealed DefiLlama snapshot, ranks its pre-token protocols by the
// implied value of a launch, and writes the board, the dashboard data, the
// dashboard and screenshots, and finally the dossier — in that order, so
// the dossier always describes exactly what was written.
//
// Usage:
//   node main.ts --input <snapshot file or directory> [--output <dir>]
//   MAKEFUN_OUTPUT_DIR=out node main.ts --input input/snapshot.json
// The input defaults to /input (the grader mounts the snapshot there) and
// the output defaults to /output. Standard library only, no network, fully
// deterministic: two runs write identical bytes.

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { buildDossier } from "./vendor/makefun-board.ts";
import {
  boardIssue,
  buildBoard,
  buildRadar,
  dataScript,
  parseSnapshot,
} from "./lib/model.ts";

const DOSSIER_CAPS = {
  text_max_bytes: 65536,
  screenshots: { max: 4, max_bytes: 524288 },
  dashboard: { max_files: 400, max_bytes: 4194304 },
} as const;

interface Options {
  input: string;
  output: string;
}

function fail(message: string): never {
  throw new Error(`main.ts: ${message}`);
}

function parseArgs(argv: readonly string[]): Options {
  let input = "/input";
  let output = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const takeValue = (flag: string): string => {
      const inline = arg.slice(flag.length + 1);
      if (inline.length > 0) return inline;
      const next = argv[i + 1];
      if (next === undefined) fail(`${flag} needs a value`);
      i++;
      return next;
    };
    if (arg === "--input" || arg.startsWith("--input=")) {
      input = takeValue("--input");
    } else if (arg === "--output" || arg.startsWith("--output=")) {
      output = takeValue("--output");
    } else if (arg === "--help" || arg === "-h") {
      process.stdout.write(
        "usage: node main.ts [--input <file|dir>] [--output <dir>]\n",
      );
      process.exit(0);
    } else {
      fail(`unknown argument: ${arg}`);
    }
  }
  return { input, output };
}

function snapshotPath(input: string): string {
  const target = resolve(input);
  if (!existsSync(target)) fail(`input not found: ${input}`);
  if (statSync(target).isDirectory()) return join(target, "snapshot.json");
  return target;
}

function copyTree(sourceDir: string, targetDir: string): string[] {
  mkdirSync(targetDir, { recursive: true });
  const copied: string[] = [];
  const entries = readdirSync(sourceDir, { withFileTypes: true }).sort(
    (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
  );
  for (const entry of entries) {
    const from = join(sourceDir, entry.name);
    const to = join(targetDir, entry.name);
    if (entry.isDirectory()) {
      copied.push(...copyTree(from, to));
    } else if (entry.isFile()) {
      copyFileSync(from, to);
      copied.push(to);
    }
  }
  return copied;
}

function main(): void {
  const { input, output } = parseArgs(process.argv.slice(2));
  const outDir = resolve(output);
  const here = dirname(new URL(import.meta.url).pathname);

  const snapshot = parseSnapshot(readFileSync(snapshotPath(input), "utf8"));

  const board = buildBoard(snapshot);
  const issue = boardIssue(board, snapshot);
  if (issue !== null) fail(`board failed its own checks: ${issue}`);

  const radar = buildRadar(snapshot);
  const watchlistSize = snapshot.watchlist.length;
  const earlySize = board.filter(
    (row) => !snapshot.watchlist.includes(row.slug),
  ).length;

  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "board.json"), JSON.stringify({ rows: board }));
  writeFileSync(join(outDir, "data.js"), dataScript(radar));

  const dashboardFiles = copyTree(join(here, "dashboard"), join(outDir, "dashboard"));
  const shotFiles = copyTree(join(here, "screenshots"), join(outDir, "screenshots"));

  // The dossier is written last and verbatim: it is a fingerprint of the
  // dashboard and screenshots above, and buildDossier is synchronous —
  // it returns the bytes, it does not promise them.
  const dossier = buildDossier(outDir, DOSSIER_CAPS);
  writeFileSync(join(outDir, "dossier.json"), dossier);

  process.stdout.write(
    `Board rows: ${board.length}; watchlist: ${watchlistSize}; ` +
      `rows: ${board.length}; early: ${earlySize}; live: ${radar.live_size}\n`,
  );
  process.stdout.write(
    `Written to ${outDir}: board.json, data.js, ` +
      `dashboard/ (${dashboardFiles.length} files), ` +
      `screenshots/ (${shotFiles.length} files), dossier.json\n`,
  );
}

main();
