// tempo.js — a section whose tempo moves: the curve "tempo.bpm" among its "auto", in beats a minute. Without one it plays at
// the track's own. Everything of a section is worked out at the track's tempo first and then stretched, so that its own
// patterns move too: the curve is read every 1/32 beat, and each of those steps lasts as long as its tempo says.
// A section with a lilt (lilt.js) has its notes moved by that first, inside its beats, and is then stretched.
// Only data in and out, no page.
import {autoValue, entryInfo, AUTO_STEP} from "./track.js";
export const TEMPO = "tempo.bpm", SLOWEST = 20, FASTEST = 400;

// {out(sec), back(sec), at(sec)}: seconds from a section's start at the track's tempo to seconds as played, the other way, and
// how many times longer things last there. Null where the tempo does not move.
export function warpOf(piece, entry) {
    const tempo = tempoOf(piece, entry), lilt = liltOf(piece, entry);
    if (!lilt || !tempo) return lilt || tempo;
    return {out: (t) => tempo.out(lilt.out(t)), back: (s) => lilt.back(tempo.back(s)), at: (t) => lilt.at(t) * tempo.at(lilt.out(t))};
}
function liltOf(piece, entry) {
    const points = ((entry || {}).lilt || {}).points;
    if (!points || !points.length) return null;
    const end = entryInfo(piece, entry).bars * 4, b = piece.beat, list = [[0, 0], ...points.filter((p) => p[0] > 0 && p[0] < end && p[1] < end), [end, end]].map(([x, y]) => [x * b, y * b]);
    const go = (t, i, o) => {
        if (t < 0 || t >= end * b) return t;
        let lo = 0, hi = list.length - 2;
        while (lo < hi) { const m = (lo + hi + 1) >> 1; if (list[m][i] <= t) lo = m; else hi = m - 1; }
        const p = list[lo], q = list[lo + 1]; return p[o] + (t - p[i]) * (q[o] - p[o]) / Math.max(1e-9, q[i] - p[i]);
    };
    return {out: (t) => go(t, 0, 1), back: (s) => go(s, 1, 0), at: (t) => (go(t + 1e-4, 0, 1) - go(t, 0, 1)) / 1e-4};
}
function tempoOf(piece, entry) {
    const points = ((entry || {}).auto || {})[TEMPO];
    if (!points || !points.length) return null;
    const step = AUTO_STEP * piece.beat, n = Math.round(entryInfo(piece, entry).bars * 4 / AUTO_STEP), sums = [0], long = [];
    for (let i = 0; i < n; i++) { long.push(60 / Math.max(SLOWEST, Math.min(FASTEST, autoValue(points, i * AUTO_STEP))) * AUTO_STEP); sums.push(sums[i] + long[i]); }
    // Before its start it goes on as it begins (a count-in), and after its end at the track's own tempo.
    const place = (t) => Math.max(0, Math.min(n - 1, Math.floor(t / step + 1e-9)));
    return {
        out: (t) => { if (t >= n * step) return sums[n] + t - n * step; const i = place(t); return sums[i] + (t / step - i) * long[i]; },
        back: (s) => {
            if (s >= sums[n]) return n * step + s - sums[n];
            let a = 0, b = n - 1;
            while (a < b) { const m = (a + b + 1) >> 1; if (sums[m] <= s) a = m; else b = m - 1; }
            return (a + (s - sums[a]) / long[a]) * step;
        },
        at: (t) => t >= n * step ? 1 : long[place(t)] / step,
    };
}
// How long a section lasts, or its first `beats`.
export function secondsOf(piece, entry, beats = entryInfo(piece, entry).bars * 4) { const w = warpOf(piece, entry); return w ? w.out(beats * piece.beat) : beats * piece.beat; }
// Values in seconds that a voice is told of its own notes and words (words.js) follow it: how long from here, or how long since. `t` is where they are, at the track's tempo.
const LENGTHS = ["noteLen", "wordAt", "noteAt"];
export function stretched(msgs, warp, t) {
    const as = (x, v) => x === "noteLen" ? warp.out(t + v) - warp.out(t) : v <= t ? warp.out(t) - warp.out(t - v) : v * warp.at(t);
    return msgs.map((m) => m.type !== "new" || !LENGTHS.some((x) => typeof m.args[x] === "number") ? m
        : {...m, args: Object.fromEntries(Object.entries(m.args).map(([x, v]) => [x, LENGTHS.includes(x) && typeof v === "number" ? as(x, v) : v]))});
}
