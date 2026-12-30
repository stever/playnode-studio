// The tracks, as folders of plain files in the person's own folder:
//   <track>/1-rack/rack.json        its instruments and its tempo
//   <track>/2-studio/studio.json    everything written in the studio, laid over them
//   <track>/2-studio/notes/*.md     the notes about it
//   <track>/2-studio/history/       every step made on it (history.js)
//   presets.json                    the presets that have been saved, for any track
// The page works on the track's base (bundle: its synths, its mixer and one empty section) with studio.json over it (web/js/track.js).
import { createWriteStream } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { randomUUID } from "node:crypto";
import { put, readJson, Refused } from "./files.js";
import { History } from "./history.js";

const BASE = "1-rack", VERSION = "2-studio", ABOUT = "A track made in the studio.";
const NAME = /^[a-z0-9][a-z0-9-]*$/, RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/; // (names Windows will not have)
const NOTE = /^(song|(section|instrument|group)-[A-Za-z0-9_-]+)$/;
const isObject = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const pretty = (x) => JSON.stringify(x, null, 1) + "\n";

export class Tracks {
    // `instruments` are the cards (instruments.js).
    constructor(dir, instruments, returns = {}) {
        this.returns = returns; // What a new track has on its return tracks.
        Object.assign(this, { dir, instruments, moved: new Map() });
        this.catalogue = instruments.map(machine);
    }

    // ---- where things are ----
    folder(name) {
        if (typeof name !== "string" || !NAME.test(name)) throw new Refused("There is no track of that name.");
        return join(this.dir, name);
    }
    async version(name, version) {
        const dir = join(this.folder(name), VERSION);
        if (version !== VERSION || !await exists(join(dir, "studio.json"))) throw new Refused(`There is no track called ${name}.`);
        return dir;
    }
    async rack(name) { return readJson(join(this.folder(name), BASE, "rack.json")); }
    newName(name) {
        if (typeof name !== "string" || !NAME.test(name)) throw new Refused("A name is small letters, digits and dashes.");
        if (RESERVED.test(name) || name.length > 80) throw new Refused("A folder cannot have that name: choose another.");
        return name;
    }
    machinesOf(ids) {
        if (!Array.isArray(ids) || !ids.length) throw new Refused("Choose at least one instrument.");
        const unknown = ids.filter((id) => !this.catalogue.some((m) => m.id === id));
        if (unknown.length) throw new Refused(`The studio has no instrument called ${unknown.join(", ")}.`);
        const had = this.catalogue.filter((m) => ids.includes(m.id));
        if (had.filter((m) => m.group === "drums").length > 1) throw new Refused("One drum machine at a time.");
        return had;
    }

    // ---- reading ----
    async list() {
        let names = [];
        try { names = (await readdir(this.dir, { withFileTypes: true })).filter((e) => e.isDirectory() && NAME.test(e.name)).map((e) => e.name).sort(); }
        catch (e) { if (e.code !== "ENOENT") throw e; }
        const rows = await Promise.all(names.map(async (name) => {
            const edited = await stat(join(this.dir, name, VERSION, "studio.json")).then((s) => s.mtimeMs / 1000, () => null);
            return edited === null ? null : { name, title: name, about: ABOUT, after: "", rack: true, versions: [{ folder: VERSION, studio: true, edited }] };
        }));
        return rows.filter(Boolean);
    }
    async session(name, version) {
        const dir = await this.version(name, version), studio = await readJson(join(dir, "studio.json")), { machines } = await this.rack(name);
        this.machinesOf(machines); // (or it says which it does not have)
        const history = await (await History.open(dir)).tree(studio, machines);
        return { track: name, version, base: BASE, files: `/base/${name}/`, studio, history, notes: await readNotes(dir), machines };
    }
    async state(name, version, node) { return (await History.open(await this.version(name, version))).state(node); }

    // What the page plays the track from, before anything in studio.json.
    async bundle(name) {
        const { machines, bpm } = await this.rack(name), had = this.machinesOf(machines), beat = 60 / bpm;
        const kinds = new Map(this.instruments.map((i) => [i.id, i.kind]));
        const channels = had.flatMap((m) => m.voices.map((v) => ({ stem: v.stem, kind: kinds.get(m.id) })));
        const n = channels.length, first = 64, bus = (i) => first + 2 * i, echoBus = bus(n), verbBus = bus(n + 1), mix = bus(n + 2), numOuts = 2 * n + 4;
        const pitched = had.flatMap((m) => m.voices.filter((v) => v.pitched).map((v) => [v.def, this.instruments.find((i) => i.id === m.id)]));
        return {
            title: name, bpm, numOuts, stems: channels.map((c) => c.stem),
            defs: ["strip", "echo", "verb", "master", ...had.flatMap((m) => m.voices.map((v) => v.def))],
            ui: had.flatMap((m) => m.voices.map((v) => [v.def, v.title, controls(v.dials ?? m.dials), v.stem])),
            pitch: Object.fromEntries(pitched.map(([def, i]) => [def, i.pitch])),
            pitchRange: Object.fromEntries(pitched.map(([def, i]) => [def, i.range])),
            load: [],
            fx: [
                ["/g_new", 2, 3, 1],
                ...channels.map((c, i) => ["/s_new", "strip", 500 + i, 1, 2, "in", bus(i), "out", mix, "stemOut", 2 + 2 * i, "id", i,
                    "level", 0.7, "echo", 0, "verb", 0, "duck", 0, "lp", 0, "echoBus", echoBus, "verbBus", verbBus, "kickBus", bus(0)]),
                ["/s_new", "echo", 600, 1, 2, "in", echoBus, "out", mix, "stemOut", numOuts - 2, "time", 0.75 * beat],
                ["/s_new", "verb", 601, 1, 2, "in", verbBus, "out", mix, "stemOut", numOuts - 2, "room", 0.78],
                ["/s_new", "master", 602, 1, 2, "in", mix, "out", 0, "id", n, "gain", 1],
            ],
            sections: [{ name: "start", bars: 4, events: [] }],
        };
    }

    // Every voice a channel can be given, but for a drum machine's with a panel, whose sounds are the panel's.
    sounds() {
        return this.instruments.filter((i) => i.kind !== "drums").map((i) => ({
            key: i.id, id: i.id, voice: i.id, machine: i.title, title: i.title, kind: "library", group: i.kind, about: i.about, note: i.note,
            gap: false, presets: {}, controls: controls(i.dials), pitch: i.pitch, range: i.range, url: `/instruments/${i.id}/synthdefs/${i.id}.scsyndef`,
        }));
    }

    // ---- writing ----
    async make(name, bpm, ids) {
        const dir = join(this.dir, this.newName(name)), had = this.machinesOf(ids);
        bpm = Number(bpm);
        if (!(bpm >= 40 && bpm <= 250)) throw new Refused("The tempo is between 40 and 250 BPM.");
        if (await exists(dir)) throw new Refused(`There is already a track called ${name}.`);
        const notes = startingBeat(had), played = new Set(notes.map((n) => n[2]));
        // Of a machine with a panel, the sounds that are not in the track to begin with.
        const removed = had.filter((m) => m.panel).flatMap((m) => m.voices.filter((v) => !v.on && !played.has(v.stem)).map((v) => v.stem));
        const studio = { format: 1, base: BASE, sections: [{ name: "start", bars: 4, notes }], ...(removed.length ? { removed } : {}) }, back = Object.entries(this.returns);
        // Its echo and reverb are effects on the return tracks. A track made before there were any keeps the mixer's own.
        if (back.length) Object.assign(studio, { effects: Object.fromEntries(back.map(([stem, d]) => [stem, [{ type: d.type, id: `r${stem.replace(/[()]/g, "")}`, set: d.set }]])), returnTracks: { echo: { own: false }, verb: { own: false } } });
        await put(join(dir, BASE, "rack.json"), pretty({ format: 1, bpm, machines: had.map((m) => m.id) }));
        await put(join(dir, VERSION, "studio.json"), pretty(studio)); // (the last, since a folder without it is no track)
        this.moved.delete(name);
        return { track: name, version: VERSION };
    }
    async save(name, version, studio, history) {
        const dir = await this.version(name, version);
        check(studio);
        await put(join(dir, "studio.json"), pretty(studio));
        return { saved: Date.now() / 1000, ...(history ? await this.remember(async () => (await History.open(dir)).save(studio, (await this.rack(name)).machines, history)) : {}) };
    }
    // Other instruments for a track; the session comes with its notes already moved.
    async setMachines(name, version, ids, studio, label, node) {
        const dir = await this.version(name, version), had = this.machinesOf(ids), rack = await this.rack(name);
        check(studio);
        if (!Array.isArray(studio.sections) || studio.sections.some((s) => !Array.isArray(s?.notes))) throw new Refused("A section has no notes of its own.");
        const known = new Set(["word", ...had.flatMap((m) => m.voices.map((v) => v.def)), ...(studio.sounds ?? []).map((s) => s.name)]);
        const lost = [...new Set(studio.sections.flatMap((s) => s.notes.map((n) => n[1])))].filter((d) => !known.has(d));
        if (lost.length) throw new Refused(`There are still notes for ${lost.join(", ")}.`);
        const machines = had.map((m) => m.id);
        await put(join(dir, "studio.json"), pretty(studio));
        await put(join(this.folder(name), BASE, "rack.json"), pretty({ ...rack, machines }));
        return { track: name, version, ...await this.remember(async () => (await History.open(dir)).step(label || "Change instruments", studio, machines, node)) };
    }
    // The track is saved by then, so trouble with its history is only told of: what is in its files becomes a step when it is next opened.
    async remember(what) {
        try { await what(); return {}; } catch (e) { console.error("history:", e); return { history_error: e.message }; }
    }
    async rename(name, to) {
        const from = this.folder(name);
        await this.version(name, VERSION);
        to = this.newName(typeof to === "string" ? to.trim().toLowerCase().replace(/[\s_]+/g, "-") : to);
        if (to === name) return { track: name };
        if (await exists(join(this.dir, to))) throw new Refused(`There is already a track called ${to}.`);
        await rename(from, join(this.dir, to));
        for (const [was, now] of this.moved) if (now === name) this.moved.set(was, to);
        this.moved.set(name, to).delete(to);
        return { track: to };
    }
    // The track as audio, a WAV file the page has made (web/js/export.js): kept in the track's folder, beside those made before.
    async saveAudio(name, version, body) {
        await this.version(name, version);
        const dir = join(this.folder(name), "audio"), beside = join(dir, `${randomUUID().slice(0, 8)}.tmp`);
        await mkdir(dir, { recursive: true });
        try {
            let first = null;
            await pipeline(body, async function* (parts) {
                for await (const p of parts) {
                    if (!first) { first = p; if (p.subarray(0, 4).toString("latin1") !== "RIFF") throw new Refused("That is not a WAV file."); }
                    yield p;
                }
                if (!first) throw new Refused("That is not a WAV file.");
            }, createWriteStream(beside));
            for (let n = 1; ; n++) {
                const file = `${name}${n > 1 ? `-${n}` : ""}.wav`;
                if (await exists(join(dir, file))) continue;
                await rename(beside, join(dir, file));
                return { file, path: join(dir, file) };
            }
        } finally { await rm(beside, { force: true }); }
    }
    async delete(name, version) {
        await this.version(name, version);
        await rm(this.folder(name), { recursive: true });
        return { deleted: name };
    }
    async writeNotes(name, version, notes) {
        const dir = join(await this.version(name, version), "notes");
        if (!isObject(notes) || !Object.entries(notes).every(([k, t]) => NOTE.test(k) && typeof t === "string")) throw new Refused("Those are not notes.");
        for (const [k, text] of Object.entries(notes)) if (text.trim()) await put(join(dir, `${k}.md`), text); else await rm(join(dir, `${k}.md`), { force: true });
        return { saved: Date.now() / 1000 };
    }

    // ---- the presets that have been saved (web/js/saved.js) ----
    async presets({ save, delete: gone, remove, restore } = {}) {
        const path = join(this.dir, "presets.json");
        // `removed`: those that came with an instrument and are not wanted, as "girn/own/01"; `restore` brings back all of one instrument's.
        let { list, removed = [] } = await readJson(path, { list: [] });
        if ([save, gone, remove, restore].every((x) => x === undefined)) return { list, removed };
        if (save !== undefined) {
            if (!isObject(save) || !["sound", "kit", "chain"].includes(save.kind) || !["id", "of", "name"].every((k) => typeof save[k] === "string" && save[k])) throw new Refused("That is not a preset.");
            list = list.some((p) => p.id === save.id) ? list.map((p) => p.id === save.id ? save : p) : [...list, save];
        } else if (remove !== undefined) {
            if (typeof remove !== "string" || !/^[\w-]+\/./.test(remove)) throw new Refused("That is not a preset.");
            removed = [...new Set([...removed, remove])];
        } else if (restore !== undefined) removed = removed.filter((k) => !k.startsWith(`${restore}/`));
        else list = list.filter((p) => p.id !== gone);
        await put(path, pretty({ format: 1, list, ...(removed.length ? { removed } : {}) }));
        return { list, removed };
    }
}

// An instrument's card as the page wants it: a machine of one voice or several, each on a channel of its own.
function machine(i) {
    const m = { id: i.id, title: i.title, short: i.short, kind: "library", group: i.kind, about: i.about };
    if (i.kind !== "drums") return { ...m, face: i.face, dials: i.dials, patches: i.patches, breed: i.breed, voices: [{ def: i.id, title: i.title, stem: i.id, pitched: true, note: i.note }] };
    return { ...m, panel: i.panel, beat: i.beat, kits: i.kits ?? [], voices: i.voices.map((v) => ({ def: v.name, title: v.title, stem: v.name, row: v.row ?? null, code: v.code, colour: v.colour, on: !!v.on, late: !!v.late, dials: v.dials, breed: v.breed })) };
}
const controls = (dials) => dials.map((d) => [d.name, d.lo, d.hi]);

// Four bars on the drum machine: kick on the first and the eleventh sixteenth, snare on the second and fourth beats, hats on the eighths.
function startingBeat(had) {
    const kit = had.find((m) => m.beat);
    if (!kit) return [];
    const [kick, snare, hat] = kit.beat, stem = Object.fromEntries(kit.voices.map((v) => [v.def, v.stem]));
    const steps = [[0, kick], [10, kick], [4, snare], [12, snare], ...[0, 2, 4, 6, 8, 10, 12, 14].map((s) => [s, hat])].sort((a, b) => a[0] - b[0]);
    return [0, 1, 2, 3].flatMap((bar) => steps.map(([s, d]) => [bar * 4 + s / 4, d, stem[d], { amp: 1 }, null, null]));
}
function check(studio) { if (!isObject(studio) || studio.format !== 1) throw new Refused("That is not a studio.json."); }
const exists = (path) => stat(path).then(() => true, (e) => { if (e.code === "ENOENT" || e.code === "ENOTDIR") return false; throw e; });

async function readNotes(dir) {
    let files = [];
    try { files = (await readdir(join(dir, "notes"))).filter((f) => f.endsWith(".md") && NOTE.test(f.slice(0, -3))).sort(); } catch (e) { if (e.code !== "ENOENT") throw e; }
    return Object.fromEntries(await Promise.all(files.map(async (f) => [f.slice(0, -3), await readFile(join(dir, "notes", f), "utf8")])));
}
