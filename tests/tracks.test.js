import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../app/server.js";

async function studio(t) {
    const dir = await mkdtemp(join(tmpdir(), "studio-"));
    const server = await startServer({ dir });
    t.after(async () => { await server.close(); await rm(dir, { recursive: true }); });
    const api = async (path, body, code = 200) => {
        const r = await fetch(new URL(path, server.url), body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {});
        const said = await r.json();
        assert.equal(r.status, code, `${path}: ${said.error}`);
        return said;
    };
    return { dir, server, api, open: (track) => api(`/api/session?track=${track}&version=2-studio`) };
}
const make = (api, track, machines = ["dunt", "girn"]) => api("/api/rack", { track, bpm: 130, machines });

test("a new track has a beat on the drum machine, and all it is played with", async (t) => {
    const { api, open, server } = await studio(t);
    assert.deepEqual(await make(api, "one", ["haar", "dunt"]), { track: "one", version: "2-studio" });
    const s = await open("one");
    assert.deepEqual(s.machines, ["dunt", "haar"]);
    assert.equal(s.studio.sections[0].notes.length, 48);
    assert.deepEqual(s.studio.removed, ["lowtom", "midtom", "hightom", "rim", "clap", "cowbell", "cymbal", "open", "pulse"]);
    const b = await api(`${s.files}bundle.json`);
    assert.equal(b.stems.length, 13);
    assert.deepEqual(b.pitch, { haar: "freq" });
    for (const d of b.defs) assert.equal((await fetch(new URL(`${s.files}synthdefs/${d}.scsyndef`, server.url))).status, 200, d);
    // No two things of the mixer share a bus.
    const buses = [...b.fx.filter((m) => m[1] === "strip").map((m) => m[6]), ...["echo", "verb", "master"].map((n) => b.fx.find((m) => m[1] === n)[6])];
    assert.equal(new Set(buses).size, 16);
    assert.equal((await api("/api/tracks"))[0].name, "one");
});

test("what cannot be made is refused and said", async (t) => {
    const { api } = await studio(t);
    for (const body of [{ track: "../out", bpm: 130, machines: ["dunt"] }, { track: "con", bpm: 130, machines: ["dunt"] }, { track: "a", bpm: 20, machines: ["dunt"] }, { track: "a", bpm: 130, machines: ["tr808"] }, { track: "a", bpm: 130, machines: [] }])
        assert.ok((await api("/api/rack", body, 400)).error);
    await make(api, "a");
    assert.match((await api("/api/rack", { track: "a", bpm: 130, machines: ["dunt"] }, 400)).error, /already/);
    assert.ok((await api("/api/session?track=..&version=2-studio", null, 400)).error);
    assert.equal((await api("/api/tracks")).length, 1);
});

test("a save is there again, with every step, and an edit after an undo is another branch", async (t) => {
    const { api, open, dir } = await studio(t);
    await make(api, "a");
    let s = await open("a");
    const first = s.history.head, states = new Map([[first, JSON.stringify(s.studio)]]);
    const save = (studio, history) => api("/api/save", { track: "a", version: "2-studio", studio, history });
    let parent = first;
    for (let i = 0; i < 90; i++) { // (past two whole texts)
        const studio = { ...s.studio, name: `é${i}`, controls: { girn: { cutoff: i } } }, text = JSON.stringify(studio), id = `n${i}`;
        await save(studio, { nodes: [{ id, parent, label: `Step ${i}`, at: i, text }], head: id, next: [] });
        states.set(id, text); parent = id;
    }
    const back = JSON.parse(states.get("n10")), other = { ...back, tail: 1 };
    await save(back, { nodes: [], head: "n10", next: [] });
    await save(other, { nodes: [{ id: "b", parent: "n10", label: "Other", at: 99, text: JSON.stringify(other) }], head: "b", next: [["n10", "b"]] });
    states.set("b", JSON.stringify(other));
    s = await open("a");
    assert.equal(s.history.head, "b");
    assert.deepEqual(s.studio, other);
    assert.equal(s.history.nodes.length, 92);
    assert.equal(s.history.nodes.find((n) => n[0] === "n10")[4], "b");
    for (const [id, text] of states) assert.equal((await api(`/api/history?track=a&version=2-studio&node=${id}`)).text, text, id);
    // Changed by hand, and a last line that was cut off as it was written.
    const at = join(dir, "a", "2-studio");
    await writeFile(join(at, "studio.json"), JSON.stringify({ ...other, hand: true }));
    await appendFile(join(at, "history", "steps.jsonl"), '\n{"id": "cut');
    s = await open("a");
    assert.equal(s.history.nodes.at(-1)[2], "Changed outside the studio");
    assert.equal((await open("a")).history.nodes.length, 93);
});

test("two saves at once are both kept", async (t) => {
    const { api, open } = await studio(t);
    await make(api, "a");
    const s = await open("a"), head = s.history.head;
    await Promise.all([1, 2, 3, 4].map((i) => { const studio = { ...s.studio, i }; return api("/api/save", { track: "a", version: "2-studio", studio, history: { nodes: [{ id: `x${i}`, parent: head, label: "x", at: i, text: JSON.stringify(studio) }], head: `x${i}` } }); }));
    assert.equal((await open("a")).history.nodes.length, 5);
});

test("other instruments, another name, notes, presets, and deleting", async (t) => {
    const { api, open, dir } = await studio(t);
    await make(api, "a");
    const s = await open("a"), where = { track: "a", version: "2-studio" };
    assert.match((await api("/api/instruments", { ...where, machines: ["haar"], studio: s.studio }, 400)).error, /notes for/);
    await api("/api/instruments", { ...where, machines: ["haar"], studio: { ...s.studio, sections: [{ name: "start", bars: 4, notes: [] }] }, label: "Swap" });
    assert.deepEqual((await open("a")).machines, ["haar"]);
    assert.deepEqual((await api(`/api/history?track=a&version=2-studio&node=${s.history.head}`)).machines, ["dunt", "girn"]);
    await api("/api/notes", { ...where, notes: { song: "# Hello\r\n", "section-ab1": "x" } });
    await api("/api/notes", { ...where, notes: { "section-ab1": " " } });
    await api("/api/notes", { ...where, notes: { "../x": "x" } }, 400);
    assert.deepEqual((await open("a")).notes, { song: "# Hello\r\n" });
    assert.deepEqual(await api("/api/rename", { track: "a", name: "New Name" }), { track: "new-name" });
    assert.equal((await api("/api/moved?track=a")).track, "new-name");
    assert.equal((await open("new-name")).history.nodes.length, 2);
    const p = { id: "p1", kind: "sound", of: "girn", name: "Mine", set: { cutoff: 1 } };
    assert.deepEqual((await api("/api/presets", { save: p })).list, [p]);
    assert.deepEqual((await api("/api/presets")).list, [p]);
    assert.deepEqual((await api("/api/presets", { delete: "p1" })).list, []);
    assert.deepEqual((await api("/api/presets", { remove: "girn/own/02" })).removed, ["girn/own/02"]);
    assert.deepEqual((await api("/api/presets", { save: p })).removed, ["girn/own/02"]);
    await api("/api/presets", { remove: 3 }, 400);
    assert.deepEqual((await api("/api/presets", { restore: "haar" })).removed, ["girn/own/02"]);
    assert.deepEqual(await api("/api/presets", { restore: "girn" }), { list: [p], removed: [] });
    await api("/api/delete", { track: "new-name", version: "2-studio" });
    assert.deepEqual(await api("/api/tracks"), []);
    assert.ok(await readFile(join(dir, "presets.json")));
});
