// pace.js — a beat that moves as players' does, by a preset for the kind of music. It only writes ordinary tempo curves (tempo.js), so what it
// makes is seen, redrawn and undone like any other. Only data in and out, no page.
// A section paced from the page keeps how, beside its curve: "pace": {"preset": "lament", "amount": 1, "phrase": 0, "stop": true, "seed": 3, "all": true, "made": 12345}
// (`phrase` 0: found in the notes; `made`: a figure for the curve as it was written, by which one redrawn since is known).
import {entryInfo, readNotes, removedOf, pitchControl} from "./track.js";
import {TEMPO} from "./tempo.js";

// Every figure is a part of the tempo (0.1 is 10%). push: how much faster the middle of a phrase goes. ease: how much slower it sets off. depth: how much
// slower it is by the end of a full phrase (a lesser one takes its weight's part of that). final: the same at the very end. drift: the usual size of the
// slow wander, each bar going on from the last. gain: how much faster the end is than the start. Guesses, not measured from players.
export const PRESETS = {
    strict: {about: "The beat as it is written, like a machine", push: 0, ease: 0, depth: 0, final: 0, drift: 0, gain: 0},
    march: {about: "A pipe band: feet have to keep to it", push: 0.003, ease: 0, depth: 0.006, final: 0.03, drift: 0.002, gain: 0},
    waulking: {about: "Work songs: held by the thump, and speeding up", push: 0.005, ease: 0, depth: 0.008, final: 0.02, drift: 0.006, gain: 0.05},
    dance: {about: "Reels and jigs: steady, and gaining a little", push: 0.005, ease: 0, depth: 0.01, final: 0.05, drift: 0.004, gain: 0.02},
    band: {about: "People playing together with no click", push: 0.01, ease: 0.005, depth: 0.02, final: 0.08, drift: 0.006, gain: 0.01},
    song: {about: "A singer who breathes, and others who follow", push: 0.02, ease: 0.02, depth: 0.06, final: 0.15, drift: 0.008, gain: 0},
    air: {about: "A slow air, or a harp or fiddle alone", push: 0.03, ease: 0.03, depth: 0.09, final: 0.2, drift: 0.01, gain: 0},
    lament: {about: "The freest, lingering on held notes", push: 0.04, ease: 0.04, depth: 0.13, final: 0.25, drift: 0.012, gain: 0}
};
export const STEP = 0.5; // A point every half beat.
const FIGURES = ["push", "ease", "depth", "final", "drift", "gain"], clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

// The same numbers for the same seed, everywhere.
function dice(seed) {
    let a = seed >>> 0;
    const next = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    return {between: (lo, hi) => lo + (hi - lo) * next(), bell: (size) => size * Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next())};
}
function through(points, t) {
    if (t <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i++) { const [a, u] = points[i - 1], [b, v] = points[i]; if (t < b) return u + (v - u) * (1 - Math.cos(Math.PI * clamp((t - a) / (b - a), 0, 1))) / 2; }
    return points[points.length - 1][1];
}

// How fast it goes at every half beat, 1 being the track's tempo. A phrase is [its length in beats, the beat its last long note starts on, how much of an
// ending it is from 0 to 1]: the slowing leads into that note, and the beat is picked up at the next phrase. With `stop` the last slows by `final`. The
// average stays the track's own tempo, but for a last phrase that stops.
export function curve(kind, phrases, {amount = 1, seed = 1, stop = true} = {}) {
    const k = Object.fromEntries(FIGURES.map((x) => [x, (kind[x] || 0) * amount])), beats = phrases.reduce((a, p) => a + p[0], 0), last = stop ? beats - phrases[phrases.length - 1][0] : beats;
    const d = dice(seed), line = [[0, 1 - k.ease]]; let at = 0;
    phrases.forEach(([length, land, weight], i) => {
        const end = i === phrases.length - 1, own = d.between(0.8, 1.2), low = 1 - (end && stop ? k.final : k.depth * weight * own), lead = Math.min(2, land * 0.6); // (No two endings alike.)
        if (i) line.push([at + Math.min(1, land * 0.3), 1 - k.ease * 0.5]);
        line.push([at + Math.max(land - lead, land * 0.35), 1 + k.push * d.between(0.8, 1.2)], [at + land, 1 - (1 - low) * 0.75], [at + length - (end ? 0 : 0.25), low]);
        at += length;
    });
    // The wander: a value for each bar, most of it the last one's, and always drawn back to nothing.
    const wander = []; let x = 0;
    for (let b = 0; b <= beats / 4 + 1; b++) { wander.push([b * 4, clamp(x, -2 * k.drift, 2 * k.drift)]); x = 0.75 * x + d.bell(k.drift * Math.sqrt(1 - 0.75 ** 2)); }
    const n = Math.round(beats / STEP), out = Array.from({length: n + 1}, (_, i) => through(line, i * STEP) * (1 + through(wander, i * STEP)) * (1 + k.gain * (i * STEP / beats - 0.5)));
    const body = out.slice(1).map((v, i) => i * STEP < last ? 2 / (out[i] + v) : null).filter((v) => v !== null), mean = body.length ? body.reduce((a, b) => a + b, 0) / body.length : 1;
    return out.map((v) => v * mean);
}

// Every note with a pitch, in order: [{at, to, p, k}], k its sound and channel; and the starts of the rest.
function pitchedIn(piece, entry, removed) {
    const beats = entryInfo(piece, entry).bars * 4, all = readNotes(piece, entry).filter((n) => !removed.has(n[2]) && n[0] < beats && n[3]), by = new Map(), pitched = [], other = [];
    for (const n of all) { const k = `${n[1]}|${n[2]}`; if (!by.has(k)) by.set(k, []); by.get(k).push(n); }
    for (const [k, notes] of by) {
        const c = pitchControl(piece, k.split("|")[0], notes); if (!c) { other.push(...notes.map((n) => n[0])); continue; }
        const pitch = (n) => { const x = Array.isArray(n[3][c]) ? n[3][c][0] : n[3][c]; return c === "midinote" || c === "note" ? x : 69 + 12 * Math.log2(x / 440); };
        for (const n of notes) { const p = pitch(n); if (Number.isFinite(p)) pitched.push({at: n[0], to: n[0] + (typeof n[4] === "number" ? n[4] : 0.25), p, k}); }
    }
    return {beats, pitched: pitched.sort((a, b) => a.at - b.at || b.p - a.p), other};
}
const under = (n, pitched) => pitched.some((m) => m.k !== n.k && m.p > n.p + 0.5 && m.at <= n.at + 0.06 && m.to > n.at + 0.1);
// The tune's starts to the last short note, for a lilt (lilt.js), and those of everything under it. Gracenotes count as the start of the note they lead into.
export function startsOf(piece, entry, removed = new Set()) {
    const {pitched, other} = pitchedIn(piece, entry, removed), tune = [], rest = [...other], keys = new Set(), quick = 0.085 / piece.beat; let until = -1; // (where a run of gracenotes ends)
    for (const n of pitched) {
        if (under(n, pitched)) { rest.push(n.at); continue; }
        const last = tune[tune.length - 1]; keys.add(Math.round(n.p));
        if (last === undefined || (n.at - last > 0.05 && n.at > until + 0.03)) tune.push(n.at);
        if (n.to - n.at < quick) until = Math.max(until, n.to);
    }
    return {tune, rest, keys: keys.size};
}

// Where the tune's notes start: at each moment the highest sound that has notes, whichever channel it is on, without gracenotes.
function tuneOf(piece, entry, removed) {
    const {pitched} = pitchedIn(piece, entry, removed), out = [];
    for (const n of pitched) { if (under(n, pitched)) continue; if (!out.length || n.at - out[out.length - 1] > 0.17) out.push(n.at); }
    return out;
}

// A section's phrases, of `length` beats or, with 0, of the length at which the tune most often comes to rest just before a new start: {length, found, phrases}.
// `found` is false where the notes did not tell, and it is 8.
export function phrasesOf(piece, entry, length = 0, removed = new Set()) {
    const beats = entryInfo(piece, entry).bars * 4, at = tuneOf(piece, entry, removed), gaps = at.map((t, i) => (at[i + 1] ?? beats) - t), usual = [...gaps].sort((a, b) => a - b)[gaps.length >> 1] || 1;
    let found = false;
    if (!length) {
        const rest = (P) => {
            let sum = 0, n = 0;
            for (let t = P; t <= beats + 1e-6; t += P, n++) {
                const next = t > beats - 0.01 ? at.length : at.findIndex((x) => x > t - 0.3 && x < t + 0.3); // (A word starts before its beat; a song may be written a sixteenth late.)
                if (next > 0) sum += Math.min(gaps[next - 1] / usual, 6);
            }
            return n ? sum / n : 0;
        };
        const sizes = [6, 8, 12, 16].filter((P) => P <= beats && Math.abs(beats / P - Math.round(beats / P)) < 1e-6), scores = sizes.map(rest), best = Math.max(0, ...scores), mean = at.length ? beats / at.length / usual : 1;
        const i = scores.findIndex((s) => s >= best * 0.6);
        found = at.length >= 6 && best > mean * 1.4 && best > 1.5 && i >= 0;
        length = found ? sizes[i] : 8;
    }
    const phrases = [], ends = [];
    for (let t = 0, i = 0; t < beats - 1e-6; t += length, i++) {
        const size = Math.min(length, beats - t); let land = size * 0.75, held = 0;
        at.forEach((x, j) => { const y = x - t, g = Math.min(gaps[j], size - y); if (y >= size * 0.4 && y <= size - 0.4 && g >= held - 0.05) { held = g; land = y; } });
        phrases.push([size, clamp(Math.round(land * 8) / 8, size * 0.25, size - 0.25), i % 2 ? 1 : 0.5]); ends.push(held);
    }
    // The longer the rest, the more of an ending.
    const most = Math.max(...ends); if (most > usual * 1.4) phrases.forEach((p, i) => { p[2] = +clamp(ends[i] / most, 0.35, 1).toFixed(2); });
    return {length, found, phrases};
}

// The same for some of the song's sections: one that does not tell takes the length of the nearest that does, where that goes into it.
export function phrasesOfAll(piece, list, length = 0, removed = new Set()) {
    const each = list.map((e) => phrasesOf(piece, e, length, removed));
    if (length) return each;
    return each.map((x, i) => {
        if (x.found) return x;
        const beats = entryInfo(piece, list[i]).bars * 4, near = each.map((y, j) => [Math.abs(i - j), y]).filter(([, y]) => y.found && beats % y.length === 0).sort((a, b) => a[0] - b[0])[0];
        return near ? {...phrasesOf(piece, list[i], near[1].length, removed), found: true} : x;
    });
}

const figure = (points) => { let h = 7; for (const c of JSON.stringify(points)) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0; return h; };
const curveIn = (entry) => ((entry || {}).auto || {})[TEMPO];
export const paceOf = (entry) => entry && entry.pace && (curveIn(entry) || []).length ? entry.pace : null;
// Whether its tempo curve was drawn, or redrawn, by hand.
export const byHand = (entry) => !!(curveIn(entry) || []).length && !(entry.pace && entry.pace.made === figure(curveIn(entry)));

export function takeOff(entry) { if (entry.auto) { delete entry.auto[TEMPO]; if (!Object.keys(entry.auto).length) delete entry.auto; } delete entry.pace; }
// Paces some of the song's sections (`list`, in order) as one piece. `how`: {preset, amount, phrase, stop, seed, all}.
export function setPace(piece, studio, list, how) {
    for (const e of list) takeOff(e);
    const kind = PRESETS[how.preset]; if (!kind || !list.length || FIGURES.every((x) => !kind[x])) return;
    const each = phrasesOfAll(piece, list, how.phrase || 0, removedOf(studio)).map((x) => x.phrases), v = curve(kind, each.flat(), how); let at = 0;
    list.forEach((e, i) => {
        const n = Math.round(each[i].reduce((a, p) => a + p[0], 0) / STEP), points = Array.from({length: n + 1}, (_, j) => [j * STEP, +(v[at + j] * piece.bpm).toFixed(2)]); at += n;
        e.auto = {...(e.auto || {}), [TEMPO]: points}; e.pace = {...how, made: figure(points)};
    });
}
