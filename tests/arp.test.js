import { test } from "node:test";
import assert from "node:assert/strict";
import { arpeggiated, stepAt, stepsOf } from "../web/js/arp.js";

const piece = { beat: 0.5, defaults: { girn: { arp: 0 } } }, C = 65.406;
const key = (at, length, freq = C) => [at, "girn", "girn", { freq, amp: 1 }, length, null];
const played = (riff, notes = [key(0, 4)], end = 4) => arpeggiated(piece, notes, {}, end, { girn: { on: true, rate: "1/16", gate: 0.5, accent: 1, ...riff } })
    .map(([at, , , a, length]) => ({ at, semis: Math.round(12 * Math.log2(a.freq / C)), amp: a.amp, length: +length.toFixed(4), from: a.slideFrom && +(12 * Math.log2(-a.slideFrom / C)).toFixed(2) }));

test("a held key plays the steps, moved to it, round and round", () => {
    const got = played({ steps: [{ accent: true }, { at: "rest" }, { pitch: 12 }] }, [key(0, 1.5, C * 2)]);
    assert.deepEqual(got.map((n) => [n.at, n.semis, n.amp, n.length]), [[0, 12, 1, 0.125], [0.5, 24, 0.5, 0.125], [0.75, 12, 1, 0.125], [1.25, 24, 0.5, 0.125]]);
});
test("a hold carries the note before through it", () => {
    assert.deepEqual(played({ steps: [{}, { at: "hold" }, { at: "hold" }, { at: "rest" }] }, [key(0, 1)]).map((n) => [n.at, n.length]), [[0, 0.625]]);
});
test("a slide joins the note before and glides from it, but not on the first step", () => {
    const got = played({ steps: [{ slide: true }, { pitch: 7, slide: true }] }, [key(0, 0.75)]);
    assert.deepEqual(got.map((n) => [n.at, n.length, n.from]), [[0, 0.275, undefined], [0.25, 0.275, 0], [0.5, 0.25, 7]]);
});
test("the newest key counts, and a run starts afresh when all are up", () => {
    const steps = [{ pitch: 0 }, { pitch: 1 }, { pitch: 2 }, { pitch: 3 }];
    assert.deepEqual(played({ steps }, [key(0, 1), key(0.5, 0.5, C * 2), key(2, 0.5)]).map((n) => n.semis), [0, 1, 14, 15, 0, 1]);
});
test("off, the notes are as written, and the arpeggio is as it was", () => {
    assert.deepEqual(arpeggiated(piece, [key(0, 1)], {}, 4, { girn: { on: false, steps: [{}] } }), [key(0, 1)]);
    const up = arpeggiated({ beat: 0.5, defaults: { girn: { arp: 1, arpMode: 0, arpSync: 1, rate: 6.25 } } }, [key(0, 1), key(0, 1, C * 1.5)], {}, 4);
    assert.deepEqual(up.map((n) => [n[0], +(n[3].freq / C).toFixed(2)]), [[0, 1], [0.25, 1.5], [0.5, 1], [0.75, 1.5]]);
});
test("which step is heard", () => {
    const { step } = stepsOf(piece, "girn", {}, { girn: { on: true, rate: "1/8", steps: [{}] } });
    assert.deepEqual([0, 0.6, 2.1, 1.7].map((b) => stepAt([key(0, 1), key(2, 1)], 4, step, b)), [0, 1, 0, -1]);
});
