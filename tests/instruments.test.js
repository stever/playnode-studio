import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readInstruments } from "../app/instruments.js";
import { ROOT } from "../app/server.js";

async function studio(t, approved, folders) {
    const root = await mkdtemp(join(tmpdir(), "studio-"));
    t.after(() => rm(root, { recursive: true }));
    await mkdir(join(root, "instruments"));
    await writeFile(join(root, "instruments", "approved.json"), JSON.stringify({ approved }));
    for (const id of folders) {
        await mkdir(join(root, "instruments", id));
        await writeFile(join(root, "instruments", id, "instrument.json"), JSON.stringify({ title: id.toUpperCase() }));
    }
    return root;
}

test("every instrument in this repository is approved", () => readInstruments(ROOT));

test("an approved instrument is read", async (t) => {
    assert.deepEqual(await readInstruments(await studio(t, ["a"], ["a"])), [{ title: "A", id: "a" }]);
});

test("one that is not approved is refused", async (t) => {
    await assert.rejects(readInstruments(await studio(t, ["a"], ["a", "b"])), /Not approved.*b/);
});

test("one that is approved but missing is refused", async (t) => {
    await assert.rejects(readInstruments(await studio(t, ["a"], [])), /not here: a/);
});
