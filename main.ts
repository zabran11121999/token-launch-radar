import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  parseSnapshot,
  buildBoard,
  buildRadar,
  boardIssue,
  dataScript,
} from "./lib/model.ts";
import { buildDossier } from "./vendor/makefun-board.ts";

const SOURCE_ROOT = fileURLToPath(new URL(".", import.meta.url));
const SCREENSHOT_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function fail(message: string, code = 1): never {
  process.stderr.write(`token-radar-01: ${message}\n`);
  process.exit(code);
}

function parseArgs(): { input: string; output: string } {
  let input = "/input";
  let output = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  const args = process.argv.slice(2);

  for (let i = 0; i < args.length; i++) {
    const flag = args[i]!;
    const eq = flag.indexOf('=');
    if (eq > 0 && (flag.startsWith('--input=') || flag.startsWith('--output='))) {
      if (flag.startsWith('--input=')) input = flag.slice('--input='.length);
      else output = flag.slice('--output='.length);
      continue;
    }
    if (flag !== '--input' && flag !== '--output') {
      fail(`Unknown argument: ${flag}. Use --input <file|dir> --output <dir>.`);
    }
    const value = args[++i];
    if (!value || value.startsWith('--')) {
      fail(`Missing value for ${flag}.`);
    }
    if (flag === '--input') input = value;
    else output = value;
  }

  return { input: resolve(input), output: resolve(output) };
}

function snapshotPath(input: string): string {
  let candidate = input;
  try {
    if (statSync(input).isDirectory()) {
      candidate = join(input, "snapshot.json");
    }
    if (!statSync(candidate).isFile()) {
      fail(`Snapshot is not a regular file: ${candidate}`);
    }
    return candidate;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") {
      fail(`Snapshot file does not exist: ${candidate}`, 2);
    }
    throw error;
  }
}

function assetNames(folder: string): string[] {
  return readdirSync(join(SOURCE_ROOT, folder), { withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith("."))
    .map((entry) => entry.name)
    .sort();
}

function copyAssets(folder: string, names: string[], output: string): void {
  const destination = join(output, folder);
  mkdirSync(destination, { recursive: true });
  for (const name of names) {
    copyFileSync(
      join(SOURCE_ROOT, folder, name),
      join(destination, name),
    );
  }
}

async function main(): Promise<void> {
  const { input, output } = parseArgs();
  const snapshot = parseSnapshot(readFileSync(snapshotPath(input), "utf8"));
  const board = buildBoard(snapshot);
  const radar = buildRadar(snapshot);
  const issue = boardIssue(board, snapshot);
  if (issue !== null) fail(issue);

  const dashboard = assetNames("dashboard");
  const screenshots = assetNames("screenshots");
  for (const name of screenshots) {
    if (!SCREENSHOT_NAME.test(name)) {
      fail(`Invalid screenshot name: ${JSON.stringify(name)}`);
    }
  }

  mkdirSync(output, { recursive: true });
  writeFileSync(
    join(output, "board.json"),
    JSON.stringify({ rows: board }) + "\n",
    "utf8",
  );
  writeFileSync(join(output, "data.js"), dataScript(radar), "utf8");
  copyAssets("dashboard", dashboard, output);
  copyAssets("screenshots", screenshots, output);

  if (screenshots.length < 3) {
    fail(`At least 3 screenshots are required; copied ${screenshots.length}.`);
  }

  // buildDossier is synchronous and returns the dossier bytes (Uint8Array):
  // write them verbatim, never JSON.stringify them, or the gate's byte
  // comparison against a rebuild will fail.
  writeFileSync(
    join(output, "dossier.json"),
    buildDossier(output, {
      text_max_bytes: 65536,
      screenshots: { max: 4, max_bytes: 524288 },
      dashboard: { max_files: 400, max_bytes: 4194304 },
    }),
  );

  process.stdout.write(
    `Board rows: ${board.length}; watchlist: ${radar.watchlist_size}; ` +
      `rows: ${radar.rows.length}; early: ${radar.early_size}; ` +
      `live: ${radar.live_size}\n`,
  );
  process.stdout.write(
    `Written to ${output}: board.json, data.js, ` +
      `dashboard/ (${dashboard.length} files), ` +
      `screenshots/ (${screenshots.length} files), dossier.json\n`,
  );
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? error.message : String(error));
});
