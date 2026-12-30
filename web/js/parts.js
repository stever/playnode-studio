// parts.js — giving a track's parts to other instruments when its instruments are changed. Only data in and out, no page: instruments.js
// is the dialog. A part is one sound of a track (a synth on a stem).
import {toHz} from "./track.js";
import {WORD} from "./words.js";
import {pruneEffects} from "./fx.js";

// What a part is, by the names of its stem and its synth, and the voices that suit it, best first.
const ROLES = [
    ["voice", /vox|voice|vocod|speak|speech|talk|word|choir|sing/, []],
    ["kick", /kick|^kik|^bd|bassdrum|boom|thump|thud/, ["kick"]],
    ["clap", /clap|^cp\d*$/, ["clap", "snare"]],
    ["snare", /snare|^snr|^sd|snap|crack/, ["snare"]],
    ["rim", /rim|^rs\d*$|clave|block|knock/, ["rim"]],
    ["crash", /crash|cymbal|^cy\d*$|^cr\d*$/, ["cymbal"]],
    ["ride", /ride|^rd\d*$/, ["cymbal", "hat"]],
    ["cowbell", /cowbell|^cow|^cb\d*$/, ["cowbell"]],
    ["open hat", /open|ohat|^oh\d*$/, ["open"]],
    ["hat", /hat|closed|^ch\d*$|shak|tick|maraca|tamb/, ["hat"]],
    ["low tom", /low.?tom|tom.?low|^lt\d*$|^lc\d*$/, ["lowtom"]],
    ["high tom", /hi(gh)?.?tom|tom.?hi|^ht\d*$|^hc\d*$/, ["hightom"]],
    ["tom", /tom|conga|bongo|^mt\d*$|^mc\d*$/, ["midtom"]],
    ["zap", /zap|zip|laser|chirp/, ["pulse"]],
    ["percussion", /perc|metal|wood|clang|tin|glass/, ["rim", "cowbell"]],
    ["bass", /bass|^sub|acid|growl/, ["girn"]],
    ["strings", /string/, ["haar"]],
    ["chords", /pad|chord|stab|organ|keys|piano/, ["haar"]],
    ["lead", /lead|riff|arp|seq|blip|bleep|pluck|hook|melod|synth|bell|line|ping/, ["girn", "haar"]],
];
export function roleOf(def, stem) {
    // The stem says what the part is (a "thump" on the zip's stem is a layer of the zip, not a kick), except where it
    // holds several different things: hats, toms, percussion and cymbals, whose synths' names say which.
    const read = (name) => { const r = ROLES.find(([, re]) => re.test((name || "").toLowerCase())); return r && {role: r[0], voices: r[2]}; };
    const byStem = read(stem), several = !byStem || ["hat", "tom", "percussion", "crash"].includes(byStem.role);
    return (several && read(def)) || byStem || {role: "other", voices: []};
}

export function suggest(part, machines, catalogue) {
    // The voice a part goes to unless it is told otherwise: null leaves it out.
    const have = new Set(catalogue.filter((m) => machines.includes(m.id)).flatMap((m) => m.voices.map((v) => v.def)));
    return part.voices.find((v) => have.has(v)) || null;
}

// ---- reading a part's notes ----
// Which control holds a sound's pitch, and whether it is in Hz or MIDI notes.
const HZ = ["freq", "hz"], NAMES = ["midinote", "note", "pitch", "key", "n1"];
const flat = (v) => Array.isArray(v) ? v.flat(Infinity) : [v];
export function pitchOf(notes, named, defaults = {}) {
    const tries = [...(named ? [named].flat() : []), ...HZ, ...NAMES];
    for (const c of tries) {
        const values = notes.map((n) => n[3][c]).filter((v) => v !== undefined).flatMap(flat);
        if (!values.length || values.some((v) => typeof v !== "number")) continue;
        let lo = Infinity, hi = -Infinity;   // not Math.min(...values): a long part has too many to pass
        for (const v of values) { if (v < lo) lo = v; if (v > hi) hi = v; }
        if (HZ.includes(c) ? lo >= 15 && hi < 16000 : lo >= 12 && hi <= 127) return {control: c, midi: !HZ.includes(c), from: "notes"};
        if (named && c === tries[0] && lo >= 128 && hi < 16000) return {control: c, midi: false, from: "notes"};
    }
    for (const c of HZ) if (defaults[c] >= 15 && defaults[c] < 16000) return {control: c, midi: false, from: "synth"};
    return null;
}
// A note some octaves up or down, by its pitch (`pitch` from pitchOf): a chord whole, and the note it slides from.
export function shiftNote(n, pitch, octaves, defaults = {}) {
    if (!pitch || !octaves) return n;
    const a = n[3], move = (v) => Array.isArray(v) ? v.map(move) : typeof v !== "number" ? v : pitch.midi ? v + 12 * octaves : Math.round(v * 2 ** octaves * 1000) / 1000;
    const names = [pitch.control, "slideFrom", ...(pitch.control === "n1" ? Object.keys(a).filter((k) => /^n[2-9]$/.test(k)) : [])];
    if (a[pitch.control] === undefined && defaults[pitch.control] !== undefined) a[pitch.control] = defaults[pitch.control];
    for (const k of names) if (a[k] !== undefined && (k !== "slideFrom" || a[k] > 0)) a[k] = move(a[k]);
    return n;
}
function pitches(note, pitch, defaults) {
    // A note's pitches in Hz: more than one for a chord (a list, or n1 n2 n3 ...).
    const a = note[3];
    const v = a[pitch.control] ?? defaults[pitch.control];
    let all = flat(v);
    if (pitch.control === "n1") for (let i = 2; a["n" + i] !== undefined; i++) all.push(a["n" + i]);
    all = all.filter((x) => typeof x === "number" && (pitch.midi ? x >= 12 && x <= 127 : x >= 15));
    return [...new Set(all)].map((x) => pitch.midi ? toHz(x) : x);
}

export function partsOf(piece, sections, isPart = () => true) {
    // The parts that play in these sections ({name, bars, notes}), in the order they are first heard.
    const parts = new Map();
    for (const s of sections) for (const n of s.notes) {
        const key = n[1] + "|" + n[2];
        if (n[1] === WORD || !isPart(n[1])) continue; // (Words go with the voice that says them.)
        if (!parts.has(key)) parts.set(key, {key, def: n[1], stem: n[2], notes: []});
        parts.get(key).notes.push(n);
    }
    return [...parts.values()].map((p) => ({...p, count: p.notes.length, ...roleOf(p.def, p.stem),
        pitch: pitchOf(p.notes, piece.pitch[p.def], piece.defaults[p.def])}));
}

const near = (x, d = 6) => Math.round(x * 10 ** d) / 10 ** d;

export function convert(sections, parts, to, {catalogue, defaults = {}, beat, newBeat = beat, level = true}) {
    // The sections with each part's notes given to another voice. `to` is {part key: voice, or null to leave it out};
    // notes of a part it does not name stay as they are. beat and newBeat are seconds a beat, before and after.
    // level: levels belong to the synths they were written for, so each part's loud notes become 1, the machines' plain hit.
    const voices = Object.fromEntries(catalogue.flatMap((m) => m.voices.map((v) => [v.def, v])));
    const byKey = Object.fromEntries(parts.map((p) => [p.key, p]));
    const loud = {};
    for (const p of parts) {
        const amps = p.notes.map((n) => n[3].amp).filter((a) => typeof a === "number" && a > 0).sort((a, b) => a - b);
        loud[p.key] = level && amps.length ? amps[Math.floor((amps.length - 1) * 0.9)] : 1;
    }
    return sections.map((s) => {
        const out = [], moved = new Set();
        const starts = {};   // each part's start times, for a note that does not say how long it is
        for (const n of s.notes) (starts[n[1] + "|" + n[2]] = starts[n[1] + "|" + n[2]] || []).push(n[0]);
        for (const l of Object.values(starts)) l.sort((a, b) => a - b);
        for (const n of s.notes) {
            const key = n[1] + "|" + n[2], target = to[key];
            if (target === undefined) { out.push(n); continue; }
            if (target === null) continue;
            const voice = voices[target], part = byKey[key], a = n[3];
            if (a.amp === 0) continue;
            const amp = typeof a.amp === "number" ? near(Math.min(level ? 1.6 : 4, Math.max(0.05, a.amp / loud[key])), 3) : 1;
            moved.add(target);
            if (!voice.pitched) { out.push([n[0], target, voice.stem, {amp}, null, null]); continue; }
            const next = starts[key].find((t) => t > n[0] + 1e-6);
            const own = n[4] ?? (typeof a.len === "number" && a.len > 0 ? a.len / beat : null);
            const length = near(Math.max(0.05, own ?? Math.min(1, (next ?? Infinity) - n[0])));
            const hz = part.pitch ? pitches(n, part.pitch, defaults[n[1]] || {}) : [];
            for (const f of hz.length ? hz : [toHz(voice.note)]) {
                const args = {amp, freq: near(f, 3)};
                if (typeof a.slideFrom === "number" && a.slideFrom > 0 && /101b*$/.test(target)) args.slideFrom = near(a.slideFrom, 3);
                out.push([n[0], target, voice.stem, args, length, null]);
            }
        }
        out.sort((a, b) => a[0] - b[0]);
        return {...s, notes: spaced(single(out, moved), moved, voices, newBeat)};
    });
}

function single(notes, moved) {
    // Studies often build one drum from two or three synths at once: where they were given one voice, one hit is left,
    // the louder. Two notes are one hit when they start within 1/50 beat (and, on a synth, at the same pitch).
    const kept = [], last = new Map();
    for (const n of notes) {
        if (!moved.has(n[1])) { kept.push(n); continue; }
        const k = n[1] + "|" + (n[3].freq !== undefined ? Math.round(120 * Math.log2(n[3].freq)) : "");
        const i = last.get(k);
        if (i !== undefined && n[0] - kept[i][0] < 0.02) {
            if ((n[3].amp ?? 1) > (kept[i][3].amp ?? 1)) kept[i] = [kept[i][0], ...n.slice(1)];
            continue;
        }
        last.set(k, kept.length);
        kept.push(n);
    }
    return kept;
}

function spaced(notes, moved, voices, beat) {
    // Hats, cowbell and cymbal stop at their next hit (`gap`, in seconds), and an open hat at the next closed one.
    return notes.map((n, i) => {
        const v = voices[n[1]];
        if (!v || !v.gap || !(moved.has(n[1]) || moved.has(v.choke))) return n;
        const next = notes.slice(i + 1).find((m) => m[0] > n[0] + 1e-6 && (m[1] === n[1] || m[1] === v.choke));
        const args = {...n[3]};
        delete args.gap;
        if (next) args.gap = near((next[0] - n[0]) * beat);
        return [n[0], n[1], n[2], args, n[4], n[5]];
    });
}

export function prune(studio, machines, catalogue) {
    // A session without the settings of machines it no longer has: their dials, strips and curves, and the patches.
    const chosen = catalogue.filter((m) => machines.includes(m.id));
    const defs = new Set(chosen.flatMap((m) => m.voices.map((v) => v.def))), stems = new Set(chosen.flatMap((m) => m.voices.map((v) => v.stem)));
    if (studio.sounds) { studio.sounds = studio.sounds.filter((s) => stems.has(s.stem)); for (const s of studio.sounds) defs.add(s.name); if (!studio.sounds.length) delete studio.sounds; }
    const okDef = (d) => defs.has(d);
    const keep = (o, ok) => { for (const k of Object.keys(o || {})) if (!ok(k)) delete o[k]; };
    keep(studio.controls, okDef);
    keep(studio.riffs, okDef);
    keep(studio.mix, (k) => stems.has(k));
    for (const s of studio.sections || []) keep(s.auto, (k) => { const [a, b] = k.split("."); return ["desk", "echo", "verb", "fx"].includes(a) || (a === "mix" ? stems.has(b) : okDef(a)); });
    pruneEffects(studio, (s) => stems.has(s));
    return studio;
}
