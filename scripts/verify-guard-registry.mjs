#!/usr/bin/env node
/**
 * verify-guard-registry — execute the W-16 invariant of docs/ops/guards.md
 * (#783), and keep the two documents that name the required status checks
 * consistent with each other.
 *
 * Findings (exit 1):
 *   GR-001  a path matching scripts/verify-*.{sh,mjs} or scripts/check-*.sh has
 *           neither a registry row nor a Justified omissions entry
 *   GR-002  a registry row or Justified omissions entry names a path that does
 *           not exist (a row that outlived its script)
 *   GR-003  a `contexts` claim in docs/ops/branch-protection.md (the API
 *           snippet array, or the readback row) differs from the checks marked
 *           "Red blocks merge: Yes" in the Required checks table of
 *           docs/ops/ci.md. The finding names the file that drifted: ci.md when
 *           every branch-protection claim agrees and none matches the table,
 *           otherwise branch-protection.md, once per disagreeing claim.
 *
 * Exit 0 = clean, 1 = findings, 2 = internal / usage error: a document or
 * table is missing, a row cannot be parsed, or the registry table, the glob
 * expansion, the required set or a contexts claim is empty. The Justified
 * omissions table may be empty. An unreadable registry is never reported as
 * an empty, healthy one.
 *
 * Only Markdown tables outside code fences and HTML comments are read. Prose
 * that mentions a script — a dated removal note, the "Out of the R1-01 glob"
 * line — is neither a row nor an omission. Only the `contexts` claims are
 * compared: the bullet list under "Required status checks" and every other
 * branch-protection setting (including `enforce_admins`) are deliberately not
 * parsed.
 *
 * Known limitation: a `"contexts":[…]` array is read only when it sits on one
 * line inside a code fence. An array split across lines is not seen; if that
 * leaves no array at all the guard exits 2, but next to another one-line
 * array it would be skipped.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(__dirname, "..");

export const EXIT_OK = 0;
export const EXIT_FINDINGS = 1;
export const EXIT_INTERNAL = 2;

export const GUARDS_DOC = "docs/ops/guards.md";
export const BRANCH_PROTECTION_DOC = "docs/ops/branch-protection.md";
export const CI_DOC = "docs/ops/ci.md";

/** The W-16 / R1-01 glob: top-level `scripts/` only, as in guards.md. */
export const GUARD_SCRIPT_PATTERNS = [
  /^verify-.*\.(?:sh|mjs)$/,
  /^check-.*\.sh$/,
];

const READBACK_CONTEXTS_KEY = "`required_status_checks.contexts[]`";

/**
 * @typedef {{ code: string, path: string, message: string }} Finding
 * @typedef {{ line: number, cells: string[] }} TableRow
 * @typedef {{ line: number, heading: string, header: string[], rows: TableRow[] }} Table
 */

/** Could not check (exit 2). */
class CannotRun extends Error {}

/** @param {unknown} err */
function messageOf(err) {
  return err instanceof Error ? err.message : String(err);
}

/**
 * @param {string} root
 * @param {string} rel
 */
function readDoc(root, rel) {
  const abs = path.join(root, rel);
  let text;
  try {
    text = fs.readFileSync(abs, "utf8");
  } catch (err) {
    throw new CannotRun(`cannot read ${rel}: ${messageOf(err)}`);
  }
  return text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
}

/** @param {string} line */
function isTableLine(line) {
  return line.trim().startsWith("|");
}

/** @param {string} line */
function isSeparatorLine(line) {
  return /^\|?(\s*:?-{3,}:?\s*\|)*\s*:?-{3,}:?\s*\|?$/.test(line.trim());
}

/** @param {string} line */
export function splitCells(line) {
  let body = line.trim();
  if (body.startsWith("|")) body = body.slice(1);
  if (body.endsWith("|") && !body.endsWith("\\|")) body = body.slice(0, -1);
  return body.split(/(?<!\\)\|/).map((cell) => cell.trim());
}

/**
 * Every Markdown table outside code fences and HTML comments, with the nearest
 * heading above it. A line that opens `<!--` without closing it starts a
 * comment that runs to the first line containing `-->`; both lines and
 * everything between them are skipped (an unclosed comment hides the rest of
 * the document, which then fails loudly for a missing table).
 * @param {string} text
 * @returns {{ tables: Table[], fencedLines: { line: number, text: string }[] }}
 */
export function parseMarkdown(text) {
  const lines = text.split("\n");
  /** @type {Table[]} */
  const tables = [];
  /** @type {{ line: number, text: string }[]} */
  const fencedLines = [];
  let fence = null;
  let inComment = false;
  let heading = "";
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (inComment) {
      if (line.includes("-->")) inComment = false;
      continue;
    }
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fence) {
      if (
        fenceMatch &&
        fenceMatch[1][0] === fence[0] &&
        fenceMatch[1].length >= fence.length
      ) {
        fence = null;
      } else {
        fencedLines.push({ line: i + 1, text: line });
      }
      continue;
    }
    if (fenceMatch) {
      fence = fenceMatch[1];
      continue;
    }
    const commentStart = line.indexOf("<!--");
    if (commentStart !== -1) {
      if (!line.includes("-->", commentStart + 4)) inComment = true;
      continue;
    }
    const headingMatch = line.match(/^#{1,6}\s+(.*?)\s*#*\s*$/);
    if (headingMatch) {
      heading = headingMatch[1];
      continue;
    }
    if (
      isTableLine(line) &&
      i + 1 < lines.length &&
      isSeparatorLine(lines[i + 1])
    ) {
      /** @type {Table} */
      const table = {
        line: i + 1,
        heading,
        header: splitCells(line),
        rows: [],
      };
      let j = i + 2;
      while (j < lines.length && isTableLine(lines[j])) {
        table.rows.push({ line: j + 1, cells: splitCells(lines[j]) });
        j++;
      }
      tables.push(table);
      i = j - 1;
    }
  }
  return { tables, fencedLines };
}

/**
 * The first cell of a registry or omissions row: exactly one backticked,
 * repo-relative path. Anything else is a malformed registry (exit 2), never a
 * silently skipped row.
 * @param {string} cell
 * @param {string} where
 */
function parsePathCell(cell, where) {
  const m = cell.match(/^`([^`]+)`$/);
  if (!m) {
    throw new CannotRun(
      `${where}: first cell must be exactly one backticked path, got ${JSON.stringify(cell)}`,
    );
  }
  const rel = m[1].trim();
  if (
    rel.length === 0 ||
    rel.includes("\\") ||
    path.posix.isAbsolute(rel) ||
    rel.split("/").some((seg) => seg === ".." || seg === "." || seg === "")
  ) {
    throw new CannotRun(
      `${where}: ${JSON.stringify(rel)} is not a repo-relative path`,
    );
  }
  return rel;
}

/**
 * @param {Table[]} tables
 * @param {(t: Table) => boolean} predicate
 * @param {string} label
 */
function exactlyOneTable(tables, predicate, label) {
  const hits = tables.filter(predicate);
  if (hits.length !== 1) {
    throw new CannotRun(`expected exactly one ${label}, found ${hits.length}`);
  }
  return hits[0];
}

/**
 * Parse docs/ops/guards.md into registry rows and justified omissions.
 * @param {string} text
 */
export function parseGuardRegistry(text) {
  const { tables } = parseMarkdown(text);
  const registry = exactlyOneTable(
    tables,
    (t) => t.header[0] === "Guard" && t.header.includes("Runner"),
    `registry table (header "Guard | … | Runner | …") in ${GUARDS_DOC}`,
  );
  const omissionsTable = exactlyOneTable(
    tables,
    (t) => /^Justified omissions\b/.test(t.heading) && t.header[0] === "Path",
    `"Path" table under "Justified omissions" in ${GUARDS_DOC}`,
  );
  if (registry.rows.length === 0) {
    throw new CannotRun(
      `registry table at ${GUARDS_DOC}:${registry.line} has no rows`,
    );
  }
  const rows = registry.rows.map((r) => ({
    line: r.line,
    path: parsePathCell(
      r.cells[0] ?? "",
      `${GUARDS_DOC}:${r.line} (registry row)`,
    ),
  }));
  const omissions = omissionsTable.rows.map((r) => ({
    line: r.line,
    path: parsePathCell(
      r.cells[0] ?? "",
      `${GUARDS_DOC}:${r.line} (justified omission)`,
    ),
  }));
  return { rows, omissions };
}

/**
 * Expand the W-16 glob from the filesystem.
 * @param {string} root
 */
export function listGuardScripts(root) {
  const dir = path.join(root, "scripts");
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    throw new CannotRun(`cannot list scripts/: ${messageOf(err)}`);
  }
  const matches = entries
    .filter((e) => e.isFile() || e.isSymbolicLink())
    .map((e) => e.name)
    .filter((name) => GUARD_SCRIPT_PATTERNS.some((re) => re.test(name)))
    .map((name) => `scripts/${name}`)
    .sort();
  if (matches.length === 0) {
    throw new CannotRun(
      "no path matches scripts/verify-*.{sh,mjs} or scripts/check-*.sh",
    );
  }
  return matches;
}

/**
 * @param {string} cell
 * @returns {string[]}
 */
function backtickedTokens(cell) {
  return [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1].trim());
}

/**
 * The Check column of the "Required checks on `main`" table in ci.md, for rows
 * whose "Red blocks merge" cell is Yes. The same section also holds the
 * "Everything else that reports on a PR" table (header `Check | Workflow | …`);
 * only the table with a "Red blocks merge" column is the required-set claim.
 * @param {string} text
 */
export function parseRequiredChecksTable(text) {
  const { tables } = parseMarkdown(text);
  const table = exactlyOneTable(
    tables,
    (t) =>
      /^Required checks on\b/.test(t.heading) &&
      t.header[0] === "Check" &&
      t.header.includes("Red blocks merge"),
    `"Check | … | Red blocks merge" table under "Required checks on \`main\`" in ${CI_DOC}`,
  );
  const blocksColumn = table.header.indexOf("Red blocks merge");
  /** @type {string[]} */
  const checks = [];
  for (const r of table.rows) {
    const tokens = backtickedTokens(r.cells[0] ?? "");
    if (tokens.length !== 1) {
      throw new CannotRun(
        `${CI_DOC}:${r.line}: Check cell must be exactly one backticked name, got ${JSON.stringify(r.cells[0])}`,
      );
    }
    const blocks = (r.cells[blocksColumn] ?? "").trim();
    if (/^yes$/i.test(blocks)) {
      checks.push(tokens[0]);
    } else if (!/^no$/i.test(blocks)) {
      throw new CannotRun(
        `${CI_DOC}:${r.line}: "Red blocks merge" must be Yes or No, got ${JSON.stringify(blocks)}`,
      );
    }
  }
  if (checks.length === 0) {
    throw new CannotRun(
      `required checks table at ${CI_DOC}:${table.line} has no row with "Red blocks merge" = Yes`,
    );
  }
  return { line: table.line, checks };
}

/**
 * Every `contexts` claim in branch-protection.md: each `"contexts":[…]` array
 * inside a code fence (the API snippet) and the readback table row.
 * @param {string} text
 * @returns {{ source: string, line: number, contexts: string[] }[]}
 */
export function parseContextClaims(text) {
  const { tables, fencedLines } = parseMarkdown(text);
  /** @type {{ source: string, line: number, contexts: string[] }[]} */
  const claims = [];
  for (const { line, text: lineText } of fencedLines) {
    for (const m of lineText.matchAll(/"contexts"\s*:\s*(\[[^\]]*\])/g)) {
      let parsed;
      try {
        parsed = JSON.parse(m[1]);
      } catch (err) {
        throw new CannotRun(
          `${BRANCH_PROTECTION_DOC}:${line}: contexts array is not JSON: ${messageOf(err)}`,
        );
      }
      if (!Array.isArray(parsed) || parsed.some((c) => typeof c !== "string")) {
        throw new CannotRun(
          `${BRANCH_PROTECTION_DOC}:${line}: contexts must be an array of strings`,
        );
      }
      claims.push({
        source: "API snippet contexts array",
        line,
        contexts: parsed,
      });
    }
  }
  if (claims.length === 0) {
    throw new CannotRun(
      `no "contexts":[…] array inside a code block in ${BRANCH_PROTECTION_DOC}`,
    );
  }
  const readbackRows = tables.flatMap((t) =>
    t.rows.filter((r) => r.cells[0] === READBACK_CONTEXTS_KEY),
  );
  if (readbackRows.length !== 1) {
    throw new CannotRun(
      `expected exactly one ${READBACK_CONTEXTS_KEY} table row in ${BRANCH_PROTECTION_DOC}, found ${readbackRows.length}`,
    );
  }
  const readback = readbackRows[0];
  const contexts = backtickedTokens(readback.cells[1] ?? "");
  if (contexts.length === 0) {
    throw new CannotRun(
      `${BRANCH_PROTECTION_DOC}:${readback.line}: readback contexts row names no check`,
    );
  }
  claims.push({
    source: "readback contexts row",
    line: readback.line,
    contexts,
  });
  return claims;
}

/**
 * @param {string} root
 * @param {string} rel
 */
function isExistingFile(root, rel) {
  try {
    return fs.statSync(path.join(root, rel)).isFile();
  } catch {
    return false;
  }
}

/**
 * @param {string[]} values
 */
function formatList(values) {
  return values.length === 0 ? "(none)" : values.join(", ");
}

/**
 * @param {string[]} a
 * @param {string[]} b
 */
function sameSet(a, b) {
  const left = new Set(a);
  const right = new Set(b);
  return left.size === right.size && [...left].every((x) => right.has(x));
}

/**
 * Elements of `from` absent from `of`.
 * @param {string[]} from
 * @param {string[]} of
 */
function without(from, of) {
  const exclude = new Set(of);
  return [...new Set(from)].filter((x) => !exclude.has(x));
}

/**
 * Run every check against a repository root.
 * @param {string} root
 * @returns {{ findings: Finding[], inventory: Record<string, unknown> }}
 */
export function runChecks(root) {
  /** @type {Finding[]} */
  const findings = [];

  const { rows, omissions } = parseGuardRegistry(readDoc(root, GUARDS_DOC));
  const guardScripts = listGuardScripts(root);

  const accounted = new Set([...rows, ...omissions].map((e) => e.path));
  for (const script of guardScripts) {
    if (!accounted.has(script)) {
      findings.push({
        code: "GR-001",
        path: script,
        message: `matches the W-16 glob but has no registry row and no Justified omissions entry in ${GUARDS_DOC}`,
      });
    }
  }
  for (const [kind, entries] of /** @type {const} */ ([
    ["registry row", rows],
    ["justified omission", omissions],
  ])) {
    for (const entry of entries) {
      if (!isExistingFile(root, entry.path)) {
        findings.push({
          code: "GR-002",
          path: entry.path,
          message: `${kind} at ${GUARDS_DOC}:${entry.line} names a file that does not exist`,
        });
      }
    }
  }

  const required = parseRequiredChecksTable(readDoc(root, CI_DOC));
  const claims = parseContextClaims(readDoc(root, BRANCH_PROTECTION_DOC));
  const drifted = claims.filter((c) => !sameSet(c.contexts, required.checks));
  const claimsAgree = claims.every((c) =>
    sameSet(c.contexts, claims[0].contexts),
  );
  if (claims.length > 1 && drifted.length === claims.length && claimsAgree) {
    // Every branch-protection claim agrees and none matches: the table drifted.
    const agreed = claims[0].contexts;
    findings.push({
      code: "GR-003",
      path: CI_DOC,
      message:
        `Required checks table at ${CI_DOC}:${required.line} lists [${formatList(required.checks)}] but ` +
        `every contexts claim in ${BRANCH_PROTECTION_DOC} (lines ${claims.map((c) => c.line).join(", ")}) ` +
        `lists [${formatList(agreed)}] (missing: ${formatList(without(agreed, required.checks))}; ` +
        `extra: ${formatList(without(required.checks, agreed))})`,
    });
  } else {
    for (const claim of drifted) {
      findings.push({
        code: "GR-003",
        path: BRANCH_PROTECTION_DOC,
        message:
          `${claim.source} at line ${claim.line} lists [${formatList(claim.contexts)}] but the ` +
          `Required checks table at ${CI_DOC}:${required.line} lists [${formatList(required.checks)}]` +
          ` (missing: ${formatList(without(required.checks, claim.contexts))}; ` +
          `extra: ${formatList(without(claim.contexts, required.checks))})`,
      });
    }
  }

  return {
    findings,
    inventory: {
      guardScripts,
      registryRows: rows.map((r) => r.path),
      omissions: omissions.map((o) => o.path),
      requiredChecks: required.checks,
      contextClaims: claims,
    },
  };
}

/**
 * @param {string[]} argv
 * @returns {{ json: boolean, root: string | null, error: string | null }}
 */
export function parseArgs(argv) {
  const opts = { json: false, root: null, error: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--root") {
      const value = argv[++i];
      if (!value || value.startsWith("-")) {
        return { ...opts, error: "--root requires a path argument" };
      }
      opts.root = value;
    } else if (arg.startsWith("-")) {
      return { ...opts, error: `unknown flag: ${arg}` };
    } else {
      return { ...opts, error: `unexpected argument: ${arg}` };
    }
  }
  return opts;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.error) {
    process.stderr.write(`verify-guard-registry: ${opts.error}\n`);
    return EXIT_INTERNAL;
  }
  const root = path.resolve(opts.root || DEFAULT_ROOT);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    process.stderr.write(
      `verify-guard-registry: --root is not a directory: ${root}\n`,
    );
    return EXIT_INTERNAL;
  }

  let result;
  try {
    result = runChecks(root);
  } catch (err) {
    process.stderr.write(`verify-guard-registry: ${messageOf(err)}\n`);
    return EXIT_INTERNAL;
  }

  const { findings, inventory } = result;
  const ok = findings.length === 0;
  if (opts.json) {
    process.stdout.write(
      JSON.stringify({ ok, findings, inventory }, null, 2) + "\n",
    );
  } else {
    const inv = /** @type {Record<string, string[]>} */ (inventory);
    process.stdout.write("verify-guard-registry (W-16) inventory\n");
    process.stdout.write(`  guard scripts: ${formatList(inv.guardScripts)}\n`);
    process.stdout.write(
      `  registry rows: ${inv.registryRows.length}; justified omissions: ${inv.omissions.length}\n`,
    );
    process.stdout.write(
      `  required checks: ${formatList(inv.requiredChecks)}\n`,
    );
    if (ok) {
      process.stdout.write("No findings.\n");
    } else {
      process.stdout.write(`Findings (${findings.length}):\n`);
      for (const f of findings) {
        process.stdout.write(`  ${f.code}  ${f.path}  ${f.message}\n`);
      }
    }
  }
  return ok ? EXIT_OK : EXIT_FINDINGS;
}

/**
 * Compare real paths: node resolves a symlinked entry point to its target in
 * import.meta.url, so a plain path.resolve() comparison would make a run
 * through a symlink skip main() and exit 0 silently.
 */
function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    return (
      fs.realpathSync(process.argv[1]) ===
      fs.realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return false;
  }
}

if (isMainModule()) {
  // exitCode, not process.exit(): let buffered stdout (--json) flush first.
  process.exitCode = main();
}
