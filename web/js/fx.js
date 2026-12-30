// fx.js — the effects on the channels as data: studio.json's "effects" with nothing of the
// page in it. effects.js draws them, engine.js plays them. `spec` is the devices the server lists.
//   "effects": {"bass": [{"type": "eq", "id": "e1", "key": "bd", "off": true, "set": {"b1Hz": 62, "b1Key": -8}}], "(mix)": [...]}
import {isGroupKey, groupFor} from "./rows.js";
export const MIX = "(mix)";
// The two return tracks, which every channel and group has a send to. They are called what they are named in the session's
// "returnTracks" ({"echo": {"name": "Tape", "own": false}}), or else Echo and Reverb, and do what the effects on them do; `echo` and `verb`
// are only their keys. The mixer's own echo or reverb is there where `own` is not false and nothing but an EQ or a compressor
// (which go before it) is on the track. A new track has `own` false on both.
export const RETURN_OF = {"(echo)": "echo", "(verb)": "verb"};
export const LOOPS = new Set(["echo", "hall"]); // The effects that go round, which leave out the sound itself on a return.
const BEFORE = new Set(["eq", "comp"]);
const machines = (studio, stem) => chainOf(studio, stem).filter((d) => !BEFORE.has(d.type));
export const placed = (studio, stem) => stem in RETURN_OF && (((studio.returnTracks || {})[RETURN_OF[stem]] || {}).own === false || machines(studio, stem).length > 0);
// Whether such a return gives anything: something on it is on, and a machine if it has any.
export const sounds = (studio, stem) => { const m = machines(studio, stem); return (m.length ? m : chainOf(studio, stem)).some((d) => !d.off); };
export const returnName = (studio, which) => ((studio.returnTracks || {})[which] || {}).name || {echo: "Echo", verb: "Reverb"}[which];
export function nameReturn(studio, which, name) {
    const all = studio.returnTracks = studio.returnTracks || {}, one = all[which] = all[which] || {};
    if (name && name !== returnName({}, which)) one.name = name; else delete one.name;
    if (!Object.keys(one).length) delete all[which];
    if (!Object.keys(all).length) delete studio.returnTracks;
}
// What a channel is called where the page shows it: its name in the session's "names" ({"kick": "Thump"}), or else its own. Its own
// stays the key for it everywhere in the files, whatever it is called.
export const channelName = (studio, stem) => ((studio || {}).names || {})[stem] || stem;
export function nameChannel(studio, stem, name) {
    const all = studio.names = studio.names || {};
    if (name && name !== stem) all[stem] = name; else delete all[stem];
    if (!Object.keys(all).length) delete studio.names;
}
// Not a channel, but everyone's: the whole mix, the echo and the reverb.
export const SHARED = {[MIX]: true, "(echo)": true, "(verb)": true};
export const isShared = (stem) => stem in SHARED || isGroupKey(stem); // (or a group's, which is its channels')
export const nameOf = (studio, stem) => isGroupKey(stem) ? (groupFor(studio.rows, stem) || {name: "a group"}).name : stem === MIX ? "the whole mix" : stem in RETURN_OF ? returnName(studio, RETURN_OF[stem]) : channelName(studio, stem);
export const Name = (text) => text[0].toUpperCase() + text.slice(1);
export const chainOf = (studio, stem) => ((studio.effects || {})[stem] || []);

// Every setting of an effect, those not set at their usual value.
export function settings(spec, d) {
    const out = {};
    for (const [k, p] of Object.entries(spec[d.type].params)) out[k] = (d.set || {})[k] ?? p[0];
    return out;
}

// ---- curves: a section's "auto" may hold "fx.<an effect's id>.<setting>" for the settings it names under "curves" ----
export const curveKey = (d, k) => `fx.${d.id}.${k}`;
// The effect and the setting such a key is of, with [label, lowest, highest, "log"] as `curve`; null where there is none.
export function curveOf(spec, studio, key) {
    const [, id, k] = key.split(".");
    for (const [stem, chain] of Object.entries(studio.effects || {})) for (const d of chain) {
        const curve = d.id === id && spec && ((spec[d.type] || {}).curves || {})[k];
        if (curve) return {stem, d, k, curve, log: curve[3] === "log", p: spec[d.type].params[k], own: (d.set || {})[k] ?? spec[d.type].params[k][0]};
    }
    return null;
}
// Takes out the effects of groups that are no longer there.
export function tidyGroups(studio) {
    const gone = Object.keys(studio.effects || {}).filter((k) => isGroupKey(k) && !groupFor(studio.rows, k));
    for (const k of gone) delete studio.effects[k];
    if (gone.length && !Object.keys(studio.effects).length) delete studio.effects;
    return gone.length ? tidyCurves(studio) : studio;
}
// Takes out the curves of effects that are no longer there.
export function tidyCurves(studio) {
    const ids = new Set(Object.values(studio.effects || {}).flat().map((d) => d.id));
    for (const e of studio.sections || []) {
        for (const k of Object.keys(e.auto || {})) if (k.startsWith("fx.") && !ids.has(k.split(".")[1])) delete e.auto[k];
        if (e.auto && !Object.keys(e.auto).length) delete e.auto;
    }
    return studio;
}

// A session with only the effects of the channels `ok` answers true for, and none listening to another.
export function pruneEffects(studio, ok) {
    if (!studio.effects) return tidyCurves(studio);
    for (const [stem, chain] of Object.entries(studio.effects)) {
        if (!isShared(stem) && !ok(stem)) { delete studio.effects[stem]; continue; }
        for (const d of chain) if (d.key && !ok(d.key)) delete d.key;
    }
    if (!Object.keys(studio.effects).length) delete studio.effects;
    return tidyCurves(studio);
}

// ---- what an EQ does to each pitch, in dB: SuperCollider's BEQSuite filters ----
export const BANDS = [["lowcut", "Low cut"], ["low", "Low"], ["b1", "1"], ["b2", "2"], ["b3", "3"], ["high", "High"], ["highcut", "High cut"]];
const RATE = 48000;
function gainDb(b, a, w) {
    const c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
    const m = (k) => (k[0] + k[1] * c1 + k[2] * c2) ** 2 + (k[1] * s1 + k[2] * s2) ** 2;
    return 10 * Math.log10(Math.max(1e-12, m(b) / m(a)));
}
function biquad(kind, hz, x, db) {
    const w = 2 * Math.PI * Math.min(hz, RATE * 0.49) / RATE, c = Math.cos(w), s = Math.sin(w), A = 10 ** (db / 40);
    if (kind === "bell") { const al = s * 0.5 * x; return [[1 + al * A, -2 * c, 1 - al * A], [1 + al / A, -2 * c, 1 - al / A]]; }
    if (kind === "lowcut" || kind === "highcut") {
        const al = s * 0.5 * Math.SQRT2, k = kind === "lowcut" ? 1 + c : 1 - c;
        return [[k / 2, kind === "lowcut" ? -k : k, k / 2], [1 + al, -2 * c, 1 - al]];
    }
    const r = 2 * Math.sqrt(A) * s * 0.5 * Math.SQRT2, t = kind === "low" ? 1 : -1; // (a shelf of slope 1)
    return [[A * (A + 1 - t * (A - 1) * c + r), t * 2 * A * (A - 1 - t * (A + 1) * c), A * (A + 1 - t * (A - 1) * c - r)],
        [A + 1 + t * (A - 1) * c + r, -t * 2 * (A - 1 + t * (A + 1) * c), A + 1 + t * (A - 1) * c - r]];
}
// `v` from settings(); `much`, 0 to 1, how far the channel it listens to has moved it. Answers a function of the pitch.
export function response(v, much = 0) {
    const f = [];
    if (v.lowcut > 0) f.push(biquad("lowcut", Math.max(20, v.lowcut)));
    f.push(biquad("low", v.lowHz, 1, v.lowDb + v.lowKey * much));
    for (const b of ["b1", "b2", "b3"]) f.push(biquad("bell", v[b + "Hz"], 1 / v[b + "Q"], v[b + "Db"] + v[b + "Key"] * much));
    f.push(biquad("high", v.highHz, 1, v.highDb + v.highKey * much));
    if (v.highcut > 0) f.push(biquad("highcut", Math.max(200, v.highcut)));
    return (hz) => f.reduce((sum, [b, a]) => sum + gainDb(b, a, 2 * Math.PI * hz / RATE), v.gain);
}

// What a compressor takes off a level, in dB.
export function squeeze(v, db) {
    const past = db - v.thresh, bend = Math.min(6, Math.max(0, past + 3));
    return (1 - 1 / v.ratio) * (bend * bend / 12 + Math.max(0, past - 3));
}
export const reach = (v, heard) => Math.min(1, Math.max(0, (heard - v.thresh) / 12)); // An EQ's `much`.
