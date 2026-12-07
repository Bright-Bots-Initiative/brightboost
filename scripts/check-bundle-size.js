import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

// Shared by local CI-17 and .github/workflows/bundle-size-check.yml. Every
// budget is checked and reported on its own, so one cannot hide another.
// #816: the enforced CI deployment-footprint budget (all of dist/, raw bytes).
const MAX_DIST_BYTES = 400 * 1024 * 1024;
// #908: first-load budgets, gzip level 9 as in src/build/routeBudgets.mjs
// (#906). Entry = every local script, module preload and stylesheet that
// dist/index.html loads, summed. Chunk = each other JS/CSS file beside the
// entry module. Files copied from public/ (Unity builds, media) are neither.
const MAX_ENTRY_GZIP_BYTES = 100 * 1024;
const MAX_CHUNK_GZIP_BYTES = 140 * 1024;
const distPath = process.argv[2]
  ? path.resolve(process.argv[2])
  : fileURLToPath(new URL("../dist", import.meta.url));

function directoryBytes(directory) {
  let bytes = 0;
  for (const entry of fs.readdirSync(directory)) {
    const target = path.join(directory, entry);
    const stat = fs.lstatSync(target);
    if (stat.isDirectory()) bytes += directoryBytes(target);
    else if (stat.isFile()) bytes += stat.size;
    else throw new Error(`Unsupported build entry: ${target}`);
  }
  return bytes;
}

class EntryError extends Error {}

/** Built file a root-relative or relative URL names; null for remote URLs. */
function localFile(directory, url) {
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(url)) return null;
  let relative;
  try {
    relative = decodeURIComponent(url.split(/[?#]/)[0]).replace(/^\/+/, "");
  } catch {
    throw new EntryError(`${url} is not a valid path`);
  }
  const target = path.resolve(directory, relative);
  const inside = path.relative(directory, target);
  if (
    inside === ".." ||
    inside.startsWith(`..${path.sep}`) ||
    path.isAbsolute(inside)
  )
    throw new EntryError(`${url} is outside the build directory`);
  if (!fs.statSync(target, { throwIfNoEntry: false })?.isFile())
    throw new EntryError(`${url} is not a file in the build directory`);
  return target;
}

/** Files dist/index.html loads before first render, entry module first. */
function entryFiles(directory) {
  const htmlPath = path.join(directory, "index.html");
  if (!fs.statSync(htmlPath, { throwIfNoEntry: false })?.isFile())
    throw new EntryError("index.html is missing");
  const html = fs
    .readFileSync(htmlPath, "utf8")
    .replace(/<!--[\s\S]*?-->/g, "");
  const attribute = (attributes, name) => {
    const match = attributes.match(
      new RegExp(
        `(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
        "i",
      ),
    );
    return match && (match[1] ?? match[2] ?? match[3]);
  };
  const files = [];
  let module = null;
  // Inline script bodies are skipped whole; only tag attributes are read.
  for (const [, script, link] of html.matchAll(
    /<script\b([^>]*)>[\s\S]*?<\/script\s*>|<link\b([^>]*)>/gi,
  )) {
    const isScript = script !== undefined;
    const rel = isScript
      ? []
      : (attribute(link, "rel") ?? "").toLowerCase().split(/\s+/);
    const url = isScript
      ? attribute(script, "src")
      : rel.includes("stylesheet") || rel.includes("modulepreload")
        ? attribute(link, "href")
        : null;
    const target = url && localFile(directory, url);
    if (!target || files.includes(target)) continue;
    files.push(target);
    if (
      !module &&
      isScript &&
      attribute(script, "type")?.toLowerCase() === "module"
    )
      module = target;
  }
  if (!module) throw new EntryError("index.html loads no local module script");
  return [module, ...files.filter((target) => target !== module)];
}

const gzipBytes = (target) =>
  gzipSync(fs.readFileSync(target), { level: 9 }).length;

let exitCode = 0;
function report(code, message, status = 0) {
  (status ? console.error : console.log)(`${code}: ${message}`);
  exitCode = Math.max(exitCode, status);
}

try {
  if (process.argv.length > 3)
    throw new Error(
      "Usage: node scripts/check-bundle-size.js [build-directory]",
    );
  const bytes = directoryBytes(distPath);
  if (bytes === 0) {
    report(
      "BUNDLE_EMPTY",
      "build directory contains no content; run npm run build first.",
      1,
    );
  } else {
    if (bytes > MAX_DIST_BYTES)
      report(
        "BUNDLE_TOO_LARGE",
        `${bytes} bytes exceeds ${MAX_DIST_BYTES} bytes (400 MiB).`,
        1,
      );
    else
      report(
        "BUNDLE_OK",
        `${bytes} bytes; limit ${MAX_DIST_BYTES} bytes (400 MiB).`,
      );
    try {
      const name = (target) =>
        path.relative(distPath, target).split(path.sep).join("/");
      const entries = entryFiles(distPath);
      const entrySizes = entries.map((target) => [target, gzipBytes(target)]);
      const entryBytes = entrySizes.reduce((sum, [, size]) => sum + size, 0);
      const entryDetail = `${entryBytes} gzip bytes in ${entries.length} files loaded by index.html (${entrySizes
        .map(([target, size]) => `${name(target)} ${size}`)
        .join(", ")})`;
      if (entryBytes > MAX_ENTRY_GZIP_BYTES)
        report(
          "BUNDLE_ENTRY_TOO_LARGE",
          `${entryDetail} exceeds ${MAX_ENTRY_GZIP_BYTES} bytes (100 KiB).`,
          1,
        );
      else
        report(
          "BUNDLE_ENTRY_OK",
          `${entryDetail}; limit ${MAX_ENTRY_GZIP_BYTES} bytes (100 KiB).`,
        );

      // Vite writes every chunk beside the entry module (build.assetsDir).
      const chunkDirectory = path.dirname(entries[0]);
      const chunks = fs
        .readdirSync(chunkDirectory)
        .map((file) => path.join(chunkDirectory, file))
        .filter(
          (target) =>
            /\.(?:m?js|css)$/i.test(target) &&
            !entries.includes(target) &&
            fs.lstatSync(target).isFile(),
        )
        .map((target) => [target, gzipBytes(target)])
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
      const oversized = chunks.filter(
        ([, size]) => size > MAX_CHUNK_GZIP_BYTES,
      );
      for (const [target, size] of oversized)
        report(
          "BUNDLE_CHUNK_TOO_LARGE",
          `lazy chunk ${name(target)} is ${size} gzip bytes; limit ${MAX_CHUNK_GZIP_BYTES} bytes (140 KiB).`,
          1,
        );
      if (!oversized.length)
        report(
          "BUNDLE_CHUNK_OK",
          chunks.length
            ? `largest lazy chunk ${name(chunks[0][0])} is ${chunks[0][1]} gzip bytes; limit ${MAX_CHUNK_GZIP_BYTES} bytes (140 KiB).`
            : `no lazy chunks beside the entry module; limit ${MAX_CHUNK_GZIP_BYTES} bytes (140 KiB).`,
        );
    } catch (error) {
      if (!(error instanceof EntryError)) throw error;
      report("BUNDLE_ENTRY_ERROR", `${error.message}.`, 2);
    }
  }
} catch (error) {
  report("BUNDLE_READ_ERROR", error.message, 2);
}
process.exitCode = exitCode;
