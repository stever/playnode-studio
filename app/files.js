// Writing a file so that it is never left half written: to one beside it, which then takes its place.
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export async function put(path, text) {
    const beside = `${path}.${randomUUID().slice(0, 8)}.tmp`;
    await mkdir(dirname(path), { recursive: true });
    try { await writeFile(beside, text, { flush: true }); await rename(beside, path); }
    catch (e) { await rm(beside, { force: true }); throw e; }
}

// What a JSON file holds, or `none` where there is no such file.
export async function readJson(path, none) {
    try { return JSON.parse(await readFile(path, "utf8")); }
    catch (e) { if (e.code === "ENOENT" && none !== undefined) return none; throw e; }
}

// Something asked for that cannot be done, said to whoever asked.
export class Refused extends Error {}
