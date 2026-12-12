import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

// Shared by local CI-17 and .github/workflows/bundle-size-check.yml. Every
// budget is checked and reported on its own, so one cannot hide another.
// #816: the enforced CI deployment-footprint budget (all of dist/, raw bytes).
const MAX_DIST_BYTES = 400 * 1024 * 1024;
// #908: first-load budgets, gzip level 9 as in src/build/routeBudgets.mjs
// (#906), measured from the built files. Entry = what one entry document's
// tags load (local scripts, module preloads, stylesheets), for the largest of
// dist/index.html and every other document that loads a module script from
// its chunk folder (prerendered pages). Locale = the i18n chunk the bootstrap
// always imports. Chunk = every other JS/CSS file under the chunk folder.
// Files copied from public/ (Unity builds, media) are none of these.
const MAX_ENTRY_GZIP_BYTES = 135 * 1024;
const MAX_LOCALE_GZIP_BYTES = 148 * 1024;
const MAX_CHUNK_GZIP_BYTES = 125 * 1024;
const LOCALE_CHUNK = /^i18n-[\w-]+\.js$/;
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

/** Regular files under a directory, recursively (the footprint walk already refused links). */
function* filesUnder(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) yield* filesUnder(target);
    else if (entry.isFile()) yield target;
  }
}

class EntryError extends Error {}

const isInside = (directory, target) => {
  const inside = path.relative(directory, target);
  return !(
    inside === ".." ||
    inside.startsWith(`..${path.sep}`) ||
    path.isAbsolute(inside)
  );
};

/** Path a root-relative or document-relative URL names; null for remote URLs. */
function urlPath(document, url) {
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(url)) return null;
  let relative;
  try {
    relative = decodeURIComponent(url.split(/[?#]/)[0]);
  } catch {
    throw new EntryError(`${url} is not a valid path`);
  }
  return relative.startsWith("/")
    ? path.join(distPath, relative)
    : path.resolve(path.dirname(document), relative);
}

/** Local URLs a document's tags load before first render, in order. */
function documentLoads(document) {
  const html = fs
    .readFileSync(document, "utf8")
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
  const loads = [];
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
    const target = url && urlPath(document, url);
    if (target)
      loads.push({
        url,
        target,
        module:
          isScript && attribute(script, "type")?.toLowerCase() === "module",
      });
  }
  return loads;
}

/** A document's loaded files, each required to be a file inside the build. */
function entryFiles(document, loads) {
  const files = [];
  for (const { url, target } of loads) {
    const where = `${name(document)}: ${url}`;
    if (!isInside(distPath, target))
      throw new EntryError(`${where} is outside the build directory`);
    if (!fs.statSync(target, { throwIfNoEntry: false })?.isFile())
      throw new EntryError(`${where} is not a file in the build directory`);
    if (!files.includes(target)) files.push(target);
  }
  return files;
}

const name = (target) =>
  path.relative(distPath, target).split(path.sep).join("/");
const gzipSizes = new Map();
function gzipBytes(target) {
  if (!gzipSizes.has(target))
    gzipSizes.set(
      target,
      gzipSync(fs.readFileSync(target), { level: 9 }).length,
    );
  return gzipSizes.get(target);
}

let exitCode = 0;
function report(code, message, status = 0) {
  (status ? console.error : console.log)(`${code}: ${message}`);
  exitCode = Math.max(exitCode, status);
}

function checkCompressedBudgets() {
  // dist/index.html anchors everything: its entry module's folder is Vite's
  // build.assetsDir, where every chunk is written.
  const index = path.join(distPath, "index.html");
  if (!fs.statSync(index, { throwIfNoEntry: false })?.isFile())
    throw new EntryError("index.html is missing");
  const indexLoads = documentLoads(index);
  const indexFiles = entryFiles(index, indexLoads);
  const entryModule = indexLoads.find((load) => load.module)?.target;
  if (!entryModule)
    throw new EntryError("index.html loads no local module script");
  const chunkFolder = path.dirname(entryModule);
  if (chunkFolder === distPath)
    throw new EntryError(
      "index.html's entry module must sit in a chunk folder such as assets/, apart from files copied from public/",
    );

  // Prerendered pages load the same chunks; public/ copies and the bundle
  // report load no module script from the chunk folder.
  const documents = [[index, indexFiles]];
  for (const document of filesUnder(distPath)) {
    if (document === index || !document.endsWith(".html")) continue;
    if (isInside(chunkFolder, document)) continue;
    const loads = documentLoads(document);
    if (loads.some((load) => load.module && isInside(chunkFolder, load.target)))
      documents.push([document, entryFiles(document, loads)]);
  }
  const measured = documents
    .map(([document, files]) => {
      const sizes = files.map((target) => [target, gzipBytes(target)]);
      return {
        document,
        bytes: sizes.reduce((sum, [, size]) => sum + size, 0),
        detail: sizes
          .map(([target, size]) => `${name(target)} ${size}`)
          .join(", "),
        count: files.length,
      };
    })
    .sort((a, b) => b.bytes - a.bytes || a.document.localeCompare(b.document));
  const largest = measured[0];
  const over = measured.filter(({ bytes }) => bytes > MAX_ENTRY_GZIP_BYTES);
  const entryDetail = `${name(largest.document)} loads ${largest.bytes} gzip bytes in ${largest.count} files (${largest.detail}), the most of ${measured.length} entry document${measured.length === 1 ? "" : "s"}`;
  if (over.length)
    report(
      "BUNDLE_ENTRY_TOO_LARGE",
      `${entryDetail}; ${over.length} exceed ${MAX_ENTRY_GZIP_BYTES} bytes (${MAX_ENTRY_GZIP_BYTES / 1024} KiB).`,
      1,
    );
  else
    report(
      "BUNDLE_ENTRY_OK",
      `${entryDetail}; limit ${MAX_ENTRY_GZIP_BYTES} bytes (${MAX_ENTRY_GZIP_BYTES / 1024} KiB).`,
    );

  const loadedByDocuments = new Set(documents.flatMap(([, files]) => files));
  const chunks = [...filesUnder(chunkFolder)]
    .filter((target) => /\.(?:m?js|css)$/i.test(target))
    .map((target) => [target, gzipBytes(target)])
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

  const locales = chunks.filter(([target]) =>
    LOCALE_CHUNK.test(path.basename(target)),
  );
  if (!locales.length)
    report(
      "BUNDLE_LOCALE_MISSING",
      `no ${LOCALE_CHUNK} chunk under ${name(chunkFolder)}/; update the locale budget in scripts/check-bundle-size.js with the chunk that src/i18n.ts now builds.`,
      2,
    );
  for (const [target, size] of locales)
    report(
      size > MAX_LOCALE_GZIP_BYTES
        ? "BUNDLE_LOCALE_TOO_LARGE"
        : "BUNDLE_LOCALE_OK",
      `startup locale chunk ${name(target)} is ${size} gzip bytes; limit ${MAX_LOCALE_GZIP_BYTES} bytes (${MAX_LOCALE_GZIP_BYTES / 1024} KiB).`,
      size > MAX_LOCALE_GZIP_BYTES ? 1 : 0,
    );

  const others = chunks.filter(
    ([target]) =>
      !loadedByDocuments.has(target) &&
      !LOCALE_CHUNK.test(path.basename(target)),
  );
  const oversized = others.filter(([, size]) => size > MAX_CHUNK_GZIP_BYTES);
  for (const [target, size] of oversized)
    report(
      "BUNDLE_CHUNK_TOO_LARGE",
      `other chunk ${name(target)} is ${size} gzip bytes; limit ${MAX_CHUNK_GZIP_BYTES} bytes (${MAX_CHUNK_GZIP_BYTES / 1024} KiB).`,
      1,
    );
  if (!oversized.length)
    report(
      "BUNDLE_CHUNK_OK",
      others.length
        ? `largest other chunk ${name(others[0][0])} is ${others[0][1]} gzip bytes; limit ${MAX_CHUNK_GZIP_BYTES} bytes (${MAX_CHUNK_GZIP_BYTES / 1024} KiB).`
        : `no other chunks under ${name(chunkFolder)}/; limit ${MAX_CHUNK_GZIP_BYTES} bytes (${MAX_CHUNK_GZIP_BYTES / 1024} KiB).`,
    );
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
      checkCompressedBudgets();
    } catch (error) {
      if (!(error instanceof EntryError)) throw error;
      report("BUNDLE_ENTRY_ERROR", `${error.message}.`, 2);
    }
  }
} catch (error) {
  report("BUNDLE_READ_ERROR", error.message, 2);
}
process.exitCode = exitCode;
