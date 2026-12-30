// ratchet.js — a note played as several quick hits: its values `ratchet`, 2 to 8, how many, and `ratchetTo`, how loud the last is beside the first
// (1 where there is none), with those between on the way. Like `chance` they are kept among the note's values and are no controls of the synth.
// The hits share out the note's length, to the nearest sixteenth and never less than one, so that a drum's are inside its step. The note's chance is
// thrown once for them all, and the swing (timing.js) moves each as it moves any note. Not for a voice that speaks, whose words need their length.
// Only data in and out, no page.
import {speaks} from "./words.js";
export const MOST_HITS = 8, VALUES = ["ratchet", "ratchetTo"];
export const hitsOf = (n) => typeof n[3].ratchet === "number" ? Math.min(MOST_HITS, Math.max(1, Math.round(n[3].ratchet))) : 1;
export const lastOf = (n) => typeof n[3].ratchetTo === "number" ? n[3].ratchetTo : 1;
export const spanOf = (n) => Math.max(1, Math.floor((typeof n[4] === "number" ? n[4] : 0) * 4 + 0.5)) / 4;

export function ratcheted(piece, notes, end = Infinity) {
    if (!notes.some((n) => n[3] && VALUES.some((k) => k in n[3]))) return notes;
    return notes.flatMap((n) => {
        if (!n[3] || !VALUES.some((k) => k in n[3])) return [n];
        const count = speaks(piece, n[1]) ? 1 : hitsOf(n), to = lastOf(n), span = spanOf(n), gap = span / count, out = [];
        for (let i = 0; i < count; i++) {
            const m = [...n], v = m[3] = {...n[3]};
            for (const k of VALUES) delete v[k];
            m[0] = n[0] + i * gap;
            if (i && m[0] >= end - 1e-6) break;
            if (count > 1) {
                if (typeof n[4] === "number") m[4] = Math.min(1, n[4] / span) * gap;
                if (typeof v.amp === "number") v.amp *= 1 + (to - 1) * i / (count - 1);
                if (typeof v.len === "number" && v.len < 3 && i < count - 1) v.len = Math.min(v.len, gap * piece.beat); // (one that lasts so many seconds stops for the next)
                if (i) delete v.slideFrom;
            }
            out.push(m);
        }
        return out;
    });
}
