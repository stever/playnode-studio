// track.js — a studio session's music as data: the track's base (bundle.json: its synths, mixer and sections, made by the server)
// and the edits in studio.json laid over it.
import {sung} from "./words.js";
import {readReturns} from "./returns.js";
import {arpeggiated} from "./arp.js";
import {timed} from "./timing.js";
import {trigged} from "./trigs.js";
import {ratcheted} from "./ratchet.js";

export const DEFAULT_PLACE = [0, 1]; // addToHead of the default group: where a note goes unless it says.
const PITCH_CONTROLS = ["freq", "hz", "midinote", "note"];

export function readMessage(message) {
    // A message as exported: the command may be a number (9 /s_new, 15 /n_set); OSC array brackets are {ch: "["}.
    let [command, ...rest] = message;
    if (command === 9) command = "/s_new";
    if (command === 15) command = "/n_set";
    if (typeof command !== "string") return null;
    if (command[0] !== "/") command = "/" + command;
    if (command === "/n_set") {
        const [id, ...flat] = rest;
        const args = {};
        for (let i = 0; i + 1 < flat.length; i += 2) args[flat[i]] = flat[i + 1];
        return {type: "set", id, args};
    }
    if (command !== "/s_new") return null; // The groups are made when the mixer is set up.
    const [def, id, action, target, ...flat] = rest;
    const stack = [[]];
    for (const value of flat) {
        if (value && value.ch === "[") stack.push([]);
        else if (value && value.ch === "]") { const list = stack.pop(); stack[stack.length - 1].push(list); }
        else stack[stack.length - 1].push(value);
    }
    const args = {};
    for (let i = 0; i + 1 < stack[0].length; i += 2) args[stack[0][i]] = stack[0][i + 1];
    return {type: "new", def, id, action, target, args};
}

export function synthDefaults(buffer) {
    // The value each control of a compiled synth has when nothing sets it: {control: value}.
    try {
        const view = new DataView(buffer);
        let at = 4;
        const version = view.getInt32(at); at += 4;
        const count = () => { const v = version >= 2 ? view.getInt32(at) : view.getInt16(at); at += version >= 2 ? 4 : 2; return v; };
        const word = () => {
            const n = view.getUint8(at); at += 1;
            let s = ""; for (let i = 0; i < n; i++) s += String.fromCharCode(view.getUint8(at + i));
            at += n; return s;
        };
        at += 2; word();
        const constants = count(); // Not `at += count() * 4`: that reads `at` before count() moves it.
        at += constants * 4;
        const values = [];
        for (let n = count(); n > 0; n--) { values.push(view.getFloat32(at)); at += 4; }
        const result = {};
        for (let n = count(); n > 0; n--) { const name = word(); result[name] = values[count()]; }
        return result;
    } catch (e) { return {}; }
}

export function renameSynth(buffer, name) {
    // The same compiled synth under another name (its name follows ten bytes of heading: a length, then the letters).
    const old = new Uint8Array(buffer), rest = old.subarray(11 + old[10]), out = new Uint8Array(11 + name.length + rest.length);
    out.set(old.subarray(0, 10)); out[10] = name.length;
    for (let i = 0; i < name.length; i++) out[11 + i] = name.charCodeAt(i);
    out.set(rest, 11 + name.length);
    return out.buffer;
}

export function readPiece(bundle, files) {
    const beat = 60 / bundle.bpm;
    const strips = [];
    const busToStem = {};
    for (const m of bundle.fx) {
        if (m[0] !== "/s_new" || m[1] !== "strip") continue;
        const args = {};
        for (let i = 5; i + 1 < m.length; i += 2) args[m[i]] = m[i + 1];
        const stem = bundle.stems[args.id];
        strips[args.id] = {node: m[2], stem, args};
        busToStem[args.in] = stem;
    }
    const sections = bundle.sections.map((s) => ({
        name: s.name,
        bars: s.bars,
        events: s.events.map(([time, ...msgs]) => ({time, msgs: msgs.map(readMessage).filter(Boolean)}))
            .filter((e) => e.msgs.length),
    }));
    const ui = {};
    for (const [def, title, controls, stem] of bundle.ui || []) ui[def] = {title, controls, stem};
    // The sounds: each synth and the stem it plays into, in the order they are first heard.
    const sounds = [];
    const seen = new Set();
    for (const s of sections) for (const e of s.events) for (const m of e.msgs) {
        if (m.type !== "new") continue;
        const stem = busToStem[m.args.out] ?? null;
        const key = m.def + "|" + stem;
        if (!seen.has(key)) { seen.add(key); sounds.push({key, def: m.def, stem}); }
    }
    // A voice that has no notes yet is a sound too, where its ~ui row names a stem the track has.
    for (const [def, u] of Object.entries(ui)) {
        const key = def + "|" + u.stem;
        if (u.stem && bundle.stems.includes(u.stem) && !seen.has(key)) { seen.add(key); sounds.push({key, def, stem: u.stem}); }
    }
    // The mixer's last stage, and whether it is the desk (which has dials of its own).
    const masterMsg = bundle.fx.find((m) => m[0] === "/s_new" && m[1] === "master");
    return {files, title: bundle.title, bpm: bundle.bpm, beat, barLength: 4 * beat, numOuts: bundle.numOuts,
        stems: bundle.stems, defs: bundle.defs, fx: bundle.fx, load: bundle.load || [], strips, busToStem, sections, ui, sounds, own: sounds, defaults: {},
        pitch: bundle.pitch || {}, pitchRange: bundle.pitchRange || {}, masterNode: masterMsg ? masterMsg[2] : null, returns: readReturns(bundle.fx)};
}

const round = (x) => Math.round(x * 1e6) / 1e6;

export function sectionToNotes(piece, section) {
    // A section's events as notes that can be edited. A note's other
    // changes while it sounds (a slide's /n_set) are not kept: `lost` counts them.
    const notes = [];
    const byId = new Map();
    let lost = 0;
    for (const e of section.events) for (const m of e.msgs) {
        if (m.type === "new") {
            const args = {...m.args};
            const stem = piece.busToStem[args.out] ?? null;
            if (stem !== null) delete args.out;
            const place = (m.action === DEFAULT_PLACE[0] && m.target === DEFAULT_PLACE[1]) ? null : [m.action, m.target];
            const note = [round(e.time / piece.beat), m.def, stem, args, null, place];
            notes.push(note);
            byId.set(m.id, note);
        } else if (m.type === "set") {
            const note = byId.get(m.id);
            if (note && m.args.gate === 0 && Object.keys(m.args).length === 1) note[4] = round(e.time / piece.beat - note[0]);
            else if (note) lost++;
        }
    }
    return {notes, lost};
}

// `controls` and `end` (the section's beats) are for an instrument with an arpeggio (arp.js), `timing` for the swing (timing.js).
export function notesToEvents(piece, notes, controls = {}, end = Infinity, timing = null, riffs = null) {
    // Notes as events to send, with node IDs of their own (1, 2, ...), which the engine renumbers.
    const events = [];
    timed(piece, arpeggiated(piece, sung(piece, notes), controls, end, riffs), timing, end).forEach((n, i) => {
        const [beat, def, stem, args, length, place] = n;
        const id = i + 1;
        const all = {...args};
        delete all.chance; delete all.cond; delete all.micro; delete all.lockSlide; // (`kin` and `lock` are the engine's to lay over the dials)
        if (stem !== null) {
            const strip = piece.strips.find((s) => s && s.stem === stem);
            if (strip) all.out = strip.args.in;
        }
        // A voice that fits what it does to the note's length (a syllable) is told it, as
        if (length !== null && length !== undefined && all.noteLen === undefined && (piece.defaults[def] || {}).noteLen !== undefined) all.noteLen = length * piece.beat;
        const [action, target] = place || DEFAULT_PLACE;
        events.push({time: beat * piece.beat, msgs: [{type: "new", def, id, action, target, args: all}]});
        if (length !== null && length !== undefined) {
            events.push({time: (beat + length) * piece.beat, msgs: [{type: "set", id, args: {gate: 0}}]});
        }
    });
    return events.sort((a, b) => a.time - b.time);
}

// The song: the studio's sections in order, or the base's own order where studio.json has none. A section's `id` is what
// its note is kept under (notepad.js).
export function entries(piece, studio) {
    return studio.sections || piece.sections.map((s, i) => ({from: i, id: `s${i + 1}`}));
}

export function entryInfo(piece, entry) {
    const from = entry.from !== undefined && entry.from !== null ? piece.sections[entry.from] : null;
    return {
        name: entry.name ?? (from ? from.name : "new"),
        bars: entry.bars ?? (from ? from.bars : 4),
        edited: !!entry.notes,
        off: !!entry.off,
        from,
    };
}

// The instruments deleted from the track ("removed": stems). Their notes stay in studio.json, so that one can be brought
// back, but nothing plays or shows them.
export const removedOf = (studio) => new Set(Array.isArray(studio.removed) ? studio.removed : []);

// A section's notes and its steps without one (locks.js), which take part in the conditions of the rest.
const played = (entry, end, removed) => [...entry.notes, ...(entry.empty || []).map((n) => [n[0], n[1], n[2], {...n[3], empty: 1}, n[4], n[5]])].filter((n) => n[0] < end && !removed.has(n[2]));
export function entryEvents(piece, entry, removed = new Set(), controls = {}, timing = null, dice = 0, riffs = null) {
    const info = entryInfo(piece, entry);
    // A note past the end of a section that was shortened is not played.
    if (entry.notes) return notesToEvents(piece, ratcheted(piece, trigged(played(entry, info.bars * 4, removed), entry, dice, info.bars * 4).filter((n) => !(n[3] && n[3].empty)), info.bars * 4), controls, info.bars * 4, timing, riffs);
    if (!removed.size) return info.from.events;
    const gone = new Set();
    for (const e of info.from.events) for (const m of e.msgs) if (m.type === "new" && removed.has(piece.busToStem[m.args.out])) gone.add(m.id);
    return info.from.events.map((e) => ({...e, msgs: e.msgs.filter((m) => !gone.has(m.id))})).filter((e) => e.msgs.length);
}

export function entryNotes(piece, entry) {
    // The notes of a section, for the editor: written out if edited, else read from the base.
    if (entry.notes) return {notes: entry.notes, lost: 0};
    return sectionToNotes(piece, entryInfo(piece, entry).from);
}

// The same notes for looking at only (never to be changed): a section of the base is read once and kept.
const baseNotes = new WeakMap();
export function readNotes(piece, entry) {
    if (entry.notes) return entry.notes;
    const from = piece.sections[entry.from];
    if (!baseNotes.has(from)) baseNotes.set(from, sectionToNotes(piece, from).notes);
    return baseNotes.get(from);
}

export function pitchControl(piece, def, notes) {
    // The control that is a sound's pitch: the one the track names (~pitch),
    // or the first of freq, hz, midinote, note that its notes carry and vary.
    const named = piece.pitch && piece.pitch[def];
    if (named) return Array.isArray(named) ? named[0] : named;
    for (const c of PITCH_CONTROLS) {
        const values = new Set(notes.filter((n) => n[1] === def && n[3][c] !== undefined).map((n) => n[3][c]));
        if (values.size > 1) return c;
    }
    return null;
}

export function allNotesOf(piece, studio, key) {
    // Every note of one sound across the whole song, for templates when a note is put in.
    const result = [];
    for (const entry of entries(piece, studio)) {
        for (const n of readNotes(piece, entry)) if (n[1] + "|" + n[2] === key) result.push(n);
    }
    return result;
}

export const toMidi = (hz) => 69 + 12 * Math.log2(hz / 440);
export const toHz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

// A section's automation (as
// 1/32 beat through the section. Straight lines between points; the first value before the first point and the
// last after the last. `geo`: by ratio and not by difference, for an effect's pitches and times.
export const AUTO_STEP = 1 / 32;
export function autoValue(points, beat, geo = false) {
    if (!points.length) return 0;
    const pts = [...points].sort((a, b) => a[0] - b[0]);
    const j = pts.findIndex((p) => p[0] > beat);
    if (j < 0) return pts[pts.length - 1][1];
    if (j === 0) return pts[0][1];
    const [a, b] = [pts[j - 1], pts[j]];
    const f = (beat - a[0]) / Math.max(1e-9, b[0] - a[0]);
    return geo ? a[1] * (b[1] / a[1]) ** f : a[1] + (b[1] - a[1]) * f;
}
export function entryAuto(piece, entry, geo = () => false) {
    const out = [];
    const bars = entryInfo(piece, entry).bars;
    for (const [key, points] of Object.entries(entry.auto || {})) {
        if (!points || !points.length || key === "tempo.bpm") continue; // (The tempo's is not sent to anything: tempo.js.)
        const parts = key.split(".");
        const [def, control] = parts;   // for "mix.<stem>.<param>" def is "mix", control the stem, parts[2] the param; for "fx.<id>.<param>" control is the effect's id
        const n = Math.round(bars * 4 / AUTO_STEP), ratio = geo(key);
        const values = [];
        for (let i = 0; i < n; i++) values.push(autoValue(points, i * AUTO_STEP, ratio));
        out.push({key, def, control, param: parts[2], values});
    }
    return out;
}

// The sounds a channel was given in place of its own (studio.json's "sounds", sounds.js): each stands where the one it
// took over from stood, and of the two only what has notes is shown (the new one if neither has).
export function swapSounds(piece, studio) {
    piece.sounds = piece.own;
    const list = (studio.sounds || []).filter((s) => piece.stems.includes(s.stem));
    if (!list.length) return;
    const played = new Set(), out = [...piece.own];
    for (const e of entries(piece, studio)) for (const n of readNotes(piece, e)) played.add(n[1] + "|" + n[2]);
    for (const s of list) {
        const key = s.name + "|" + s.stem, was = s.was + "|" + s.stem;
        if (out.some((x) => x.key === key) || (!played.has(key) && played.has(was))) continue;
        const at = out.findIndex((x) => x.key === was), sound = {key, def: s.name, stem: s.stem, swap: true};
        if (at >= 0 && !played.has(was)) out.splice(at, 1, sound); else out.splice(at < 0 ? out.length : at + 1, 0, sound);
    }
    piece.sounds = out;
}
