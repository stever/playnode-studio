// record.js — keeping what is played on the keyboard (keys.js) while the track plays: each key is a note of the section
// heard, where it was heard. While recording it is written as it is pressed, and is there the next time round; each time
// through a section is one step of the history. What was played and not recorded is remembered, for "Keep".
// A channel's swing and shift (timing.js) are taken off first, or they would be put on twice.
import {speaks} from "./words.js";
import {swingOf, lateOf} from "./timing.js";
import {q} from "./clips.js";
import {entryInfo, readNotes, toMidi} from "./track.js";
import {pitchOf} from "./parts.js";

const STEP = 0.25, SHORTEST = 0.06;
export function unswung(beat, swing) {
    const pair = Math.floor(beat * 2 + 1e-6) / 2, r = beat - pair, half = STEP * (1 + swing);
    return pair + (r < half ? r / (1 + swing) : STEP + (r - half) / (1 - swing));
}
// The beat to write for one heard at `beat`; `grid` in beats, 0 for just as it was played.
export function writtenAt(piece, timing, def, stem, beat, grid) {
    const b = unswung(beat - lateOf(timing, stem) / 1000 / piece.beat, speaks(piece, def) ? 0 : swingOf(timing, stem));
    return grid ? Math.round(b / grid) * grid : b;
}

// `ctx`: {engine, piece(), studio(), sections() (written out, to be changed), begin(), commit(label), shown(), say(text), start(wait): play from the playhead, `wait` beats from now}
export class Recorder {
    constructor(ctx) {
        this.ctx = ctx; this.on = false; this.held = new Map(); this.played = []; this.count = 0; this.pass = null; this.clicked = 0;
        this.set = {grid: STEP, click: false, countIn: true};
        try { Object.assign(this.set, JSON.parse(localStorage.getItem("studio.record") || "{}")); } catch (e) { /* as it comes */ }
        setInterval(() => this.tick(), 40);
        ctx.engine.on((type) => {
            if (["pause", "stop", "end"].includes(type)) this.end();
            if (type === "play") { this.played = []; this.pass = null; this.clicked = -Infinity; }
        });
    }
    keep() { try { localStorage.setItem("studio.record", JSON.stringify(this.set)); } catch (e) { /* not kept */ } }
    // The section being heard: {entry, start, bars, beat}, `beat` less than its first while it is counted in.
    where() {
        const e = this.ctx.engine;
        if (!e.playing || !e.position.start || e.ended) return null;
        const now = e.now(), p = e.before && now < e.position.start ? e.before : e.position;
        return {entry: p.entry, start: p.start, end: Math.round(e.beatAt(p, p.start + p.length)), from: p.skip, beat: e.beatAt(p, now)};
    }
    async toggle() {
        if (this.on) { this.end(); return; }
        this.on = true; this.count = 0; this.pass = null; this.ctx.shown();
        const e = this.ctx.engine;
        if (!e.playing || e.ended) { try { await this.ctx.start(this.set.countIn ? 4 : 0); } catch (err) { this.on = false; this.ctx.shown(); throw err; } }
    }
    end() {
        for (const id of [...this.held.keys()]) this.up(id);
        const was = this.on;
        this.write();
        this.on = false;
        if (was) this.ctx.shown();
    }
    // What is written of this time through becomes a step.
    write() {
        if (!this.count && !this.sized) return;
        const n = this.count; this.count = 0; this.sized = false;
        this.ctx.commit(n ? `Record ${n} note${n === 1 ? "" : "s"}` : "Record how long a note is held");
    }
    down(id, def, stem, args, place) {
        const at = this.where();
        if (!at || id === null || id === undefined) return;
        const piece = this.ctx.piece(), values = JSON.parse(JSON.stringify(args));
        for (const k of ["say", "noteLen", "wordAt", "noteAt", "chance", "ratchet", "ratchetTo", "slideFrom", "out"]) delete values[k];
        const h = {...at, def, stem, values, place: place ? [...place] : null, gated: (piece.defaults[def] || {}).gate !== undefined, long: SHORTEST};
        this.held.set(id, h); this.played.push(h);
        if (this.played.length > 4000) this.played.shift();
        if (this.on) { this.put(h); this.ctx.shown(true); }
    }
    up(id) {
        const h = this.held.get(id);
        if (!h) return;
        this.held.delete(id);
        const at = this.where();
        // Held over the section's end, it ends there.
        h.long = Math.max(SHORTEST, (at && at.start === h.start ? Math.min(at.beat, h.end) : h.end) - h.beat);
        if (h.note && h.gated) { this.ctx.begin(); this.size(h); this.sized = true; this.ctx.shown(true); }
    }
    size(h) { if (h.gated) h.note[4] = Math.round(Math.max(SHORTEST, Math.min(h.long, h.end - h.note[0])) * 1000) / 1000; }
    // A key as a note of its section; one that comes to its end is the first of what follows. None twice in one place.
    put(h) {
        const piece = this.ctx.piece(), studio = this.ctx.studio(), grid = this.set.grid, e = this.ctx.engine;
        let entry = h.entry, beat = writtenAt(piece, studio.timing, h.def, h.stem, h.beat, grid);
        if (beat < h.from - 1e-6) { if (h.beat < h.from - 0.5) return false; beat = h.from; } // While it is counted in; or just ahead of the first beat.
        if (beat >= h.end - 1e-6) {
            if (!grid) beat = h.end - 0.01;
            else { beat -= h.end; if (!e.loop) entry = e.songEntries().findIndex((x, i) => i > entry && !x.off); }
        }
        this.ctx.begin();
        const list = this.ctx.sections(), s = list[entry];
        if (!s) return false;
        if (!s.notes) { const bars = entryInfo(piece, s).bars; s.notes = JSON.parse(JSON.stringify(readNotes(piece, s))); if (s.bars == null) s.bars = bars; }
        const note = [Math.max(0, Math.round(beat * 1000) / 1000), h.def, h.stem, h.values, h.gated ? SHORTEST : null, h.place];
        const mine = s.notes.filter((n) => n[1] === h.def && n[2] === h.stem), pitch = pitchOf([...mine, note], (piece.pitch || {})[h.def], piece.defaults[h.def] || {});
        const at = (n) => { const v = pitch ? n[3][pitch.control] ?? (piece.defaults[h.def] || {})[pitch.control] : 0; return typeof v === "number" ? (pitch && !pitch.midi ? Math.round(toMidi(v)) : Math.round(v)) : JSON.stringify(v); };
        const same = (n) => q(n[0]) === q(note[0]) && at(n) === at(note);
        if (mine.some(same)) return false;
        h.note = note; this.size(h);
        s.notes.push(note); s.notes.sort((a, b) => a[0] - b[0]);
        this.count++;
        return true;
    }
    // What was played since Play and not recorded: the last time through each section that any of it was in.
    keepPlayed() {
        const last = new Map(), mine = this.played.filter((h) => !h.note);
        for (const h of mine) last.set(h.entry, Math.max(last.get(h.entry) ?? -Infinity, h.start));
        for (const h of mine) if (h.start === last.get(h.entry)) this.put(h);
        this.played = this.played.filter((h) => this.held.size && [...this.held.values()].includes(h));
        const n = this.count;
        this.write();
        this.ctx.say(n ? `Kept ${n} note${n === 1 ? "" : "s"}` : "Nothing new to keep: play the keyboard while the track plays");
        return n;
    }
    tick() {
        const at = this.where(), e = this.ctx.engine;
        if (!at) return;
        if (this.pass !== null && this.pass !== at.start) { for (const [id, h] of this.held) if (h.start === this.pass) this.up(id); this.write(); }
        this.pass = at.start;
        // The metronome, a little ahead: the section being heard and the one made ready after it.
        const now = e.now(), to = now + 0.2;
        for (const p of [e.before, e.position]) {
            if (!p || !p.start) continue;
            const first = e.timeAt(p, p.skip), from = Math.max(now, this.clicked + 0.02);
            const end = p === e.before ? e.position.start : p.start + p.length;
            for (let k = Math.ceil(e.beatAt(p, from) - 1e-6); e.timeAt(p, k) < Math.min(to, end - 0.01); k++) {
                const t = e.timeAt(p, k), counting = t < first - 0.01;
                if (counting ? !(this.on && this.set.countIn && p === e.position && !this.led(p)) : !this.set.click) continue;
                e.click(t, k % 4 === 0); this.clicked = t;
            }
        }
    }
    // A section that begins as the one before it ends is not counted in.
    led(p) { const b = this.ctx.engine.before; return !!b && Math.abs(b.start + b.length - p.start) < 0.05; }
}
