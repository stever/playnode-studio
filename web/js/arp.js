// arp.js — the arpeggio of an instrument that has one: a sound whose synth has a control `arp`; and the step sequencer (below). The
// notes written stay as they are; what is played is the notes held together, one after another, by the instrument's dials
// (arpMode, arpRange, arpRate, arpSync), which a note does not carry and a curve does not move.
// Only data in and out, no page.
export const SYNCED = [1, 3 / 4, 1 / 2, 3 / 8, 1 / 3, 1 / 4, 1 / 6, 1 / 8, 1 / 12]; // in beats, along the RATE slider
export const SYNCED_NAMES = ["1/4", "1/8.", "1/8", "1/16.", "1/8T", "1/16", "1/16T", "1/32", "1/32T"];
export const syncedAt = (rate) => Math.min(SYNCED.length - 1, Math.max(0, Math.floor(rate / 10 * (SYNCED.length - 1) + 0.5)));
export const hzAt = (rate) => 1.5 * (50 / 1.5) ** (rate / 10);
// One without a rate of its own steps each time its LFO comes round, at that dial's Hz.
export const clockAt = (rate) => 30 * ((Math.exp(0.347 * rate) - 1) / 31.1 + 0.0033);
const EPS = 1e-4;
// `controls` and `riffs` are studio.json's, `end` the section's length in beats.
export function arpeggiated(piece, notes, controls, end, riffs) { return stepped(piece, notes, controls, end, riffs); }

// THE SEQUENCER. studio.json's "riffs" holds one for a sound, by its name; while it is on it plays in the arpeggio's place:
//   {"on": true, "rate": "1/16", "gate": 0.5, "accent": 0.5, "steps": [{"pitch": 0, "at": "play", "accent": true, "slide": true}, ...]}
// - A held key plays the steps from the first, moved to that key (`pitch` is semitones from it). Of several keys the newest counts, from
//   the next step on, and the place in the pattern is kept until all are up.
// - A step plays (as it does with no `at`), holds ("hold": the note before it goes on through it) or rests ("rest").
// - `gate` is how much of its last step a note sounds for, the same for them all.
// - `accent`: the steps without one are quieter, by the pattern's `accent`: at 1, half as loud.
// - `slide`: the note before runs into this one, which glides from its pitch without starting the envelope again. The sound's own glide
//   time is how fast. The first step after a key goes down has nothing to slide from.
// It has no swing of its own: the channel's (timing.js) is laid over what it plays, as over written notes.
export const RIFF_RATES = {"1/4": 1, "1/8": 1 / 2, "1/8T": 1 / 3, "1/16": 1 / 4, "1/16T": 1 / 6, "1/32": 1 / 8};
export const MOST_STEPS = 32, MOST_PITCH = 24;
const JOIN = 0.1; // how far a note runs into one that slides from it, in steps

function riffSteps(riff) {
    const all = riff.steps, n = all.length, step = RIFF_RATES[riff.rate] || 1 / 4, gate = riff.gate ?? 0.5, soft = 1 - (riff.accent ?? 0.5) / 2;
    const plays = (s) => !s.at || s.at === "play", hz = (key, s) => key[3].freq * 2 ** ((s.pitch || 0) / 12);
    return {step, whole: true, at: (held, k) => {
        const i = k % n, s = all[i];
        if (!plays(s)) return null;
        const note = held.reduce((a, b) => b[0] > a[0] + EPS || (Math.abs(b[0] - a[0]) <= EPS && b[3].freq > a[3].freq) ? b : a);
        let long = 1, back = 1;
        while (long < n && all[(i + long) % n].at === "hold") long++;
        while (back < n && all[(i - back + n) % n].at === "hold") back++;
        const next = all[(i + long) % n], before = all[(i - back + n) % n], joined = plays(next) && next.slide;
        return {note, freq: hz(note, s), length: (joined ? long + JOIN : long - 1 + gate) * step,
            args: {amp: (note[3].amp ?? 1) * (s.accent ? 1 : soft), ...(s.slide && k >= back && plays(before) ? {slideFrom: -hz(note, before)} : {})}};
    }};
}

// How a sound's held keys are played a step at a time, or null where its arpeggio is off: {step, in beats; at(keys, k)}. `at` gives step
// k of the keys held (notes): {note, freq, length, args}, or null for a step that starts nothing. `whole`: a note ends with the keys.
export function stepsOf(piece, def, controls, riffs) {
    const riff = (riffs || {})[def];
    if (riff && riff.on && riff.steps && riff.steps.length) return riffSteps(riff);
    const d = piece.defaults[def] || {}, v = {...d, ...((controls || {})[def] || {})};
    if (typeof d.arp !== "number" || !(v.arp > 0.5)) return null;
    const mode = Math.round(v.arpMode), range = Math.min(4, Math.max(1, Math.round(v.arpRange ?? 1))), rate = v.arpRate ?? v.rate;
    const step = Math.max(0.02, v.arpSync > 0.5 ? SYNCED[syncedAt(rate)] : 1 / (v.arpRate === undefined ? clockAt : hzAt)(rate) / piece.beat);
    return {step, at: (held, k) => {
        const keys = [...held].sort((a, b) => a[3].freq - b[3].freq).filter((n, j, a) => !j || n[3].freq !== a[j - 1][3].freq);
        const all = keys.length * range, turn = Math.max(1, 2 * all - 2), at = mode === 1 ? (k % turn < all ? k % turn : turn - k % turn) : mode === 2 ? all - 1 - k % all : mode === 3 ? (k * k * 31 + k * 17 + 5) % 1009 % all : k % all;
        const note = keys[at % keys.length];
        return {note, freq: note[3].freq * 2 ** Math.floor(at / keys.length), length: step / 2};
    }};
}
// One of those as a note, `t` beats from the start.
export function stepNote({note: n, freq, length, args}, t) { return [t, n[1], n[2], {...n[3], ...args, freq}, length, n[5] ?? null]; }

const until = (n) => n[0] + (n[4] ?? 0.25);
// The keys of one sound by the stretches in which any is down: it starts afresh whenever every key has been let go.
function stretches(list, end) {
    const out = [];
    list = [...list].sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < list.length;) {
        const start = list[i][0], held = [];
        let stop = start;
        do { held.push(list[i]); stop = Math.max(stop, until(list[i])); i++; } while (i < list.length && list[i][0] < stop - EPS);
        out.push({start, stop: Math.min(stop, end), held});
    }
    return out;
}
// Which step is heard at a beat of the section, from the keys written there, or -1.
export function stepAt(notes, end, step, beat) {
    const s = stretches(notes, end).find((x) => beat >= x.start && beat < x.stop);
    return s ? Math.floor((beat - s.start) / step + 1e-6) : -1;
}

function stepped(piece, notes, controls, end, riffs) {
    const own = new Map(), dials = (def) => { if (!own.has(def)) own.set(def, stepsOf(piece, def, controls, riffs)); return own.get(def); };
    const mine = (n) => n[3] && n[3].freq !== undefined && !!dials(n[1]);
    if (!notes.some(mine)) return notes;
    const out = notes.filter((n) => !mine(n)), parts = new Map();
    for (const n of notes) if (mine(n)) { const k = `${n[1]}|${n[2]}`; if (!parts.has(k)) parts.set(k, []); parts.get(k).push(n); }
    for (const list of parts.values()) {
        const {step, at, whole} = dials(list[0][1]);
        for (const {start, stop, held} of stretches(list, end)) {
            for (let k = 0; start + k * step < stop - EPS; k++) {
                const t = start + k * step, keys = held.filter((n) => n[0] <= t + EPS && until(n) > t + EPS);
                const one = keys.length ? at(keys, k) : null;
                if (one) out.push(stepNote(whole ? {...one, length: Math.min(one.length, stop - t)} : one, t));
            }
        }
    }
    return out.sort((a, b) => a[0] - b[0]);
}
