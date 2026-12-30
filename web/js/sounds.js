// sounds.js — trying other sounds for a channel: its notes stay where they are and another instrument plays them. The
// finder lists the instruments' voices (with their presets) and the track's own sounds. A press
// changes the sound in every section at once and leaves the panel open, so that several can be tried while it plays.
//
// In studio.json: the notes name the new synth, and "sounds" says what it is: {stem, name, id, voice, was, like, bufs, shift}. `name`
// is the synth's name on this channel, so its dials are its own; `id` and `voice` are the machine or instrument and
// the voice of it (none for a sound of the track's own); `was` is the synth the channel had to begin with, and `like`
// one of that synth's notes, [values, length, place], to go back by.
import {entryNotes, entryInfo, entries, readNotes, toMidi} from "./track.js";
import {channelName} from "./fx.js";
import {convert, partsOf, pitchOf, roleOf, shiftNote} from "./parts.js";
import {openPanel, closePanel, octaveSwitch} from "./openpanel.js";
import {headingOf} from "./cards.js";

const copy = (x) => JSON.parse(JSON.stringify(x));
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const near = (x) => Math.round(x * 1000) / 1000;

// What can be chosen for a sound, [{tab, group, title, about, key, voice?, preset?, own?}].
export function choices(piece, studio, lane, bank) {
    const out = [], entry = (studio.sounds || []).find((s) => s.stem === lane.stem && s.name === lane.def);
    for (const v of bank) {
        const drum = !v.pitch, role = roleOf(v.voice, "").role;
        const group = !drum ? headingOf(v.id, v.group) : /tom/.test(role) ? "Toms" : role === "other" ? "Percussion" : role[0].toUpperCase() + role.slice(1);
        out.push({tab: drum ? "drums" : "synths", group, title: v.title, about: v.about, key: v.key, voice: v});
        for (const p of Object.keys(v.presets || {})) out.push({tab: drum ? "drums" : "synths", group, title: `${v.title} · ${p}`, about: v.about, key: `${v.key} ${p}`, voice: v, preset: p});
    }
    // The track's own: not the instruments', which are listed already, nor another on the same channel.
    const offered = new Set([...bank.map((v) => v.voice), ...bank.map((v) => v.key), ...(studio.instruments || []).map((e) => e.name || e)]), seen = new Set();
    for (const s of piece.own) {
        const was = entry && s.key === `${entry.was}|${lane.stem}`;
        if (!was && (offered.has(s.def) || s.stem === lane.stem || seen.has(s.def))) continue;
        seen.add(s.def);
        const title = (piece.ui[s.def] || {}).title || s.def;
        out.push({tab: "own", group: was ? "What this channel had first" : "Other sounds of this track", title, about: was ? "" : `From ${channelName(studio, s.stem)}, with its dials`, key: `own ${s.def}`, own: s.def, first: was});
    }
    return out;
}

// One go at a channel's sound. It remembers the notes as they were, and every sound tried is made from those, so that
// trying ten of them wears nothing away and the first can be put back exactly.
export class Trial {
    constructor(ctx, lane) { this.ctx = ctx; this.lane = {def: lane.def, stem: lane.stem}; this.first = null; this.dials = new Map(); this.on = null; this.octave = 0; }

    mine(studio) {
        const {def, stem} = this.lane;
        return entries(this.ctx.piece(), studio).map((e) => readNotes(this.ctx.piece(), e).filter((n) => n[1] === def && n[2] === stem));
    }

    // Changes `studio` so that `to` (one of the choices, or null for the sound it had) plays the notes, `octave` octaves
    // from where they were when this began; null for as they were. Answers its name; `this.octave` is where they are now.
    put(studio, to, octave = this.octave) {
        const piece = this.ctx.piece(), {def, stem} = this.lane, now = this.mine(studio);
        const entry = (studio.sounds || []).find((s) => s.stem === stem && s.name === def);
        // Edited since the last try, or the first: from here on it is made from these.
        if (!this.first || JSON.stringify(now) !== this.wrote) this.first = {octave: this.octave, def, entry: entry && copy(entry), dials: copy((studio.controls || {})[def] || null), notes: copy(now)};
        // (Notes edited since carry the octaves moved so far.)
        const first = this.first;
        this.octave = octave ?? first.octave;
        const by = this.octave - first.octave, was = first.entry ? first.entry.was : first.def;
        if (this.on) this.dials.set(this.on, copy((studio.controls || {})[def] || null));
        // The voice it had, chosen from the list, is the one it had, dials and all, and not a second copy.
        if (to && to.voice && !to.preset) {
            if (first.entry ? first.entry.id === to.voice.id && first.entry.voice === to.voice.voice : to.voice.voice === first.def) to = null;
            else if (first.entry && first.entry.was === to.voice.voice && piece.defs.includes(was)) to = {own: was, first: true, key: to.key};
        }
        let name = to ? to.own || `${stem}_${to.voice.key}` : first.def, made = first.notes, next = to ? null : first.entry;
        if (to) {
            const played = (n) => n !== def && entries(piece, studio).some((e) => readNotes(piece, e).some((x) => x[1] === n && x[2] === stem));
            if (!to.own) while (played(name)) name += "b"; // Another sound of this channel has it: kept apart.
            made = this.converted(first, name, to);
            if (!to.first) {
                const one = first.entry ? null : first.notes.flat()[0];
                next = {stem, name, ...(to.voice ? {id: to.voice.id, voice: to.voice.voice} : {}), was};
                const like = first.entry ? first.entry.like : one && copy([one[3], one[4] ?? null, one[5] ?? null]);
                if (like) next.like = like;
            }
        }
        if (by && first.notes.flat().length) {
            const pitch = to && to.voice ? (to.voice.pitch ? {control: to.voice.pitch, midi: !!to.voice.midi} : null)
                : pitchOf((to ? made : first.notes).flat(), piece.pitch[name], piece.defaults[name] || {});
            made = made.map((list) => list.map((n) => shiftNote(copy(n), pitch, by, piece.defaults[name] || {})));
        }
        if (first.notes.some((l) => l.length) || now.some((l) => l.length) || made.some((l) => l.length)) {
            if (!studio.sections) studio.sections = piece.sections.map((s, i) => ({from: i}));
            studio.sections.forEach((e, i) => {
                if (!now[i].length && !made[i].length) return;
                const info = entryInfo(piece, e), notes = entryNotes(piece, e).notes.filter((n) => !(n[1] === def && n[2] === stem));
                if (!e.notes && e.bars == null) e.bars = info.bars;
                e.notes = [...notes, ...copy(made[i])].sort((a, b) => a[0] - b[0]);
            });
        }
        // The sound that goes takes its dials and curves with it, if it was only here in place of another.
        if (entry && name !== def) {
            if (entry.id && studio.controls) delete studio.controls[def];
            if (entry.id) for (const e of studio.sections || []) for (const k of Object.keys(e.auto || {})) if (k.split(".")[0] === def) { delete e.auto[k]; if (!Object.keys(e.auto).length) delete e.auto; }
        }
        studio.sounds = (studio.sounds || []).filter((s) => s !== entry);
        if (next) studio.sounds.push(copy(next));
        if (!studio.sounds.length) delete studio.sounds;
        // Its dials: as they were left when it was tried before, or its preset's.
        const key = to ? to.key : "first";
        if (next && next.id) {
            const dials = this.dials.has(key) ? this.dials.get(key) : to ? (to.preset ? {...to.voice.presets[to.preset]} : null) : first.dials;
            if (!studio.controls) studio.controls = {};
            if (dials) studio.controls[name] = copy(dials); else delete studio.controls[name];
        }
        if (studio.controls && !Object.keys(studio.controls).length) delete studio.controls;
        this.on = key;
        this.lane = {def: name, stem};
        this.wrote = JSON.stringify(this.mine(studio));
        return name;
    }

    // The first notes played by another synth: their times, lengths, pitches and loudness, and nothing else of the old one's.
    converted(first, name, to) {
        const piece = this.ctx.piece(), stem = this.lane.stem, all = first.notes.flat();
        if (!all.length) return first.notes;
        // A sound of the track's own is played by a note of its own.
        const own = to.own || null, defaults = piece.defaults[own] || {}, sample = own ? this.sample(own, to.first) : null;
        const pitch = own ? pitchOf(sample ? [[0, own, stem, sample[0]]] : [], piece.pitch[own], defaults) : null;
        const voice = own ? {def: name, stem, pitched: !!pitch, note: 48} : {def: name, stem, pitched: !!to.voice.pitch, note: to.voice.note ?? 48, gap: to.voice.gap};
        // A machine's plain hit is 1; a sound of the track's own has levels of its own.
        const plain = !!(first.entry && first.entry.id) || this.ctx.bank().some((v) => v.voice === first.def);
        const part = partsOf(piece, [{notes: all}]);
        const out = convert(first.notes.map((notes) => ({notes})), part, {[part[0].key]: name}, {catalogue: [{voices: [voice]}], defaults: piece.defaults, beat: piece.beat, level: !plain}).map((s) => s.notes);
        if (!own || !sample) return out;
        // One of the track's own is played as its own notes are, but for the pitch, the length and the loudness.
        const [args, length, place] = sample;
        return out.map((list) => list.map(([beat, , , a, len]) => {
            const b = copy(args);
            delete b.slideFrom;
            if (typeof b.amp === "number") b.amp = near(b.amp * a.amp); else if (defaults.amp !== undefined) b.amp = a.amp;
            if (pitch && a.freq) b[pitch.control] = near(pitch.midi ? toMidi(a.freq) : a.freq);
            if (typeof b.len === "number" && len) b.len = near(len * piece.beat);
            return [beat, name, stem, b, length === null || length === undefined ? null : len ?? length, place ? [...place] : null];
        }));
    }
    // A note of a synth of the track's own: [values, length, place].
    sample(def, first) {
        const entry = this.first.entry;
        if (first && entry && entry.like) return entry.like;
        for (const s of this.ctx.piece().sections) for (const e of s.events) for (const m of e.msgs) if (m.type === "new" && m.def === def) {
            const n = readNotes(this.ctx.piece(), {from: this.ctx.piece().sections.indexOf(s)}).find((x) => x[1] === def);
            return [n[3], n[4], n[5]];
        }
        return null;
    }
}

// showSoundFinder(anchor, {title, about, tab, role, list, first, octave, empty, pick(choice or null, octaves or null, with its own line)}): `list` from choices().
const TABS = [["synths", "Synths"], ["drums", "Drums"], ["own", "In this track"]];
export function showSoundFinder(anchor, {title, warn, tab, role, list, on, octave, pick, keys}) {
    const box = el("div", "pattern-finder sound-finder"), head = el("div", "pf-head"), tabs = el("div", "pf-kinds"), box2 = el("div", "pf-list"), foot = el("div", "pf-foot");
    const back = el("button", "small", "As it was"), shut = el("button", "small pf-close", "Close"), said = el("span", "dim");
    box.setAttribute("role", "dialog");
    head.append(el("span", "title", "Sound"), el("span", "pf-for", title), shut);
    back.title = "The sound, and the notes, as they were when this was opened";
    foot.append(back, said);
    box.append(head, tabs, box2, foot);
    if (warn) box.insertBefore(el("div", "warn sf-warn", warn), foot);
    const kinds = TABS.filter(([k]) => list.some((c) => c.tab === k));
    if (!kinds.some(([k]) => k === tab)) tab = kinds[0][0];
    let turn = 0;
    const say = (text, bad) => { said.textContent = text; said.className = bad ? "warn" : "dim"; };
    const tell = "A press gives the channel that sound in every section, and plays on. Up and Down try the next.";
    say(tell);
    const had = on;
    let chosen = null, oct = 0;
    // The octave stays as set from one sound to the next; "As it was" puts that back too.
    const octaves = octave ? octaveSwitch(0, (v) => { oct = v; choose(chosen, v); }) : null;
    const choose = async (c, o = oct) => {
        const mine = ++turn;
        chosen = c;
        on = c ? c.key : had;
        box2.querySelectorAll(".pf-item").forEach((b) => b.classList.toggle("on", b.choice.key === on));
        try { const now = await pick(c, o); if (mine === turn) { say(tell); if (typeof now === "number") { oct = now; if (octaves) octaves.show(now); } } } catch (e) { if (mine === turn) say(e.message, true); }
    };
    const item = (c) => {
        const b = el("button", "pf-item"); b.type = "button"; b.choice = c;
        b.append(el("span", "sf-title", c.title), el("span", "pf-name", c.about));
        b.title = c.about || c.title;
        b.classList.toggle("on", c.key === on);
        b.addEventListener("click", () => choose(c));
        return b;
    };
    const draw = () => { list2(); if (box.fit) box.fit(); };       // (a tab with more rows makes the panel taller)
    const list2 = () => {
        tabs.querySelectorAll("[data-kind]").forEach((b) => b.classList.toggle("on", b.dataset.kind === tab));
        box2.textContent = "";
        const here = list.filter((c) => c.tab === tab), groups = [...new Set(here.map((c) => c.group))];
        // The kind of drum this is, or the basses for a bass, first.
        const mine = (g) => here.some((c) => c.group === g && c.first) ? -1 : role && g.toLowerCase().includes(role) ? 0 : 1;
        for (const g of groups.sort((a, b) => mine(a) - mine(b))) {
            box2.append(el("div", "pf-group", g));
            for (const c of here.filter((x) => x.group === g)) box2.append(item(c));
        }
    };
    for (const [k, name] of kinds) {
        const b = el("button", "small", name); b.type = "button"; b.dataset.kind = k;
        b.addEventListener("click", () => { tab = k; box2.scrollTop = 0; draw(); });
        tabs.append(b);
    }
    if (octaves) tabs.append(octaves);
    back.addEventListener("click", () => choose(null, null));
    shut.addEventListener("click", closePanel);
    box.addEventListener("keydown", (e) => {
        if (e.key === " ") { e.preventDefault(); e.stopPropagation(); keys.play(); }
        else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault(); e.stopPropagation();
            const all = [...box2.querySelectorAll(".pf-item")], at = all.findIndex((b) => b.classList.contains("on")), next = all[at < 0 ? 0 : Math.max(0, Math.min(all.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))];
            if (next && !(at >= 0 && all[at] === next)) { next.focus(); next.scrollIntoView({block: "nearest"}); next.click(); }
        }
    });
    draw();
    openPanel(box, anchor);
    (box2.querySelector(".on") || box2.querySelector(".pf-item"))?.focus({preventScroll: true});
}
