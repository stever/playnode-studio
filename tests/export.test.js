import { test } from "node:test";
import assert from "node:assert/strict";
import { wavOf } from "../web/js/export.js";

test("a WAV of 24 bits, cut at full scale", () => {
    const { bytes, cut } = wavOf({ channels: [Float32Array.of(0, 0.5, 1.5), Float32Array.of(-1, -0.25, -2)], rate: 48000 });
    const b = Buffer.from(bytes);
    assert.equal(b.length, 44 + 18);
    assert.equal(b.toString("latin1", 0, 4) + b.toString("latin1", 8, 16) + b.toString("latin1", 36, 40), "RIFFWAVEfmt data");
    assert.deepEqual([b.readUInt32LE(4), b.readUInt16LE(22), b.readUInt32LE(24), b.readUInt32LE(28), b.readUInt16LE(32), b.readUInt16LE(34), b.readUInt32LE(40)], [54, 2, 48000, 288000, 6, 24, 18]);
    assert.deepEqual([0, 1, 2, 3, 4, 5].map((i) => b.readIntLE(44 + i * 3, 3)), [0, -8388608, 4194304, -2097152, 8388607, -8388608]);
    assert.equal(cut, 2);
});
