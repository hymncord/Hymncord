// Packs dist/desktop into a lean hymncord.asar (no source maps) for the installer and for
// GitHub releases, where the built-in updater downloads it from.
// Usage: node installer/pack-asar.mjs <dist/desktop> <output.asar>

import { createPackage } from "@electron/asar";
import { cpSync, mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

const [src, out] = process.argv.slice(2);
if (!src || !out) {
    console.error("usage: node pack-asar.mjs <dist/desktop> <output.asar>");
    process.exit(1);
}

const staging = mkdtempSync(join(tmpdir(), "hymncord-asar-"));
try {
    cpSync(src, staging, { recursive: true, filter: f => !f.endsWith(".map") });
    await createPackage(staging, out);
    console.log(`packed ${out}`);
} finally {
    rmSync(staging, { recursive: true, force: true });
}
