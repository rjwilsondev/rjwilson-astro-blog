import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const apiRoot = path.resolve(scriptDir, "..");

/** Reserved D1 migration numbers. Gaps inside a range are allowed. */
export const MIGRATION_RANGES = [
  { name: "foundation", min: 1, max: 99 },
  { name: "comments", min: 100, max: 199 },
  { name: "contact", min: 200, max: 299 },
  { name: "reactions", min: 300, max: 399 },
  { name: "views", min: 400, max: 499 },
  { name: "cross-feature", min: 900, max: 999 },
];

const FILE_NAME = /^(\d{4})_([a-z0-9]+(?:_[a-z0-9]+)*)\.sql$/;

export function rangeFor(number) {
  return MIGRATION_RANGES.find(
    (range) => number >= range.min && number <= range.max,
  );
}

/**
 * @param {string[]} filenames file names only, not paths
 * @returns {{ ok: boolean, errors: string[], migrations: { name: string, number: number, range: string | null }[] }}
 */
export function checkMigrationNames(filenames) {
  const errors = [];
  const seen = new Map();
  const migrations = [];

  if (filenames.length === 0) {
    errors.push("No migration files found.");
  }

  for (const name of filenames) {
    const match = FILE_NAME.exec(name);
    if (!match) {
      errors.push(
        `${name}: use NNNN_snake_case.sql with a zero-padded number, so lexicographic order matches numeric order.`,
      );
      continue;
    }
    const number = Number(match[1]);
    const previous = seen.get(number);
    if (previous) {
      errors.push(
        `${name}: duplicate number ${match[1]} (also used by ${previous}).`,
      );
    } else {
      seen.set(number, name);
    }
    const range = rangeFor(number);
    if (!range) {
      errors.push(
        `${name}: ${match[1]} is outside the reserved ranges (0001-0099, 0100-0199, 0200-0299, 0300-0399, 0400-0499, 0900-0999).`,
      );
    }
    migrations.push({ name, number, range: range?.name ?? null });
  }

  migrations.sort((left, right) => left.number - right.number);
  const sortedNames = migrations.map((migration) => migration.name);
  const lexical = [...sortedNames].sort();
  if (sortedNames.join("\n") !== lexical.join("\n")) {
    errors.push(
      "Zero-padded names must sort the same way numerically and lexicographically.",
    );
  }

  return { ok: errors.length === 0, errors, migrations };
}

/**
 * @param {string} nameStatus `git diff --name-status` output
 * @returns {string[]}
 */
export function editedMigrationErrors(nameStatus) {
  const errors = [];
  for (const line of nameStatus.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const [status, file = ""] = trimmed.split(/\s+/, 2);
    if (!file.includes("migrations/") || !file.endsWith(".sql")) continue;
    if (status.startsWith("A")) continue;
    const base = path.basename(file);
    if (status.startsWith("M")) {
      errors.push(
        `${base}: an existing migration was edited. Add a new file instead.`,
      );
    } else if (status.startsWith("D")) {
      errors.push(
        `${base}: an existing migration was deleted. Applied files stay in the folder.`,
      );
    } else if (status.startsWith("R")) {
      errors.push(
        `${base}: an existing migration was renamed. Applied names stay stable.`,
      );
    }
  }
  return errors;
}

export function listMigrationFiles(directory) {
  return readdirSync(directory)
    .filter((name) => name.endsWith(".sql"))
    .sort();
}

function readFlag(args, name) {
  const index = args.indexOf(name);
  if (index === -1) return undefined;
  return args[index + 1];
}

function gitNameStatus(against) {
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], {
    cwd: apiRoot,
    encoding: "utf8",
  }).trim();
  return execFileSync(
    "git",
    [
      "diff",
      "--name-status",
      "--find-renames",
      against,
      "--",
      "apps/api/migrations",
    ],
    { cwd: root, encoding: "utf8" },
  );
}

function main() {
  const args = process.argv.slice(2);
  const directory = path.resolve(
    apiRoot,
    readFlag(args, "--dir") ?? "migrations",
  );
  const against = readFlag(args, "--against");
  const names = listMigrationFiles(directory);
  const checked = checkMigrationNames(names);
  const errors = [...checked.errors];
  if (against) {
    try {
      errors.push(...editedMigrationErrors(gitNameStatus(against)));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      errors.push(`Could not compare migrations with ${against}: ${message}`);
    }
  }
  if (errors.length > 0) {
    for (const error of errors) {
      console.error(error);
    }
    process.exit(1);
  }
  const summary = checked.migrations
    .map((migration) => `${migration.name} (${migration.range})`)
    .join(", ");
  console.log(`Migration check passed: ${summary}`);
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : "";
if (entry === fileURLToPath(import.meta.url)) {
  main();
}
