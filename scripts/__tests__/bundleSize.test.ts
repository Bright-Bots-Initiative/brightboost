/* @vitest-environment node */
import { afterEach, describe, expect, it } from "vitest";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { gzipSync } from "node:zlib";
import { parse as parseYaml } from "yaml";

const directories: string[] = [];
const repoRoot = path.resolve(__dirname, "../..");
const script = path.resolve(__dirname, "../check-bundle-size.js");
const limit = 400 * 1024 * 1024;
const entryLimit = 135 * 1024;
const localeLimit = 148 * 1024;
const chunkLimit = 125 * 1024;
function fixture() {
  const dir = mkdtempSync(path.join(tmpdir(), "bb-bundle-"));
  directories.push(dir);
  return dir;
}
function file(dir: string, name: string, bytes: number) {
  const target = path.join(dir, name);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, "");
  // Sparse files prove the byte budget without allocating hundreds of MB.
  truncateSync(target, bytes);
}
function write(dir: string, name: string, content: string | Buffer) {
  const target = path.join(dir, name);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
  return Buffer.byteLength(content);
}
/** The compressed size the guard must report for this content. */
const gz = (dir: string, name: string) =>
  gzipSync(readFileSync(path.join(dir, name)), { level: 9 }).length;
// Shaped like a real Vite build: comments, inline scripts and a remote link
// that must not count, then the entry module, a preload and a stylesheet.
const INDEX_HTML = `<!doctype html><html><head>
<!-- <script type="module" src="/assets/old.js"></script> -->
<script id="account-link">if (location.pathname.length < 2) {}</script>
<script>window.flag = "<link rel=stylesheet href=/assets/nope.css>";</script>
<link rel="canonical" href="https://example.org/" />
<script type="module" crossorigin src="/assets/index.js"></script>
<link rel="modulepreload" crossorigin href="/assets/vendor.js">
<link rel="stylesheet" crossorigin href="/assets/index.css">
</head><body><div id="root"></div></body></html>
`;
// A prerendered page loads the same entry plus its route's stylesheet.
const TRY_HTML = INDEX_HTML.replace(
  "</head>",
  '<link rel="stylesheet" crossorigin href="/assets/Try.css">\n</head>',
);
/** A small, healthy build. Returns its total byte count. */
function healthyBuild(dir: string) {
  return [
    write(dir, "index.html", INDEX_HTML),
    write(dir, "try/index.html", TRY_HTML),
    write(dir, "assets/index.js", 'import "./vendor.js";\n'),
    write(dir, "assets/vendor.js", "export const react = 1;\n"),
    write(dir, "assets/index.css", "body{margin:0}\n"),
    write(dir, "assets/Try.css", ".try{margin:0}\n"),
    write(dir, "assets/i18n-Ab12_-cd.js", 'export const en = {"a":"b"};\n'),
    write(dir, "assets/Route.js", "export default function Route(){}\n"),
    write(dir, "assets/Route.css", ".route{color:red}\n"),
    // Copied from public/: a Unity page (its template stylesheet is absent)
    // and loader, plus the bundle report. None of them is an entry document.
    write(
      dir,
      "games/legacy/index.html",
      '<script src="Build/legacy.loader.js"></script><link rel="stylesheet" href="TemplateData/style.css">',
    ),
    write(
      dir,
      "games/legacy/Build/legacy.loader.js",
      "createUnityInstance();\n",
    ),
    write(dir, "bundle-report.html", "<script>window.report = {};</script>\n"),
  ].reduce((sum, bytes) => sum + bytes, 0);
}
function run(dir: string) {
  const result = spawnSync(process.execPath, [script, dir], {
    encoding: "utf8",
  });
  return { status: result.status, output: result.stdout + result.stderr };
}
function lines(output: string, code: string) {
  return output.split("\n").filter((line) => line.startsWith(`${code}:`));
}
afterEach(() =>
  directories
    .splice(0)
    .forEach((dir) => rmSync(dir, { recursive: true, force: true })),
);

describe("the shared local/CI deployment footprint budget (#816)", () => {
  it("passes at the existing 400 MiB CI limit, fails one byte over, then recovers", () => {
    const dir = fixture();
    const app = healthyBuild(dir);
    file(dir, "games/legacy/Build/game.data", limit - app);
    expect(run(dir)).toEqual({
      status: 0,
      output: expect.stringContaining(`BUNDLE_OK: ${limit} bytes`),
    });
    file(dir, "games/legacy/Build/game.data", limit - app + 1);
    expect(run(dir)).toEqual({
      status: 1,
      output: expect.stringContaining(`BUNDLE_TOO_LARGE: ${limit + 1} bytes`),
    });
    file(dir, "games/legacy/Build/game.data", 512);
    expect(run(dir)).toEqual({
      status: 0,
      output: expect.stringContaining(`BUNDLE_OK: ${app + 512} bytes`),
    });
  });
  it("counts small and nested files without rounding each file away", () => {
    const dir = fixture();
    const app = healthyBuild(dir);
    file(dir, "assets/main.js.br", 513);
    file(dir, "nested/data.json", 1);
    expect(run(dir).output).toContain(`BUNDLE_OK: ${app + 514} bytes`);
  });
  it("refuses an absent or empty build", () => {
    const dir = fixture();
    expect(run(path.join(dir, "missing"))).toEqual({
      status: 2,
      output: expect.stringContaining("BUNDLE_READ_ERROR"),
    });
    expect(run(dir)).toEqual({
      status: 1,
      output: expect.stringContaining("BUNDLE_EMPTY"),
    });
  });
});

describe("compressed entry, locale and chunk budgets (#908)", () => {
  it("passes a healthy build and reports every budget", () => {
    const dir = fixture();
    healthyBuild(dir);
    const { status, output } = run(dir);
    expect(status).toBe(0);
    expect(lines(output, "BUNDLE_OK")).toHaveLength(1);
    const tryFiles = [
      "assets/index.js",
      "assets/vendor.js",
      "assets/index.css",
      "assets/Try.css",
    ];
    const tryBytes = tryFiles.reduce((sum, name) => sum + gz(dir, name), 0);
    // The prerendered page loads the most; the Unity page and report are not entry documents.
    expect(lines(output, "BUNDLE_ENTRY_OK")).toEqual([
      `BUNDLE_ENTRY_OK: try/index.html loads ${tryBytes} gzip bytes in 4 files (${tryFiles
        .map((name) => `${name} ${gz(dir, name)}`)
        .join(
          ", ",
        )}), the most of 2 entry documents; limit ${entryLimit} bytes (135 KiB).`,
    ]);
    expect(lines(output, "BUNDLE_LOCALE_OK")).toEqual([
      `BUNDLE_LOCALE_OK: startup locale chunk assets/i18n-Ab12_-cd.js is ${gz(dir, "assets/i18n-Ab12_-cd.js")} gzip bytes; limit ${localeLimit} bytes (148 KiB).`,
    ]);
    expect(lines(output, "BUNDLE_CHUNK_OK")).toEqual([
      expect.stringMatching(
        new RegExp(
          `^BUNDLE_CHUNK_OK: largest other chunk assets/Route\\.(js|css) is \\d+ gzip bytes; limit ${chunkLimit} bytes \\(125 KiB\\)\\.$`,
        ),
      ),
    ]);
  });

  it("measures compressed bytes, not raw bytes", () => {
    const dir = fixture();
    healthyBuild(dir);
    // Far above every limit raw, a few KiB gzipped.
    write(dir, "assets/index.js", "export const tile = 1;\n".repeat(20000));
    write(dir, "assets/Route.css", ".tile{margin:0}\n".repeat(20000));
    const { status, output } = run(dir);
    expect(status).toBe(0);
    expect(lines(output, "BUNDLE_ENTRY_OK")).toEqual([
      expect.stringContaining(
        `(assets/index.js ${gz(dir, "assets/index.js")}, `,
      ),
    ]);
    expect(lines(output, "BUNDLE_CHUNK_OK")).toEqual([
      `BUNDLE_CHUNK_OK: largest other chunk assets/Route.css is ${gz(dir, "assets/Route.css")} gzip bytes; limit ${chunkLimit} bytes (125 KiB).`,
    ]);
  });

  it("fails an oversized entry chunk by name while the total is far below 400 MiB", () => {
    const dir = fixture();
    healthyBuild(dir);
    write(dir, "assets/index.js", randomBytes(entryLimit + 1024));
    const { status, output } = run(dir);
    expect(status).toBe(1);
    expect(lines(output, "BUNDLE_OK")).toHaveLength(1);
    expect(lines(output, "BUNDLE_ENTRY_TOO_LARGE")).toEqual([
      expect.stringMatching(
        new RegExp(
          `^BUNDLE_ENTRY_TOO_LARGE: try/index\\.html loads \\d+ gzip bytes in 4 files \\(assets/index\\.js ${gz(dir, "assets/index.js")}, .*\\), the most of 2 entry documents; 2 exceed ${entryLimit} bytes \\(135 KiB\\)\\.$`,
        ),
      ),
    ]);
    expect(lines(output, "BUNDLE_CHUNK_OK")).toHaveLength(1);
  });

  it("names a prerendered entry document that alone exceeds the budget", () => {
    const dir = fixture();
    healthyBuild(dir);
    write(dir, "assets/Try.css", randomBytes(entryLimit));
    const { status, output } = run(dir);
    expect(status).toBe(1);
    expect(lines(output, "BUNDLE_ENTRY_TOO_LARGE")).toEqual([
      expect.stringMatching(
        /^BUNDLE_ENTRY_TOO_LARGE: try\/index\.html loads .*, the most of 2 entry documents; 1 exceed /,
      ),
    ]);
  });

  it("sums the entry script, its module preloads and stylesheets", () => {
    const dir = fixture();
    healthyBuild(dir);
    const third = Math.ceil(entryLimit / 3) + 1024;
    write(dir, "assets/index.js", randomBytes(third));
    write(dir, "assets/vendor.js", randomBytes(third));
    expect(run(dir).status).toBe(0);
    write(dir, "assets/index.css", randomBytes(third));
    const { status, output } = run(dir);
    expect(status).toBe(1);
    expect(lines(output, "BUNDLE_ENTRY_TOO_LARGE")).toHaveLength(1);
    // Files an entry document loads are never measured again as other chunks.
    expect(lines(output, "BUNDLE_CHUNK_OK")).toEqual([
      expect.stringContaining("largest other chunk assets/Route."),
    ]);
  });

  it("fails each oversized JS, CSS or nested chunk by name", () => {
    const dir = fixture();
    healthyBuild(dir);
    write(dir, "assets/Teacher.js", randomBytes(chunkLimit + 3072));
    write(dir, "assets/Route.css", randomBytes(chunkLimit + 2048));
    write(dir, "assets/js/Big.js", randomBytes(chunkLimit + 1024));
    const { status, output } = run(dir);
    expect(status).toBe(1);
    expect(lines(output, "BUNDLE_ENTRY_OK")).toHaveLength(1);
    expect(lines(output, "BUNDLE_CHUNK_TOO_LARGE")).toEqual(
      ["assets/Teacher.js", "assets/Route.css", "assets/js/Big.js"].map(
        (name) =>
          `BUNDLE_CHUNK_TOO_LARGE: other chunk ${name} is ${gz(dir, name)} gzip bytes; limit ${chunkLimit} bytes (125 KiB).`,
      ),
    );
  });

  it("holds the startup locale chunk to its own budget and requires it", () => {
    const dir = fixture();
    healthyBuild(dir);
    const locale = "assets/i18n-Ab12_-cd.js";
    // Over the other-chunk limit, inside the locale limit.
    write(dir, locale, randomBytes(chunkLimit + 1024));
    let { status, output } = run(dir);
    expect(status).toBe(0);
    expect(lines(output, "BUNDLE_LOCALE_OK")).toHaveLength(1);
    expect(lines(output, "BUNDLE_CHUNK_OK")).toEqual([
      expect.stringContaining("largest other chunk assets/Route."),
    ]);

    write(dir, locale, randomBytes(localeLimit + 1024));
    ({ status, output } = run(dir));
    expect(status).toBe(1);
    expect(lines(output, "BUNDLE_LOCALE_TOO_LARGE")).toEqual([
      `BUNDLE_LOCALE_TOO_LARGE: startup locale chunk ${locale} is ${gz(dir, locale)} gzip bytes; limit ${localeLimit} bytes (148 KiB).`,
    ]);

    // The budget cannot lapse silently when the chunk is renamed or merged.
    rmSync(path.join(dir, locale));
    ({ status, output } = run(dir));
    expect(status).toBe(2);
    expect(lines(output, "BUNDLE_LOCALE_MISSING")).toHaveLength(1);
    expect(lines(output, "BUNDLE_ENTRY_OK")).toHaveLength(1);
  });

  it("does not let optional or legacy asset growth hide an entry regression", () => {
    const dir = fixture();
    healthyBuild(dir);
    // Unity builds and media are copied from public/; they are not entry or
    // chunk files, however large or incompressible they grow.
    write(
      dir,
      "games/legacy/Build/legacy.loader.js",
      randomBytes(chunkLimit * 2),
    );
    write(dir, "mascots/hero.png", randomBytes(entryLimit * 2));
    file(dir, "games/legacy/Build/legacy.wasm", 300 * 1024 * 1024);
    expect(run(dir).status).toBe(0);

    write(dir, "assets/index.js", randomBytes(entryLimit + 1024));
    const regression = lines(run(dir).output, "BUNDLE_ENTRY_TOO_LARGE");
    expect(regression).toHaveLength(1);

    // Growing the optional asset changes nothing about the entry measurement,
    // and a footprint failure is reported beside it, never instead of it.
    file(dir, "games/legacy/Build/legacy.wasm", limit);
    const { status, output } = run(dir);
    expect(status).toBe(1);
    expect(lines(output, "BUNDLE_TOO_LARGE")).toHaveLength(1);
    expect(lines(output, "BUNDLE_ENTRY_TOO_LARGE")).toEqual(regression);
  });

  it("treats a missing or unusable entry document as an explicit error, not a pass", () => {
    const dir = fixture();
    healthyBuild(dir);
    const expectEntryError = (reason: string) => {
      const { status, output } = run(dir);
      expect(status).toBe(2);
      expect(lines(output, "BUNDLE_ENTRY_ERROR")).toEqual([
        expect.stringContaining(reason),
      ]);
      expect(output).not.toMatch(/BUNDLE_(ENTRY|LOCALE|CHUNK)_OK/);
    };

    rmSync(path.join(dir, "index.html"));
    expectEntryError("index.html is missing");

    write(dir, "index.html", randomBytes(256));
    expectEntryError("index.html loads no local module script");

    // A commented-out entry is not an entry.
    write(
      dir,
      "index.html",
      '<!-- <script type="module" src="/assets/index.js"></script> -->',
    );
    expectEntryError("index.html loads no local module script");

    write(
      dir,
      "index.html",
      INDEX_HTML.replace("/assets/vendor.js", "/assets/gone.js"),
    );
    expectEntryError(
      "index.html: /assets/gone.js is not a file in the build directory",
    );

    write(
      dir,
      "index.html",
      INDEX_HTML.replace("/assets/index.css", "/../escape.css"),
    );
    expectEntryError(
      "index.html: /../escape.css is outside the build directory",
    );

    // Without a chunk folder, public/ copies would be measured as chunks.
    write(dir, "main.js", "export {};\n");
    write(
      dir,
      "index.html",
      INDEX_HTML.replace("/assets/index.js", "/main.js"),
    );
    expectEntryError("entry module must sit in a chunk folder");

    write(dir, "index.html", INDEX_HTML);
    write(
      dir,
      "try/index.html",
      TRY_HTML.replace("/assets/Try.css", "/assets/gone.css"),
    );
    expectEntryError(
      "try/index.html: /assets/gone.css is not a file in the build directory",
    );

    write(dir, "try/index.html", TRY_HTML);
    expect(run(dir).status).toBe(0);
  });
});

describe("one implementation for local verify and CI (#908)", () => {
  it("runs the same script after the build in npm, parity CI-17 and the workflow", () => {
    const pkg = JSON.parse(
      readFileSync(path.join(repoRoot, "package.json"), "utf8"),
    );
    expect(pkg.scripts["check-bundle-size"]).toBe(
      "npm run build && node scripts/check-bundle-size.js",
    );
    const parity = readFileSync(
      path.join(repoRoot, "scripts/verify-parity.mjs"),
      "utf8",
    );
    expect(parity).toMatch(
      /id: "CI-17",\s*name: "Bundle size budget",\s*argv: \["npm", "run", "check-bundle-size"\]/,
    );
    const workflow = parseYaml(
      readFileSync(
        path.join(repoRoot, ".github/workflows/bundle-size-check.yml"),
        "utf8",
      ),
    );
    const runs = workflow.jobs["check-bundle-size"].steps
      .map((step: { run?: string }) => step.run)
      .filter(Boolean);
    expect(runs.slice(-2)).toEqual([
      "npm run build",
      "node scripts/check-bundle-size.js",
    ]);
  });
});
