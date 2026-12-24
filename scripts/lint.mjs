#!/usr/bin/env node
// Zero-dependency static code quality, architecture & security linter for mart-web
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const errors = [];
const warnings = [];

function fail(msg) {
  errors.push(msg);
}

function warn(msg) {
  warnings.push(msg);
}

function walkCode(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === ".git") {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkCode(full, out);
    else if (/\.(js|jsx|mjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

// 1. Validate core JSON files + EN/KM locale key parity
const jsonFiles = [
  "package.json",
  "vercel.json",
  "jsconfig.json",
  "public/manifest.json",
  "public/manifest-dark.json",
  "src/package.json",
  "src/locales/en.json",
  "src/locales/km.json",
];
const parsedJson = {};
for (const rel of jsonFiles) {
  const full = path.join(ROOT, rel);
  try {
    parsedJson[rel] = JSON.parse(fs.readFileSync(full, "utf8"));
  } catch (err) {
    fail(`Invalid JSON in ${rel}: ${err.message}`);
  }
}

if (parsedJson["src/locales/en.json"] && parsedJson["src/locales/km.json"]) {
  const flatten = (obj, prefix = "") =>
    Object.entries(obj).flatMap(([k, v]) =>
      v && typeof v === "object" && !Array.isArray(v)
        ? flatten(v, `${prefix}${k}.`)
        : [`${prefix}${k}`],
    );
  const enKeys = new Set(flatten(parsedJson["src/locales/en.json"]));
  const kmKeys = new Set(flatten(parsedJson["src/locales/km.json"]));
  for (const k of enKeys) if (!kmKeys.has(k)) fail(`Missing Khmer locale key: ${k}`);
  for (const k of kmKeys) if (!enKeys.has(k)) fail(`Missing English locale key: ${k}`);
}

// 2. Scan all src/ JS/JSX files for broken imports, secret leaks, debugger, and feature boundaries
const srcFiles = walkCode(path.join(ROOT, "src"));
const importPatterns = [
  /\b(?:import|export)\b[\s\S]*?\bfrom\s*["'](\.\.?\/[^"']+)["']/g,
  /^\s*import\s*["'](\.\.?\/[^"']+)["']/gm,
  /\bimport\s*\(\s*["'](\.\.?\/[^"']+)["']\s*\)/g,
];

const secretPatterns = [
  { re: /\bVITE_TELEGRAM\w*/, label: "Secret VITE_TELEGRAM_* env reference in client code" },
  { re: /\bVITE_SUPABASE_SERVICE_ROLE\w*/, label: "Secret VITE_SUPABASE_SERVICE_ROLE* env in client code" },
  { re: /\bVITE_BAKONG_API_TOKEN\b/, label: "Secret VITE_BAKONG_API_TOKEN env in client code" },
  { re: /\bimport\.meta\.env\.[A-Z0-9_]*(?:TELEGRAM|SERVICE_ROLE|BAKONG_API_TOKEN|CRON_SECRET)\w*/, label: "Server-only env accessed via import.meta.env in client code" },
];

for (const file of srcFiles) {
  const rel = path.relative(ROOT, file).split(path.sep).join("/");
  const code = fs.readFileSync(file, "utf8");
  const dir = path.dirname(file);

  // Relative import integrity & cross-workspace isolation
  for (const re of importPatterns) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(code)) !== null) {
      const spec = m[1];
      const base = path.resolve(dir, spec);
      const candidates = [base, `${base}.js`, `${base}.jsx`, `${base}.json`, `${base}.css`];
      const resolved = candidates.find((c) => fs.existsSync(c));
      if (!resolved) {
        fail(`Broken relative import "${spec}" in ${rel}`);
        continue;
      }
      const targetRel = path.relative(ROOT, resolved).split(path.sep).join("/");
      if (
        rel.startsWith("src/features/depot/") &&
        /^src\/features\/mart\/(tabs|modals|components)\//.test(targetRel)
      ) {
        fail(`Cross-feature UI import forbidden: ${rel} -> ${targetRel}`);
      }
      if (
        rel.startsWith("src/features/mart/") &&
        /^src\/features\/depot\/(tabs|modals|components)\//.test(targetRel)
      ) {
        fail(`Cross-feature UI import forbidden: ${rel} -> ${targetRel}`);
      }
    }
  }

  // Secret leaks
  for (const { re, label } of secretPatterns) {
    if (re.test(code)) fail(`${label}: ${rel}`);
  }

  // Accidental debugger statements
  if (/(^|\s)debugger\s*;?(\s|$)/m.test(code)) {
    fail(`Debugger statement left in ${rel}`);
  }

  // Native blocking confirm()/alert() check (app uses ConfirmModal & Toast)
  if (/\bwindow\.(alert|confirm)\s*\(/.test(code)) {
    warn(`Native window.alert/confirm used in ${rel} (prefer ConfirmModal / Toast)`);
  }
}

// 3. Verify zero duplicate exported function names across modular depot printer files
const printerDir = path.join(ROOT, "src/features/depot/utils/printer");
if (fs.existsSync(printerDir)) {
  const seenExports = new Map();
  for (const entry of fs.readdirSync(printerDir)) {
    if (!entry.endsWith(".js") || entry === "common.js") continue;
    const code = fs.readFileSync(path.join(printerDir, entry), "utf8");
    const re = /^export\s+(?:async\s+)?function\s+(\w+)/gm;
    let m;
    while ((m = re.exec(code)) !== null) {
      const fnName = m[1];
      if (seenExports.has(fnName)) {
        fail(`Duplicate depot printer export "${fnName}" in ${entry} and ${seenExports.get(fnName)}`);
      }
      seenExports.set(fnName, entry);
    }
  }
}

// 4. Verify zero raw OS emojis in Depot UI components & shared UI primitives
const emojiRe = /\p{Extended_Pictographic}/u;
const strictEmojiDirs = [
  "src/shared/components/ui",
  "src/features/depot/tabs",
  "src/features/depot/modals",
  "src/features/depot/components",
];
for (const relDir of strictEmojiDirs) {
  const fullDir = path.join(ROOT, relDir);
  if (!fs.existsSync(fullDir)) continue;
  for (const file of walkCode(fullDir)) {
    const rel = path.relative(ROOT, file).split(path.sep).join("/");
    const code = fs.readFileSync(file, "utf8");
    if (emojiRe.test(code)) {
      fail(`Raw OS emoji found in UI component ${rel} (use react-icons/fi instead)`);
    }
  }
}

// Report summary
if (warnings.length) {
  console.warn(`Lint warnings (${warnings.length}):`);
  for (const w of warnings) console.warn(`  ⚠ ${w}`);
}

if (errors.length) {
  console.error(`Lint failed with ${errors.length} error(s):`);
  for (const e of errors) console.error(`  ✖ ${e}`);
  process.exit(1);
}

console.log(
  `✔ Lint passed (${srcFiles.length} src files, ${jsonFiles.length} JSON manifests/locales, 0 errors, ${warnings.length} warnings)`,
);
