// lilt.js — the uneven beat of a dance: where notes fall inside each beat, while the beats stay where they are. A section keeps it as
//   "lilt": {"kind": "jig", "amount": 1, "unit": 1, "from": 0, "all": true, "points": [[0.333, 0.385], ...]}
// `points` is all that is played: beats as written and where they are played, straight between two of them (tempo.js moves everything of the
// section by it, before a tempo that moves). The rest is how it was made: the length of the dance's beat in the studio's beats, and where the first one starts.
// Only data in and out, no page.
import {entryInfo, removedOf} from "./track.js";
import {startsOf} from "./pace.js";

// Where notes are written in a beat, and where they are played with all of it. A pipers' tutor says "dotted notes longer than written and the shorter ones
// shorter"; how much, and the jig's, are guesses, not measured from players.
export const LILTS = {
    jig: {least: 3.5, about: "Threes: the first held, the second cut short", at: [[1 / 3, 0.385], [2 / 3, 0.66]]},
    strathspey: {least: 3.2, about: "Pairs: dotted notes longer, snaps snappier", at: [[0.25, 0.19], [0.5, 0.5], [0.75, 0.8]]}
};
const LENGTHS = [2 / 3, 1, 9 / 8, 5 / 4, 4 / 3, 1.5, 2, 8 / 3, 3, 4].map((x) => x / 4); // An eighth's, in beats.
const NEAR = 0.045, near = (a, b, by = NEAR) => Math.abs(a - b) < by;
const placeIn = (t, unit, from) => { const x = (t - from) / unit, n = Math.floor(x + NEAR); return [n, x - n]; }; // Which of the dance's beats, and how far into it.

// The beats this tune could be danced to, best first: [{unit, from, score}]; none where it does not move that way.
export function beatsOf(piece, entry, kind, removed = new Set()) {
    const beats = entryInfo(piece, entry).bars * 4, {tune, rest, keys} = startsOf(piece, entry, removed), out = [];
    if (tune.length < 6 || keys < 4) return out; // (Drums alone are not a tune.)
    const allowed = kind === "jig" ? [0, 1 / 6, 1 / 3, 1 / 2, 2 / 3, 5 / 6] : [0, 0.25, 1 / 3, 0.5, 2 / 3, 0.75];
    for (const e of LENGTHS) {
        const unit = e * (kind === "jig" ? 3 : 2), starts = [];
        for (const t of [0, ...tune.slice(0, 12)]) { const f = ((t % unit) + unit) % unit, x = near(f, unit, 0.03) ? 0 : f; if (!starts.some((y) => near(x, y, 0.03))) starts.push(x); }
        for (const from of starts) {
            const groups = new Map(); let fits = 0;
            for (const t of tune) { const [n, x] = placeIn(t, unit, from), a = allowed.find((y) => near(x, y)); if (a === undefined) continue; fits++; if (!groups.has(n)) groups.set(n, new Set()); groups.get(n).add(a); }
            if (fits < tune.length * 0.85) continue;
            const all = [...groups.values()], share = (f) => all.filter(f).length / all.length, on = share((g) => g.has(0));
            // A jig's beat has a note on its third; a strathspey's is dotted, one way or the other.
            const third = share((g) => g.has(0) && g.has(2 / 3) && !g.has(0.5) || g.has(0) && g.has(0.5) && g.has(2 / 3)), halves = share((g) => g.has(0.5) && !g.has(2 / 3) && !g.has(1 / 3));
            const long = share((g) => g.has(0) && g.has(0.75) && !g.has(0.5)), snap = share((g) => g.has(0) && g.has(0.25) && !g.has(0.5)), shape = kind === "jig" ? third - halves : long + snap;
            if (on < 0.7 || shape < 0.3) continue;
            // What the drums and the low notes do, the longer notes, and starting where the section does, tell one place from another.
            const under = rest.length ? rest.filter((t) => near(placeIn(t, unit, from)[1], 0)).length / rest.length : 0;
            let held = 0, n = 0; tune.forEach((t, i) => { const [, x] = placeIn(t, unit, from); if (near(x, 0) && i + 1 < tune.length) { held += Math.min(1, (tune[i + 1] - t) / unit); n++; } });
            out.push({unit: +unit.toFixed(4), from: +from.toFixed(4), score: on + shape + under + (n ? held / n : 0) + (near(from, 0, 0.03) ? 0.25 : 0) + fits / tune.length});
        }
    }
    return out.filter((x) => x.score >= LILTS[kind].least).sort((a, b) => b.score - a.score);
}

// Takes a lilt off, or puts one on the sections of `list` that move that way: how many it was put on. `how`: {kind, amount, beat: {unit, from} or null for the one found, all}.
export function setLilt(piece, studio, list, how) {
    let done = 0;
    for (const e of list) {
        delete e.lilt;
        const kind = LILTS[how.kind]; if (!kind) continue;
        const beat = how.beat || beatsOf(piece, e, how.kind, removedOf(studio))[0]; if (!beat) continue;
        const beats = entryInfo(piece, e).bars * 4, {tune} = startsOf(piece, e, removedOf(studio)), points = [], {unit, from} = beat, inside = new Map();
        for (const t of tune) { const [n, x] = placeIn(t, unit, from); if (!inside.has(n)) inside.set(n, []); inside.get(n).push(x); }
        for (let n = from > 1e-6 ? -1 : 0; from + n * unit < beats - 1e-6; n++) {
            const at = from + n * unit, xs = inside.get(n) || [], has = (x) => xs.some((y) => near(x, y));
            // In a strathspey a run of even notes stays even, and so do threes.
            const moved = kind.at.filter(([x]) => how.kind === "jig" || (!has(1 / 3) && !has(2 / 3) && (x === 0.5 || !has(0.5))));
            for (const [x, to] of [[0, 0], ...moved, [1, 1]]) {
                const w = at + x * unit, p = at + (x + (to - x) * (how.amount ?? 1)) * unit;
                if (w > 1e-6 && w < beats - 1e-6 && p > 1e-6 && p < beats - 1e-6 && !(points.length && w - points[points.length - 1][0] < 1e-6)) points.push([+w.toFixed(4), +p.toFixed(4)]);
            }
        }
        e.lilt = {kind: how.kind, amount: how.amount ?? 1, unit, from, ...(how.beat ? {set: true} : {}), all: !!how.all, points}; done++;
    }
    return done;
}
