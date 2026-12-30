// returns.js — the dials of the mixer's echo and reverb themselves: studio.json's "returns". The Mixer's two return tracks (main.js), the automation lane
// (editor.js) and the engine all read this.
import {placed} from "./fx.js";

const hz = (x) => x >= 1000 ? (x / 1000).toFixed(1) + "k" : x.toFixed(0);
const sixteenths = (x) => { const n = Math.round(x * 400) / 100; return `${n}/16`; };

export const RETURNS = {
    echo: {title: "Echo", dials: {
        level: {label: "Level", lo: 0, hi: 2, tip: "How loud the echo is. Turned down, the repeats under way still ring out"},
        beats: {label: "Time", lo: 0.125, hi: 2, step: 0.125, format: sixteenths, tip: "How long after the sound each repeat comes, in sixteenths. Shift for times between the halves"},
        fb: {label: "Repeats", lo: 0, hi: 0.95, tip: "How much of each repeat goes round again"},
        tone: {label: "Tone", lo: 300, hi: 12000, log: true, format: hz, tip: "The repeats lose what lies above this, more each time round"},
        lowcut: {label: "Low cut", lo: 20, hi: 2000, log: true, format: hz, tip: "The repeats lose what lies below this"},
    }},
    verb: {title: "Reverb", dials: {
        level: {label: "Level", lo: 0, hi: 2, tip: "How loud the reverb is. Turned down, what is ringing still rings out"},
        room: {label: "Size", lo: 0, hi: 1, tip: "How large the room is: how long it rings"},
        damp: {label: "Damp", lo: 0, hi: 1, tip: "How quickly the top of it dies away"},
        lowcut: {label: "Low cut", lo: 20, hi: 2000, log: true, format: hz, tip: "The reverb loses what lies below this"},
    }},
};

// The track's own echo and reverb: {echo: {node, bus, args, gain}, verb: ...}, from the export's mixer messages. `gain` is
// what stands before one already, where the track under this session had its dials set: {node, level}.
export function readReturns(fx) {
    const out = {}, gains = [];
    for (const m of fx) {
        if (m[0] !== "/s_new") continue;
        const args = {};
        for (let i = 5; i + 1 < m.length; i += 2) args[m[i]] = m[i + 1];
        if (m[1] === "send_gain") gains.push({node: m[2], bus: args.bus, level: args.level});
        else if (RETURNS[m[1]]) out[m[1]] = {node: m[2], bus: args.in, args, gain: null, own: true};
        // A machine of the track under this one has its place (fx_return): only its level is left.
        else if (m[1] === "fx_return") out[m[2] === 600 ? "echo" : "verb"] = {node: m[2], bus: args.in, args, gain: null, own: false};
    }
    // What goes in is turned down before the first effect that stands on its bus.
    for (const r of Object.values(out)) r.first = (fx.find((m) => m[0] === "/s_new" && /^fx_/.test(m[1]) && m.indexOf("bus") > 0 && m[m.indexOf("bus") + 1] === r.bus) || [0, 0, r.node])[2];
    for (const r of Object.values(out)) r.gain = gains.find((g) => g.bus === r.bus) || null;
    return out;
}

const control = (k) => k === "beats" ? "time" : k;
// The dials a track's echo or reverb has (a track may have its own, with other controls), each with where the track has
// it and a range wide enough for that: [[key, {...dial, own}]]. With the session, only those that do anything in it: its level,
// where a machine has its place.
export function returnDials(piece, which, studio) {
    const r = piece.returns[which], has = piece.defaults[which] || {};
    if (!r) return [];
    const machine = !r.own || (studio && placed(studio, `(${which})`));
    return Object.entries(RETURNS[which].dials).filter(([k]) => k === "level" || (!machine && has[control(k)] !== undefined)).map(([k, d]) => {
        const v = r.args[control(k)] ?? has[control(k)], own = k === "level" ? r.gain?.level ?? 1 : k === "beats" ? v / piece.beat : v;
        // The echo's delay holds 2 s.
        const hi = k === "beats" ? Math.min(d.hi, Math.floor(2 / piece.beat * 8) / 8) : d.hi;
        return [k, {...d, own, lo: Math.min(d.lo, own), hi: Math.max(hi, own)}];
    });
}
export const returnValue = (piece, studio, which, k) => ((studio.returns || {})[which] || {})[k] ?? returnDials(piece, which).find(([x]) => x === k)?.[1].own;
// A dial's value as it is sent: [node, control, value].
export function returnMessage(piece, which, k, v) {
    const r = piece.returns[which];
    return k === "level" ? [r.gain.node, "level", v] : [r.node, control(k), k === "beats" ? Math.min(2, Math.max(0.01, v * piece.beat)) : v];
}
// Sets a dial in a session, or (undefined) puts it back to the track's own.
export function setReturn(studio, which, k, v) {
    const all = studio.returns = studio.returns || {}, one = all[which] = all[which] || {};
    if (v === undefined) delete one[k]; else one[k] = v;
    if (!Object.keys(one).length) delete all[which];
    if (!Object.keys(all).length) delete studio.returns;
}
