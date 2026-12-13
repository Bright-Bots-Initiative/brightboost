/* @vitest-environment node */

/**
 * verify-guard-registry.mjs (#783 / W-16) — two-phase proof on disposable
 * trees. Every case builds its own mkdtemp root and passes it with --root; the
 * real checkout is only ever read (the real-registry case copies its docs).
 */
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const repoRoot = path.resolve(__dirname, "../..");
const script = path.join(repoRoot, "scripts", "verify-guard-registry.mjs");

type Finding = { code: string; path: string; message: string };
type GuardJson = {
  ok: boolean;
  findings: Finding[];
  inventory: {
    guardScripts: string[];
    registryRows: string[];
    omissions: string[];
    requiredChecks: string[];
    contextClaims: { source: string; line: number; contexts: string[] }[];
  };
};

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function makeRoot(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "guard-registry-"));
  tempDirs.push(dir);
  return dir;
}

function write(root: string, rel: string, text: string) {
  const abs = path.join(root, rel);
  mkdirSync(path.dirname(abs), { recursive: true });
  writeFileSync(abs, text, "utf8");
}

function runGuard(args: string[], entry = script) {
  const r = spawnSync(process.execPath, [entry, ...args], {
    encoding: "utf8",
    timeout: 30_000,
  });
  let json: GuardJson | null = null;
  try {
    json = JSON.parse(r.stdout) as GuardJson;
  } catch {
    json = null;
  }
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, json };
}

const CHECKS = ["build-and-test", "db-check", "e2e-flows"];

const quoted = (names: string[]) => names.map((n) => `\`${n}\``).join(", ");

function guardsDoc(
  rows: string[],
  omissions: string[],
  note = "",
  omissionsExtra = "",
): string {
  const registryRows = rows
    .map((p) => `| \`${p}\` | protects | runner | proof | #1 |`)
    .join("\n");
  const omissionRows = omissions
    .map((p) => `| \`${p}\` | library |`)
    .join("\n");
  return `> **Canonical for:** executable guard registry. Last verified against code: 2026-12-07.

# Executable guards

${note}

| Guard | Protects | Runner | Proof | Owning issue |
| ----- | -------- | ------ | ----- | ------------ |
${registryRows}

## Sabotage guards never write your checkout

| Guard | What it breaks | Where |
| ----- | -------------- | ----- |
| \`scripts/verify-only-in-sabotage-table.sh\` | a file | a sandbox |

## Justified omissions (R1-01 inventory)

| Path | Why not a registry row |
| ---- | ---------------------- |
${omissionRows}

${omissionsExtra}

**Out of the R1-01 glob**: \`scripts/docs-check.mjs\`, \`scripts/check-bundle-size.js\`.

## W-16 checklist

Every path from \`scripts/verify-*.{sh,mjs}\` + \`scripts/check-*.sh\` is either a table row above or listed under justified omissions.
`;
}

function ciDoc(required: string[], extraRows: string[] = []): string {
  const rows = [
    ...required.map((c) => `| \`${c}\` | Essential (every PR) | #648 | Yes |`),
    ...extraRows,
  ].join("\n");
  return `# CI jobs

## Required checks on \`main\`

Historically the snippet read \`"contexts":["build-and-test","db-check","review"]\`.

| Check | Tier | Required since | Red blocks merge |
| ----- | ---- | -------------- | ---------------- |
${rows}

| Check | Workflow | Trigger | Status here |
| ----- | -------- | ------- | ----------- |
| \`review\` | PR Review Bot | \`pull_request\` | Reports, not required |
| \`build-only\` | CI/CD | \`push\` | Reports, not required |
`;
}

function branchProtectionDoc(snippet: string[], readback: string[]): string {
  return `# Branch protection

## Verified state (admin readback)

| Setting | Value |
| ------- | ----- |
| \`required_status_checks.contexts[]\` | ${quoted(readback)} |
| \`enforce_admins.enabled\` | \`false\` |

## Required status checks

- \`build-and-test\` — lint and tests
- \`review\` — PR Review Bot job; **not** in the required set
- \`check-bundle-size\` / \`build-only\` — report only

## Optional: GitHub API template (do not run verbatim)

\`\`\`bash
gh api repos/:owner/:repo/branches/main/protection \\
  --method PUT \\
  --field required_status_checks='{"strict":false,"contexts":${JSON.stringify(snippet)}}' \\
  --field enforce_admins=true
\`\`\`
`;
}

type FixtureOpts = {
  scripts?: string[];
  rows?: string[];
  omissions?: string[];
  note?: string;
  omissionsExtra?: string;
  required?: string[];
  requiredExtraRows?: string[];
  snippet?: string[];
  readback?: string[];
};

const DEFAULT_SCRIPTS = [
  "verify-a.sh",
  "verify-b.mjs",
  "check-c.sh",
  "check-todos.sh",
  "verify-lib-core.mjs",
  // Out of the glob: must never be demanded as rows.
  "check-bundle-size.js",
  "docs-check.mjs",
  "verify-shared.d.mts",
  "run-thing.sh",
  "lib/verify-nested.mjs",
];
const DEFAULT_ROWS = [
  "scripts/verify-a.sh",
  "scripts/verify-b.mjs",
  "scripts/check-c.sh",
  "scripts/check-todos.sh",
];
const DEFAULT_OMISSIONS = ["scripts/verify-lib-core.mjs"];

function makeFixture(opts: FixtureOpts = {}): string {
  const root = makeRoot();
  for (const name of opts.scripts ?? DEFAULT_SCRIPTS) {
    write(root, `scripts/${name}`, "exit 0\n");
  }
  write(
    root,
    "docs/ops/guards.md",
    guardsDoc(
      opts.rows ?? DEFAULT_ROWS,
      opts.omissions ?? DEFAULT_OMISSIONS,
      opts.note,
      opts.omissionsExtra,
    ),
  );
  write(
    root,
    "docs/ops/ci.md",
    ciDoc(opts.required ?? CHECKS, opts.requiredExtraRows),
  );
  write(
    root,
    "docs/ops/branch-protection.md",
    branchProtectionDoc(opts.snippet ?? CHECKS, opts.readback ?? CHECKS),
  );
  return root;
}

function codesAndPaths(json: GuardJson | null) {
  return (json?.findings ?? []).map((f) => [f.code, f.path]);
}

describe("verify-guard-registry: W-16 both directions (#783)", () => {
  it("healthy: every glob match accounted for, every entry exists → exit 0, no findings", () => {
    const root = makeFixture();
    const r = runGuard(["--json", "--root", root]);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.json?.ok).toBe(true);
    expect(r.json?.findings).toEqual([]);
    // Out-of-glob, nested and other-table paths are not in scope.
    expect(r.json?.inventory.guardScripts).toEqual([
      "scripts/check-c.sh",
      "scripts/check-todos.sh",
      "scripts/verify-a.sh",
      "scripts/verify-b.mjs",
      "scripts/verify-lib-core.mjs",
    ]);
    expect(r.json?.inventory.registryRows).toEqual(DEFAULT_ROWS);
    expect(r.json?.inventory.omissions).toEqual(DEFAULT_OMISSIONS);
  });

  it("unregistered stub scripts/check-nothing.sh → exit 1, GR-001 naming it; removing it restores exit 0", () => {
    const root = makeFixture({
      scripts: [...DEFAULT_SCRIPTS, "check-nothing.sh"],
    });
    const red = runGuard(["--json", "--root", root]);
    expect(red.status, red.stdout + red.stderr).toBe(1);
    expect(codesAndPaths(red.json)).toEqual([
      ["GR-001", "scripts/check-nothing.sh"],
    ]);

    rmSync(path.join(root, "scripts/check-nothing.sh"));
    const green = runGuard(["--json", "--root", root]);
    expect(green.status, green.stdout + green.stderr).toBe(0);
    expect(green.json?.findings).toEqual([]);
  });

  it("row or omission naming a missing file → exit 1, GR-002 naming each path", () => {
    const root = makeFixture({
      rows: [...DEFAULT_ROWS, "scripts/verify-deleted.sh"],
      omissions: [...DEFAULT_OMISSIONS, "scripts/verify-deleted-lib.mjs"],
    });
    const r = runGuard(["--json", "--root", root]);
    expect(r.status, r.stdout + r.stderr).toBe(1);
    expect(codesAndPaths(r.json)).toEqual([
      ["GR-002", "scripts/verify-deleted.sh"],
      ["GR-002", "scripts/verify-deleted-lib.mjs"],
    ]);
    expect(r.json?.findings[0].message).toMatch(/registry row at/);
    expect(r.json?.findings[1].message).toMatch(/justified omission at/);
  });

  it("an omission alone accounts for a glob match (no row needed)", () => {
    const root = makeFixture({
      rows: DEFAULT_ROWS.filter((p) => p !== "scripts/check-c.sh"),
      omissions: [...DEFAULT_OMISSIONS, "scripts/check-c.sh"],
    });
    const r = runGuard(["--json", "--root", root]);
    expect(r.status, r.stdout + r.stderr).toBe(0);
  });
});

describe("verify-guard-registry: only live tables count (#783 review)", () => {
  const fencedTable = [
    "```markdown",
    "| Path | Why not a registry row |",
    "| ---- | ---------------------- |",
    "| `scripts/verify-fenced.sh` | example inside a code fence |",
    "```",
  ].join("\n");
  const commentedTable = [
    "<!--",
    "| Path | Why not a registry row |",
    "| ---- | ---------------------- |",
    "| `scripts/verify-commented.sh` | commented out |",
    "-->",
  ].join("\n");

  it("a full Path table inside a code fence is not an omission → GR-001 for its path", () => {
    const root = makeFixture({
      scripts: [...DEFAULT_SCRIPTS, "verify-fenced.sh"],
      omissionsExtra: fencedTable,
    });
    const r = runGuard(["--json", "--root", root]);
    expect(r.status, r.stdout + r.stderr).toBe(1);
    expect(codesAndPaths(r.json)).toEqual([
      ["GR-001", "scripts/verify-fenced.sh"],
    ]);
  });

  it("a full Path table inside an HTML comment is not an omission → GR-001 for its path", () => {
    const root = makeFixture({
      scripts: [...DEFAULT_SCRIPTS, "verify-commented.sh"],
      omissionsExtra: commentedTable,
    });
    const r = runGuard(["--json", "--root", root]);
    expect(r.status, r.stdout + r.stderr).toBe(1);
    expect(codesAndPaths(r.json)).toEqual([
      ["GR-001", "scripts/verify-commented.sh"],
    ]);
  });

  it("an empty registry table → exit 2; an empty omissions table is allowed", () => {
    const emptyRegistry = makeFixture({ rows: [] });
    const r = runGuard(["--json", "--root", emptyRegistry]);
    expect(r.status, r.stdout + r.stderr).toBe(2);
    expect(r.json).toBeNull();
    expect(r.stderr).toMatch(
      /registry table at docs\/ops\/guards\.md:\d+ has no rows/,
    );

    const noOmissions = makeFixture({
      rows: [...DEFAULT_ROWS, "scripts/verify-lib-core.mjs"],
      omissions: [],
    });
    const ok = runGuard(["--json", "--root", noOmissions]);
    expect(ok.status, ok.stdout + ok.stderr).toBe(0);
    expect(ok.json?.inventory.omissions).toEqual([]);
  });

  it("runs as main when invoked through a symlink (never a silent exit 0)", () => {
    const root = makeFixture({
      scripts: [...DEFAULT_SCRIPTS, "check-nothing.sh"],
    });
    const linkDir = makeRoot();
    const link = path.join(linkDir, "verify-guard-registry-link.mjs");
    symlinkSync(script, link);
    const r = runGuard(["--json", "--root", root], link);
    expect(r.status, r.stdout + r.stderr).toBe(1);
    expect(codesAndPaths(r.json)).toEqual([
      ["GR-001", "scripts/check-nothing.sh"],
    ]);
  });
});

describe("verify-guard-registry: both states of the check-todos.sh removal (#972)", () => {
  const withoutTodos = DEFAULT_SCRIPTS.filter((s) => s !== "check-todos.sh");
  const rowsWithoutTodos = DEFAULT_ROWS.filter(
    (p) => p !== "scripts/check-todos.sh",
  );
  const note =
    "The `scripts/check-todos.sh` row was removed on 2026-11-23 (#766) and the script deleted.";

  it("after: script deleted, row replaced by a dated prose note → exit 0", () => {
    const root = makeFixture({
      scripts: withoutTodos,
      rows: rowsWithoutTodos,
      note,
    });
    const r = runGuard(["--json", "--root", root]);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.json?.inventory.registryRows).not.toContain(
      "scripts/check-todos.sh",
    );
  });

  it("half-done: script deleted but its row kept → GR-002", () => {
    const root = makeFixture({ scripts: withoutTodos });
    const r = runGuard(["--json", "--root", root]);
    expect(r.status, r.stdout + r.stderr).toBe(1);
    expect(codesAndPaths(r.json)).toEqual([
      ["GR-002", "scripts/check-todos.sh"],
    ]);
  });

  it("half-done: row replaced by the prose note but script kept → GR-001 (prose is not a row)", () => {
    const root = makeFixture({ rows: rowsWithoutTodos, note });
    const r = runGuard(["--json", "--root", root]);
    expect(r.status, r.stdout + r.stderr).toBe(1);
    expect(codesAndPaths(r.json)).toEqual([
      ["GR-001", "scripts/check-todos.sh"],
    ]);
  });
});

describe("verify-guard-registry: required-check claims agree (GR-003)", () => {
  it("healthy fixture reads both claims; `review` in prose and enforce_admins are ignored", () => {
    const root = makeFixture();
    const r = runGuard(["--json", "--root", root]);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.json?.inventory.requiredChecks).toEqual(CHECKS);
    expect(r.json?.inventory.contextClaims.map((c) => c.source)).toEqual([
      "API snippet contexts array",
      "readback contexts row",
    ]);
  });

  it("snippet drops e2e-flows → GR-003 naming the missing check", () => {
    const root = makeFixture({ snippet: ["build-and-test", "db-check"] });
    const r = runGuard(["--json", "--root", root]);
    expect(r.status, r.stdout + r.stderr).toBe(1);
    expect(codesAndPaths(r.json)).toEqual([
      ["GR-003", "docs/ops/branch-protection.md"],
    ]);
    expect(r.json?.findings[0].message).toMatch(/API snippet/);
    expect(r.json?.findings[0].message).toMatch(
      /missing: e2e-flows; extra: \(none\)/,
    );
  });

  it("readback row gains review → GR-003 naming the extra check", () => {
    const root = makeFixture({ readback: [...CHECKS, "review"] });
    const r = runGuard(["--json", "--root", root]);
    expect(r.status, r.stdout + r.stderr).toBe(1);
    expect(codesAndPaths(r.json)).toEqual([
      ["GR-003", "docs/ops/branch-protection.md"],
    ]);
    expect(r.json?.findings[0].message).toMatch(/readback contexts row/);
    expect(r.json?.findings[0].message).toMatch(
      /missing: \(none\); extra: review/,
    );
  });

  it("ci.md required table loses a row while both claims agree → one GR-003 on ci.md", () => {
    const root = makeFixture({ required: ["build-and-test", "db-check"] });
    const r = runGuard(["--json", "--root", root]);
    expect(r.status, r.stdout + r.stderr).toBe(1);
    expect(codesAndPaths(r.json)).toEqual([["GR-003", "docs/ops/ci.md"]]);
    expect(r.json?.findings[0].message).toMatch(
      /missing: e2e-flows; extra: \(none\)/,
    );
  });

  it("a Red blocks merge = No row is not required → exit 0", () => {
    const root = makeFixture({
      requiredExtraRows: ["| `review` | Extended | n/a | No |"],
    });
    const r = runGuard(["--json", "--root", root]);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.json?.inventory.requiredChecks).toEqual(CHECKS);
  });

  it("a Red blocks merge value other than Yes/No → exit 2", () => {
    const root = makeFixture({
      requiredExtraRows: ["| `review` | Extended | n/a | Sometimes |"],
    });
    const r = runGuard(["--json", "--root", root]);
    expect(r.status, r.stdout + r.stderr).toBe(2);
    expect(r.stderr).toMatch(/must be Yes or No/);
  });
});

describe("verify-guard-registry: malformed input is exit 2, never a pass", () => {
  function expectExit2(root: string, pattern: RegExp) {
    const r = runGuard(["--json", "--root", root]);
    expect(r.status, r.stdout + r.stderr).toBe(2);
    expect(r.json).toBeNull();
    expect(r.stderr).toMatch(pattern);
  }

  it("registry table header missing", () => {
    const root = makeFixture();
    const p = path.join(root, "docs/ops/guards.md");
    writeFileSync(
      p,
      readFileSync(p, "utf8").replace(
        "| Guard | Protects | Runner |",
        "| Script | Protects | Runner |",
      ),
    );
    expectExit2(root, /expected exactly one registry table/);
  });

  it("registry row whose first cell is not one backticked path", () => {
    const root = makeFixture();
    const p = path.join(root, "docs/ops/guards.md");
    writeFileSync(
      p,
      readFileSync(p, "utf8").replace(
        "| `scripts/verify-a.sh` |",
        "| scripts/verify-a.sh (see below) |",
      ),
    );
    expectExit2(root, /first cell must be exactly one backticked path/);
  });

  it("Justified omissions section missing", () => {
    const root = makeFixture();
    const p = path.join(root, "docs/ops/guards.md");
    writeFileSync(
      p,
      readFileSync(p, "utf8").replace(
        "## Justified omissions (R1-01 inventory)",
        "## Notes",
      ),
    );
    expectExit2(root, /Justified omissions/);
  });

  it("guards.md missing", () => {
    const root = makeFixture();
    rmSync(path.join(root, "docs/ops/guards.md"));
    expectExit2(root, /cannot read docs\/ops\/guards\.md/);
  });

  it("no contexts array inside a code block in branch-protection.md", () => {
    const root = makeFixture();
    write(
      root,
      "docs/ops/branch-protection.md",
      branchProtectionDoc(CHECKS, CHECKS).replace(/```bash[\s\S]*```\n/, ""),
    );
    expectExit2(root, /no "contexts":\[…\] array inside a code block/);
  });

  it("unknown flag", () => {
    const r = runGuard(["--bogus"]);
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/unknown flag: --bogus/);
  });
});

describe("verify-guard-registry: the real registry (copied, never mutated)", () => {
  it("real docs + real scripts/ listing are healthy; a stub and a stale row each turn it red", () => {
    const root = makeRoot();
    for (const rel of [
      "docs/ops/guards.md",
      "docs/ops/ci.md",
      "docs/ops/branch-protection.md",
    ]) {
      mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
      copyFileSync(path.join(repoRoot, rel), path.join(root, rel));
    }
    for (const entry of readdirSync(path.join(repoRoot, "scripts"), {
      withFileTypes: true,
    })) {
      if (entry.isFile()) write(root, `scripts/${entry.name}`, "");
    }

    const healthy = runGuard(["--json", "--root", root]);
    expect(healthy.status, healthy.stdout + healthy.stderr).toBe(0);
    expect(healthy.json?.inventory.registryRows).toContain(
      "scripts/verify-guard-registry.mjs",
    );

    write(root, "scripts/check-nothing.sh", "exit 0\n");
    const unregistered = runGuard(["--json", "--root", root]);
    expect(unregistered.status).toBe(1);
    expect(codesAndPaths(unregistered.json)).toEqual([
      ["GR-001", "scripts/check-nothing.sh"],
    ]);
    rmSync(path.join(root, "scripts/check-nothing.sh"));

    const guards = path.join(root, "docs/ops/guards.md");
    const text = readFileSync(guards, "utf8");
    const anchor = text
      .split("\n")
      .find((l) => l.startsWith("| `scripts/verify-guard-registry.mjs`"));
    expect(anchor).toBeDefined();
    writeFileSync(
      guards,
      text.replace(
        `${anchor}\n`,
        `${anchor}\n| \`scripts/verify-does-not-exist.sh\` | x | y | z | #0 |\n`,
      ),
    );
    const stale = runGuard(["--json", "--root", root]);
    expect(stale.status).toBe(1);
    expect(codesAndPaths(stale.json)).toEqual([
      ["GR-002", "scripts/verify-does-not-exist.sh"],
    ]);
  });
});
