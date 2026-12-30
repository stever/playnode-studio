import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { readEffects, readInstruments } from "../app/instruments.js";
import { ROOT } from "../app/server.js";

// The controls of a compiled synth and where each starts (SuperCollider's synth definition file, version 2).
function controls(b) {
    assert.equal(b.toString("latin1", 0, 4), "SCgf");
    let at = 10;
    const int = () => { at += 4; return b.readInt32BE(at - 4); };
    const float = () => { at += 4; return b.readFloatBE(at - 4); };
    const name = () => { const n = b[at]; at += n + 1; return b.toString("latin1", at - n, at); };
    name();
    for (let n = int(); n > 0; n--) float();
    const starts = Array.from({ length: int() }, float);
    return Object.fromEntries(Array.from({ length: int() }, () => { const n = name(); return [n, starts[int()]]; }));
}

test("each synth is there, compiled from its card as it stands (tools/compile)", async () => {
    for (const i of await readInstruments(ROOT)) {
        const synths = i.kind === "drums" ? i.voices.map((v) => [v.name, v.dials]) : [[i.id, i.dials]];
        const dir = join(ROOT, "instruments", i.id, "synthdefs");
        assert.deepEqual((await readdir(dir)).sort(), synths.map(([s]) => `${s}.scsyndef`).sort());
        for (const [s, dials] of synths) {
            const has = controls(await readFile(join(dir, `${s}.scsyndef`)));
            assert.ok("amp" in has, s);
            for (const d of dials) {
                assert.ok(Math.abs(has[d.name] - d.value) < 1e-4, `${s} ${d.name}: ${has[d.name]}, and ${d.value} on its card`);
                assert.ok(d.value >= d.lo && d.value <= d.hi, `${s} ${d.name}`);
            }
        }
    }
});

test("each effect is there, compiled with its settings as effects.json has them", async () => {
    const { devices, returns } = await readEffects(ROOT), dir = join(ROOT, "effects", "compiled");
    assert.deepEqual((await readdir(dir)).sort(), Object.keys(devices).map((d) => `fx_${d}.scsyndef`).sort());
    for (const [id, d] of Object.entries(devices)) {
        const has = controls(await readFile(join(dir, `fx_${id}.scsyndef`)));
        for (const [k, [value, lo, hi]] of Object.entries(d.params)) assert.ok(Math.abs(has[k] - value) < 1e-4 && value >= lo && value <= hi, `${id} ${k}`);
        for (const k of Object.keys(d.curves)) assert.ok(k in d.params, `${id} ${k}`);
    }
    for (const { type, set } of Object.values(returns)) for (const [k, v] of Object.entries(set)) assert.ok(v >= devices[type].params[k][1] && v <= devices[type].params[k][2], `${type} ${k}`);
});

test("no two synths have one name, and the mixer's and the page's are there", async () => {
    const own = await readdir(join(ROOT, "synths", "compiled"));
    const all = [...own, ...(await readInstruments(ROOT)).flatMap((i) => (i.voices ?? [{ name: i.id }]).map((v) => `${v.name}.scsyndef`))];
    assert.equal(new Set(all).size, all.length);
    for (const [, name] of (await readFile(join(ROOT, "synths", "synths.scd"), "utf8")).matchAll(/SynthDef\(\\(\w+)/g)) assert.ok(own.includes(`${name}.scsyndef`), name);
});
