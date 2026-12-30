// trigs.js — what a step can hold beside its note, and how long a channel's pattern is. Any sound's notes may have them. Among a note's values, none a control of its synth, and taken off before it is sent:
//   cond   when it plays: "fill", "pre", "nei", "1st", each with "!" before it for when it does not, or "2:4", the second time in every four
//   micro  how far from its step it is played, in 384ths of a whole note (-23 to 23), so 24 is a sixteenth
//   lock   {control: value}, for this note alone, over the sound's own dials and its family's, and over a curve (locks.js, with steps that
//          have no note and slides from one lock to the next)
// and in a section:
//   "loops": {"<stem>": {"steps": 12, "speed": 0.75}}   the channel plays its first `steps` sixteenths over and over, at that speed, to the section's end
//   "fill": 1, or "last"                                "fill" is so all through the section, or in the last time round
// A time round is the channel's own loop, or a bar where it has none; "1st" and "2:4" count them from the section's start, so that it sounds the same
// each time it is played. "pre" is what the last condition (or chance) on the same channel came to, "nei" the last on the track before it in a machine
// of several: conditions of those two kinds are not counted themselves. A chance is thrown by chance.js's rule, at where the note falls.
// Only data in and out, no page.
import {chanceOf, plays} from "./chance.js";
export const CONDS = ["fill", "!fill", "pre", "!pre", "nei", "!nei", "1st", "!1st", ...[2, 3, 4, 5, 6, 7, 8].flatMap((b) => Array.from({length: b}, (_, a) => `${a + 1}:${b}`))];
export const SPEEDS = [1 / 8, 1 / 4, 1 / 2, 3 / 4, 1, 3 / 2, 2], MICRO = 4 / 384, MOST_MICRO = 23;
export const EXTRAS = ["cond", "micro", "lock"];
const number = (stem) => { const m = /^(.*?)([2-9])$/.exec(stem || ""); return m ? [m[1], Number(m[2])] : [stem || "", 1]; };
// The track before this one, in a machine of several: x2 comes after x, x3 after x2.
export const before = (stem) => { const [name, n] = number(stem); return n > 2 ? name + (n - 1) : n === 2 ? name : null; };
export const lengthOf = (loop) => Math.max(1, Math.round(loop.steps || 16)) / 4, speedOf = (loop) => loop.speed || 1;

export function trigged(notes, entry, dice, end) {
    const loops = entry.loops || {}, has = (n) => n[3] && (n[3].cond !== undefined || chanceOf(n) < 1);
    if (!Object.keys(loops).length && !notes.some((n) => n[3] && (has(n) || n[3].micro !== undefined))) return notes;
    let all = []; // [note, which time round, the last time round]
    for (const n of notes) {
        const loop = loops[n[2]];
        if (!loop) { all.push([n, Math.floor(n[0] / 4 + 1e-6), Math.ceil(end / 4 - 1e-6) - 1]); continue; }
        const long = lengthOf(loop), speed = speedOf(loop), last = Math.ceil(end * speed / long - 1e-6) - 1;
        if (n[0] >= long - 1e-6) continue;
        for (let k = 0; k <= last; k++) {
            const m = [...n]; m[0] = Math.round((k * long + n[0]) / speed * 1e6) / 1e6; if (typeof n[4] === "number") m[4] = n[4] / speed;
            if (m[0] < end - 1e-6) all.push([m, k, last]);
        }
    }
    if (all.some(([n]) => has(n))) {
        const at = (n) => Math.round(n[0] * 48), kept = new Set(), told = {}, groups = new Map();
        for (const x of all) { const n = x[0], key = `${at(n)}|${n[1]}|${n[2]}|${n[3].cond ?? ""}`; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(x); }
        const order = [...groups.values()].map((list, i) => ({list, at: at(list[0][0]), track: number(list[0][0][2])[1], i})).sort((a, b) => a.at - b.at || a.track - b.track || a.i - b.i);
        for (const {list} of order) {
            const [n, k, last] = list[0], c = n[3].cond;
            let is = true, counts = true;
            if (c !== undefined) {
                const not = c[0] === "!", word = not ? c.slice(1) : c;
                if (word === "fill") is = entry.fill === "last" ? k === last : !!entry.fill;
                else if (word === "1st") is = k === 0;
                else if (word === "pre") { is = !!told[n[2]]; counts = false; }
                else if (word === "nei") { is = !!told[before(n[2])]; counts = false; }
                else { const [a, b] = word.split(":").map(Number); is = k % b === a - 1; }
                if (not) is = !is;
            }
            if (is) is = plays(n, entry.id, dice);
            if (has(n) && counts) told[n[2]] = is;
            if (is) for (const x of list) kept.add(x);
        }
        all = all.filter((x) => kept.has(x));
    }
    return all.map(([n]) => {
        if (!n[3] || n[3].micro === undefined) return n;
        const m = [...n]; m[0] = Math.max(0, Math.min(end - 0.01, n[0] + n[3].micro * MICRO)); return m;
    });
}
