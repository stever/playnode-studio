// clips.js — a section's part for one stem, cut into clips: stretches where one pattern of 1 to 16 bars repeats.
// The cuts are chosen within one section (a
// section can be moved, so a clip never crosses into the next). They are found again from the notes, so an edit to one
// repeat alone splits a clip by itself. Only a clip made or repeated by hand is kept in studio.json, as its place in the
// section's "clips": [{"stem", "from", "bars", "loop"}] (`loop` where it repeats); it stays one clip whatever is written in it.
// A clip is {stem, from, bars, loop, empty}, in bars from the section's start; `empty` is a stretch with nothing in it,
// `made` a clip made by hand and `blank` one of those with no notes yet.
// A clip made to repeat every so many steps (`loop` 7/16 of a bar) goes round against the bar. That too is only a way of
// writing notes: every repeat is there in the section, so nothing else need know of it.
import {toMidi} from "./track.js";

const MAXLOOP = 16;
export const q = (beat) => Math.round(beat * 48) / 48; // A twelfth of a sixteenth: played timing counts as on the grid.
export const lengthOf = (piece, n) => n[4] ?? (typeof n[3].len === "number" ? n[3].len / piece.beat : 0);

export function pitchOf(n, control) {
    const v = control ? n[3][control] : undefined;
    if (typeof v !== "number") return NaN;
    return control === "freq" || control === "hz" ? toMidi(v) : v;
}

// What is played in each bar, as text that can be compared: places, lengths, sounds and pitches, but not loudness or
// filters, so a part that fades in is one clip. A note held over from an earlier bar counts as starting with the bar.
function barKeys(piece, notes, bars, pitches) {
    const n = Math.ceil(bars - 1e-6), keys = Array.from({length: n}, () => []);
    for (const note of notes) {
        if (typeof note[3].amp === "number" && Math.abs(note[3].amp) < 1e-4) continue;
        const at = q(note[0]), len = lengthOf(piece, note), m = pitchOf(note, pitches.get(note[1] + "|" + note[2]));
        const what = `${note[1]},${isFinite(m) ? m.toFixed(1) : ""}${note[6] ? "," + JSON.stringify(note[6].w) : ""}`; // Other words, another pattern.
        for (let b = Math.max(0, Math.floor(at / 4)); b < n; b++) {
            const rel = Math.round((at - b * 4) * 48) / 48, left = rel + len;
            if (rel >= 0) keys[b].push([rel, Math.round(Math.min(len, 4 - rel) * 8) / 8, what]);
            else if (left >= 1) keys[b].push([0, Math.round(Math.min(left, 4) * 8) / 8, what]);
            else break;
        }
    }
    return keys;
}
const text = (key, beats = 4) => key.filter((k) => k[0] < beats).map(([a, l, w]) => `${a.toFixed(3)}/${Math.min(l, beats - a).toFixed(2)}/${w}`).sort().join(" ");

// Whether a clip that repeats every `loop` bars goes round against the bar, and what its loop is called.
export const against = (loop) => Math.abs(loop - Math.round(loop)) > 1e-6;
export const loopName = (loop) => { const n = Math.round((against(loop) ? loop * 16 : loop) * 100) / 100; return `${n} ${against(loop) ? "step" : "bar"}${n === 1 ? "" : "s"}`; };

// The same as `repeats` for one that does: its notes by their place in the loop, the last time round cut short by its end.
function goesRound(piece, notes, clip, loop, pitches) {
    const L = loop * 4, end = clip.bars * 4, rounds = Array.from({length: Math.ceil(end / L - 1e-6)}, () => []);
    for (const n of notes) {
        const at = q(n[0]) - clip.from * 4;
        if (at < -1e-6 || at >= end - 1e-6 || (typeof n[3].amp === "number" && Math.abs(n[3].amp) < 1e-4)) continue;
        const k = Math.floor(at / L + 1e-6), m = pitchOf(n, pitches.get(n[1] + "|" + n[2]));
        rounds[k].push([q(at - k * L), lengthOf(piece, n), `${n[1]},${isFinite(m) ? m.toFixed(1) : ""}${n[6] ? "," + JSON.stringify(n[6].w) : ""}`]);
    }
    return rounds.every((round, k) => {
        const room = end - k * L, said = (list) => list.filter((x) => x[0] < room - 1e-6).map(([at, len, what]) => `${at.toFixed(3)}/${(Math.round(Math.min(len, room - at) * 8) / 8).toFixed(2)}/${what}`).sort().join(" ");
        return said(round) === said(rounds[0]);
    });
}

// Whether a clip's bars do repeat every `loop` bars.
export function repeats(piece, notes, clip, loop, pitches) {
    if (loop >= clip.bars) return true;
    if (against(loop)) return goesRound(piece, notes, clip, loop, pitches);
    const keys = barKeys(piece, notes, clip.from + clip.bars, pitches);
    for (let b = Math.ceil(loop); b < clip.bars - 1e-6; b++) {
        const size = Math.min(1, clip.bars - b) * 4;
        if (text(keys[clip.from + b], size) !== text(keys[clip.from + b % loop], size)) return false;
    }
    return true;
}

export function findClips(piece, stem, notes, bars, pitches) {
    const raw = barKeys(piece, notes, bars, pitches), n = raw.length;
    const sizes = raw.map((_, i) => Math.min(1, bars - i) * 4), keys = raw.map((k) => text(k));
    // Each clip costs 1 and each bar of its loop a quarter, so repeats are free and a fill is a clip of its own.
    const best = [0, ...Array(n).fill(Infinity)], back = Array(n + 1).fill(null);
    for (let i = 0; i < n; i++) {
        if (!keys[i] && best[i] < best[i + 1]) { best[i + 1] = best[i]; back[i + 1] = [i, 0]; }
        const place = i === 0 ? 0 : i % 4 === 0 ? 0.05 : 0.15;
        for (let p = 1, filled = 0; p <= Math.min(MAXLOOP, n - i); p++) {
            if (keys[i + p - 1]) filled++;
            if (!filled) continue;
            const odd = [1, 2, 4, 8, 16].includes(p) ? 0 : [3, 6, 12].includes(p) ? 0.3 : 0.6;
            const size = p > 4 ? p / 4 : filled / 4 + (p - filled) * 0.05;
            for (let j = i; j < n; j++) {
                if (j >= i + p) {
                    const want = i + (j - i) % p;
                    if (sizes[j] === 4 ? keys[j] !== keys[want] : text(raw[j], sizes[j]) !== text(raw[want], sizes[j])) break;
                }
                const m = j - i + 1;
                if (m < p) continue;
                const cost = best[i] + 1 + size + odd + place + (m % p ? 0.2 : 0);
                if (cost < best[j + 1] - 1e-9) { best[j + 1] = cost; back[j + 1] = [i, p]; }
            }
        }
    }
    const found = [];
    for (let j = n; j > 0; j = back[j][0]) if (back[j][1]) found.unshift([back[j][0], j, back[j][1]]);
    const out = [];
    let at = 0;
    const gap = (to) => { if (to > at) out.push({stem, from: at, bars: Math.min(to, bars) - at, loop: Math.min(to, bars) - at, empty: true}); };
    for (const [i, j, p] of found) {
        gap(i);
        const long = Math.min(j, bars) - i, starts = notes.filter((x) => q(x[0]) >= i * 4 && q(x[0]) < j * 4);
        // A drone struck once is a repeat of one bar only on paper: show the whole of it.
        const held = starts.every((x) => q(x[0]) < (i + p) * 4 && lengthOf(piece, x) >= p * 4);
        out.push({stem, from: i, bars: long, loop: held ? long : Math.min(p, long), empty: false});
        at = j;
    }
    gap(n);
    return out;
}

// The clips of a section where some were made by hand: those as they were made, and between them what is found.
function withMade(piece, stem, notes, bars, pitches, made) {
    const out = [];
    let at = 0;
    const between = (to) => {
        if (to - at < 1e-6) return;
        const own = notes.filter((n) => q(n[0]) < to * 4).map((n) => [n[0] - at * 4, ...n.slice(1)]);
        out.push(...findClips(piece, stem, own, to - at, pitches).map((c) => ({...c, from: c.from + at})));
    };
    for (const m of made) {
        const from = Math.max(at, m.from), long = Math.min(m.from + m.bars, bars) - from;
        if (long < 1e-6) continue;
        between(from);
        const c = {stem, from, bars: long, loop: long, empty: false, made: true};
        const inside = notes.filter((n) => q(n[0]) >= from * 4 && q(n[0]) < (from + long) * 4);
        c.blank = !inside.length;
        // One that goes round against the bar was made so, and is kept so while it does.
        if (m.loop < long && against(m.loop) && repeats(piece, notes, c, m.loop, pitches)) c.loop = m.loop;
        // The shortest pattern it repeats, but not a held note struck once.
        for (let p = 1; p <= Math.min(MAXLOOP, long / 2) && c.loop === long && !c.blank; p++) {
            if (inside.some((n) => q(n[0]) >= (from + p) * 4) && repeats(piece, notes, c, p, pitches)) c.loop = p;
        }
        if (c.loop === long && m.loop < long && repeats(piece, notes, c, m.loop, pitches)) c.loop = m.loop;
        out.push(c);
        at = from + long;
    }
    between(bars);
    return out;
}

// Where an edge dragged to `bar` puts a clip, as [from, to], all in bars of the song: whole repeats of its pattern only,
// and never less than one, but that its end may also stop where a section does (`ends`), the last repeat cut short.
// One that goes round against the bar starts and ends on any bar.
export function repeatedTo(clip, side, bar, ends) {
    const L = clip.loop, end = clip.from + clip.bars, near = (list) => list.reduce((a, b) => Math.abs(b - bar) < Math.abs(a - bar) - 1e-6 ? b : a);
    if (against(L) && L < clip.bars - 1e-6) {
        const least = Math.ceil(L - 1e-6), at = [side === "end" ? end : clip.from];
        if (side === "end") for (let x = clip.from + least; x < Math.max(...ends) + 1e-6; x++) at.push(x);
        else { for (let x = clip.from - 1; x > -1e-6; x--) at.push(x); for (let x = clip.from + 1; x + least < end + 1e-6; x++) at.push(x); }
        return side === "end" ? [clip.from, near(at)] : [near(at), end];
    }
    if (side === "end") {
        const at = [end];
        for (let x = clip.from + L; x < Math.max(...ends) + 1e-6; x += L) at.push(x);
        return [clip.from, near([...at, ...ends.filter((x) => x > end)])];
    }
    const at = [clip.from];
    for (let x = clip.from - L; x > -1e-6; x -= L) at.push(x);
    for (let x = clip.from + L; x + L < end + 1e-6; x += L) at.push(x);
    return [near(at), end];
}

// A section's "clips" with bars `a` to `b` of one instrument cleared: one that reaches past them keeps the rest of itself.
function cleared(made, stem, a, b) {
    return made.flatMap((m) => {
        const end = m.from + m.bars;
        if (m.stem !== stem || end <= a + 1e-6 || m.from >= b - 1e-6) return [m];
        return [...(m.from < a - 1e-6 ? [{...m, bars: a - m.from}] : []), ...(end > b + 1e-6 ? [{...m, from: b, bars: end - b}] : [])];
    });
}

// A section's "clips" with this one in it as it is, how it repeats too.
export const withClip = (made, {stem, from, bars, loop}) => [...cleared(made || [], stem, from, from + bars), {stem, from, bars, ...(loop < bars - 1e-6 ? {loop} : {})}];

// What is chosen, to be put somewhere else: its clips (an empty stretch chosen is copied too, as silence), each with its
// notes, all counted from the first bar of any of them. {from, bars, parts: [{stem, from, bars, loop, empty, notes}]}
export function copied(notes, clips) {
    const from = Math.min(...clips.map((c) => c.from)), bars = Math.max(...clips.map((c) => c.from + c.bars)) - from;
    return {from, bars, parts: clips.map((c) => ({stem: c.stem, from: c.from - from, bars: c.bars, loop: c.loop, empty: !!c.empty,
        notes: notes.filter((n) => n[2] === c.stem && q(n[0]) >= c.from * 4 - 1e-6 && q(n[0]) < (c.from + c.bars) * 4 - 1e-6)
            .map((n) => { const m = JSON.parse(JSON.stringify(n)); m[0] -= from * 4; return m; })}))};
}

// One of those parts put into a section, in place of what its instrument has there. `start` is where the copy starts and
// `bars` how long the section is, in bars from the section's start; what lies outside the section is left to the next one.
// {notes, clips, wrote, put}: as `resized` gives them, and the clip as it now is, or null if none of it is in here.
export function pasted(notes, made, part, start, bars) {
    const a = Math.max(0, start + part.from), b = Math.min(bars, start + part.from + part.bars), stem = part.stem;
    if (b - a < 1e-6) return {notes, clips: made, wrote: false, put: null};
    const within = (beat) => q(beat) >= a * 4 - 1e-6 && q(beat) < b * 4 - 1e-6, out = notes.filter((n) => n[2] !== stem || !within(n[0]));
    const fresh = part.notes.filter((n) => within(n[0] + start * 4)).map((n) => { const m = JSON.parse(JSON.stringify(n)); m[0] = Math.max(0, n[0] + start * 4); return m; });
    const put = {stem, from: a, bars: b - a, loop: Math.min(part.loop, b - a)}, clips = cleared(made, stem, a, b);
    if (!part.empty) clips.push(put.loop < put.bars - 1e-6 ? {...put} : {stem, from: a, bars: b - a});
    return {notes: [...out, ...fresh].sort((x, y) => x[0] - y[0]), clips, wrote: fresh.length > 0 || out.length < notes.length, put};
}

// A clip repeated more or fewer times, to run from bar `a` to bar `b` of its section: {notes, clips, wrote}, the section's
// notes and "clips" after it, and whether any note changed. The repeats that stay are not touched. New ones (before its
// start too) go over whatever was there. It may be the clip of another section that goes on into this one: `clip` and `source`,
// the notes to repeat, are then still counted from this section's start, and lie before or after it.
export function resized(piece, notes, made, clip, a, b, source = notes) {
    const a0 = clip.from, b0 = clip.from + clip.bars, L = clip.loop, copy = (x) => JSON.parse(JSON.stringify(x));
    const mine = (n) => n[2] === clip.stem, bar = (n) => q(n[0]) / 4, within = (n, x, y) => bar(n) >= x - 1e-6 && bar(n) < y - 1e-6;
    const out = [];
    let wrote = false;
    for (const n of notes) {
        const old = mine(n) && within(n, a0, b0);
        if (!mine(n) || (!old && !within(n, a, b))) { out.push(n); continue; }
        if (!old || !within(n, a, b)) { wrote = true; continue; }
        // A held note is let go at the new end.
        if (b < b0 && typeof n[4] === "number" && n[0] + n[4] > b * 4) { const m = copy(n); m[4] = b * 4 - n[0]; out.push(m); wrote = true; }
        else out.push(n);
    }
    // New repeats take after the nearest whole one, so a part that has faded in goes on as loud as it got.
    const fill = (x, y, one) => {
        if (y - x < 1e-6) return;
        for (const n of source.filter((m) => mine(m) && within(m, one, one + L))) {
            const first = Math.ceil((x - bar(n)) / L - 1e-6);
            for (let k = first; bar(n) + k * L < y - 1e-6; k++) {
                const m = copy(n);
                m[0] = Math.max(0, n[0] + k * L * 4);
                if (typeof m[4] === "number" && m[0] + m[4] > y * 4) m[4] = y * 4 - m[0];
                out.push(m);
                wrote = true;
            }
        }
    };
    fill(Math.max(a, b0), b, a0 + (Math.max(1, Math.floor(clip.bars / L + 1e-6)) - 1) * L);
    fill(a, Math.min(a0, b), a0);
    // Against the bar, the old end cut a repeat short: its notes are as long again as in the first.
    if (against(L) && L < clip.bars - 1e-6) {
        const place = (n) => { const r = bar(n) - a0; return q((r - Math.floor(r / L + 1e-6) * L) * 4); }, first = source.filter((n) => mine(n) && within(n, a0, a0 + L));
        const same = (n, m) => n[1] === m[1] && place(n) === place(m) && ["freq", "hz", "midinote", "note"].every((k) => n[3][k] === m[3][k]);
        out.forEach((n, i) => {
            const of = mine(n) && within(n, a, b) && typeof n[4] === "number" && first.find((m) => same(n, m)), len = of ? Math.min(of[4], b * 4 - n[0]) : 0;
            if (of && Math.abs(len - n[4]) > 1e-6) { out[i] = copy(n); out[i][4] = len; wrote = true; }
        });
    }
    // Without the clip itself, as it was.
    const clips = cleared((made || []).filter((m) => m.stem !== clip.stem || m.from >= b0 - 1e-6 || m.from + m.bars <= a0 + 1e-6), clip.stem, a, b);
    const own = {stem: clip.stem, from: a, bars: b - a};
    if (L < b - a - 1e-6) own.loop = L;
    clips.push(own);
    return {notes: out.sort((x, y) => x[0] - y[0]), clips, wrote};
}

// The same, kept for a section of the base, whose notes never change.
const kept = new WeakMap();
export function clipsOf(piece, entry, stem, notes, bars, pitches) {
    const made = (entry.clips || []).filter((c) => c.stem === stem).sort((a, b) => a.from - b.from);
    if (made.length) return withMade(piece, stem, notes, bars, pitches, made);
    if (entry.notes) return findClips(piece, stem, notes, bars, pitches);
    const from = piece.sections[entry.from];
    if (!kept.has(from)) kept.set(from, new Map());
    const key = [stem, bars, ...piece.sounds.filter((s) => s.stem === stem).map((s) => pitches.get(s.key) || "")].join("|");
    if (!kept.get(from).has(key)) kept.get(from).set(key, findClips(piece, stem, notes, bars, pitches));
    return kept.get(from).get(key);
}
