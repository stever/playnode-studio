// timing.js — when the notes are played beside where they are written: studio.json's "timing",
//   "timing": {"swing": 0.16, "channels": {"hats": {"swing": 0.3, "late": 8}, "clap": {"late": -5}}}
// `swing` is how late every second sixteenth is, as a part of a sixteenth (0 straight, 1/3 a triplet's)
// ~swing is; a channel's own stands in place of the track's. `late` is a channel's shift in milliseconds, less than 0 for early.
// The notes stay on the grid as written, and what falls between two sixteenths moves with them. Curves are not moved.
// Only data in and out, no page.
import {speaks} from "./words.js";
export const MOST_SWING = 0.6, MOST_LATE = 40;
export const swingOf = (timing, stem) => { const own = ((timing || {}).channels || {})[stem]; return own && typeof own.swing === "number" ? own.swing : (timing || {}).swing || 0; };
export const lateOf = (timing, stem) => (((timing || {}).channels || {})[stem] || {}).late || 0;
// As drum machines show it: how far through the pair the second sixteenth is, 50% straight and 67% a triplet's.
export const swingText = (v) => `${Math.round(50 * (1 + v))}%`;

export function swung(beat, swing) {
    const pair = Math.floor(beat * 2 + 1e-6) / 2, r = beat - pair;
    return pair + (r < 0.25 ? r * (1 + swing) : 0.25 * (1 + swing) + (r - 0.25) * (1 - swing));
}
// A section's notes as they are played. None starts before the section or after its end. A voice that speaks takes the shift
// and not the swing, since how long its words last is worked out before this.
export function timed(piece, notes, timing, end = Infinity) {
    if (!timing) return notes;
    return notes.map((n) => {
        const swing = speaks(piece, n[1]) ? 0 : swingOf(timing, n[2]), late = lateOf(timing, n[2]) / 1000 / piece.beat;
        if (!swing && !late) return n;
        const on = Math.max(0, Math.min(end - 0.01, swung(n[0], swing) + late)), out = [...n];
        out[0] = on;
        if (typeof n[4] === "number") out[4] = Math.max(0.02, swung(n[0] + n[4], swing) + late - on);
        return out;
    });
}
// A value set, or taken out where there is none.
export function setTiming(studio, stem, key, value) {
    const t = studio.timing = studio.timing || {};
    if (stem === null) { if (value) t.swing = value; else delete t.swing; }
    else {
        const all = t.channels = t.channels || {}, own = all[stem] = all[stem] || {};
        if (value === undefined || (key === "late" && !value)) delete own[key]; else own[key] = value;
        if (!Object.keys(own).length) delete all[stem];
        if (!Object.keys(all).length) delete t.channels;
    }
    if (!Object.keys(t).length) delete studio.timing;
}
