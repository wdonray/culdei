// Generate public/licenses.txt from the lockfile and installed
// license files. Run after any dependency change:
//   npm run licenses:generate
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
const seen = new Map();
for (const [path, info] of Object.entries(lock.packages ?? {})) {
  if (!path.includes("node_modules/") || !info.version) continue;
  const name = path.split("node_modules/").pop();
  const key = `${name}@${info.version}`;
  if (seen.has(key)) continue;
  let text = "";
  for (const file of ["LICENSE", "LICENSE.md", "LICENSE.txt", "LICENCE"]) {
    const candidate = `${path}/${file}`;
    if (existsSync(candidate)) {
      text = readFileSync(candidate, "utf8").trim();
      break;
    }
  }
  seen.set(key, { name, version: info.version, license: info.license ?? "see package", text });
}

const lines = [
  "Culdei third-party notices",
  "",
  "Generated from package-lock.json by scripts/generate-licenses.mjs.",
  "Fonts: Newsreader and Public Sans are served under the SIL Open",
  "Font License 1.1 (see their entries below). Icons: Phosphor Icons",
  "paths are vendored under the MIT License, Copyright (c) 2020",
  "Phosphor Icons.",
  "",
];
const byText = new Map();
for (const entry of seen.values()) {
  const text =
    entry.text || "License text not shipped in package; see package metadata.";
  if (!byText.has(text)) byText.set(text, []);
  byText.get(text).push(`${entry.name}@${entry.version} (${entry.license})`);
}
for (const [text, packages] of byText) {
  lines.push("=".repeat(72));
  lines.push(packages.sort().join("\n"));
  lines.push("");
  lines.push(text);
  lines.push("");
}
writeFileSync("public/licenses.txt", lines.join("\n"));
console.log(`Wrote public/licenses.txt with ${seen.size} packages.`);
