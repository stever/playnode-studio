// locks.js — locks on steps that have no note, and slides between locks
//. Any sound may have them. A section may hold
//   "empty": [[beat, synth, stem, {"lock": {"frq1": 30}, "cond": ..., "micro": ..., "lockSlide": 1}, null, null]]
// written as its notes are, and a note may have the value `lockSlide` beside its `lock`. Both kinds are steps:
//   - a step's locks hold from it to the channel's next step, whatever is sounding, and then the sound's own values are back
//   - a step with `lockSlide` goes from its values to the next step's, and is there as that one falls (the last goes to the first)
// Conditions, loops, micro timing and swing move the steps as they do notes. It is played as curves of the dials concerned, stepped every 1/32
// beat, so a dial that is in one of these moves for every note that sounds; one locked on notes alone stays each note's own (trigs.js), but where it
// has a curve too the lock comes first.
// Only data in and out, no page.
import {autoValue, entryInfo} from "./track.js";
import {trigged} from "./trigs.js";
import {timed} from "./timing.js";
const grid = (t) => Math.floor(t * 32 + 1e-6) / 32, JUST = 1e-4;

export function lockCurves(piece, studio, entry, auto, removed = new Set()) {
    const notes = entry.notes, extra = entry.empty || [], curves = auto || {};
    if (!notes || (!extra.length && !notes.some((n) => n[3] && (n[3].lockSlide || (n[3].lock && Object.keys(n[3].lock).some((c) => (curves[`${n[1]}.${c}`] || []).length)))))) return auto;
    const end = entryInfo(piece, entry).bars * 4, out = {...curves}, controls = studio.controls || {};
    const all = timed(piece, trigged([...notes, ...extra.map((n) => [n[0], n[1], n[2], {...n[3], empty: 1}, n[4], n[5]])].filter((n) => n[0] < end && !removed.has(n[2])), entry, studio.dice, end), studio.timing, end);
    for (const def of new Set(all.filter((n) => n[3] && (n[3].empty || n[3].lock || n[3].lockSlide)).map((n) => n[1]))) {
        const steps = [];
        for (const n of all.filter((x) => x[1] === def).sort((a, b) => a[0] - b[0])) {
            let s = steps[steps.length - 1];
            if (!s || n[0] - s.at > JUST) { s = {at: n[0], lock: {}}; steps.push(s); }
            Object.assign(s.lock, (n[3] || {}).lock); if ((n[3] || {}).lockSlide) s.slide = true; if ((n[3] || {}).empty) s.empty = true;
        }
        const moved = new Set();
        steps.forEach((s, i) => {
            if (s.empty || s.slide) for (const c of Object.keys(s.lock)) moved.add(c);
            if (s.slide) for (const c of Object.keys(steps[(i + 1) % steps.length].lock)) moved.add(c);
            for (const c of Object.keys(s.lock)) if ((curves[`${def}.${c}`] || []).length) moved.add(c);
        });
        for (const c of moved) {
            const key = `${def}.${c}`, curve = (curves[key] || []).length ? curves[key] : null, own = (controls[def] || {})[c] ?? (piece.defaults[def] || {})[c], points = [];
            if (typeof own !== "number") continue;
            const base = (t) => curve ? autoValue(curve, t) : own;
            const rest = (a, b) => { points.push([a, base(a)]); if (curve) for (const p of [...curve].sort((x, y) => x[0] - y[0])) if (p[0] > a && p[0] < b - JUST) points.push([p[0], p[1]]); points.push([b - JUST, base(b - JUST)]); };
            if (grid(steps[0].at) > 0) rest(0, grid(steps[0].at));
            steps.forEach((s, i) => {
                const next = steps[(i + 1) % steps.length], a = grid(s.at), b = i + 1 < steps.length ? grid(next.at) : end, v = s.lock[c], w = next.lock[c];
                if (b <= a) return;
                if (s.slide && (v !== undefined || w !== undefined)) points.push([a, v ?? base(a)], [b - JUST, w ?? base(grid(next.at))]);
                else if (v !== undefined) points.push([a, v], [b - JUST, v]);
                else rest(a, b);
            });
            out[key] = points;
        }
    }
    return out;
}
