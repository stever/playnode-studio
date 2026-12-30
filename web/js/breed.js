// breed.js — breeding an instrument's sound, and a family of sounds that a pattern takes turns with . Which dials may change, and in what groups, is in the instrument's card ("breed"). Only data in and out, no page.
//
// The family is kept in studio.json: "families": {"<sound>": [{dial: value, ...}, ...]}, eight at most, each with all the dials that can be
// bred. A note's value `kin` (1 to 8) says which of them it is played with, over the sound's own dials; a curve wins over both. It is no
// control of the synth and is taken off before the note is sent.

export const MOST = 8;
export const kinOf = (studio, def, args) => (args && args.kin && ((studio.families || {})[def] || [])[Math.round(args.kin) - 1]) || null;
// A note's values with its relative's dials over them and what it is locked to (trigs.js) over those, and without `kin` and `lock`. `own`: the sound's dials.
export function withKin(studio, def, args, own) {
    const {kin, lock, ...rest} = {...args, ...own}, k = kinOf(studio, def, args);
    return k || lock ? {...rest, ...k, ...lock} : rest;
}

export const bredDials = (card) => Object.values(card.breed.groups).flat();
// (With the dial that evens its loudness, where the card has one: a relative is as loud as it was made.)
export const setOf = (card, get) => Object.fromEntries([...bredDials(card), ...(card.breed.level ? [card.breed.level[0]] : [])].map((n) => [n, get(n)]));

const bell = (r) => { let s = 0; for (let i = 0; i < 6; i++) s += r(); return (s - 3) / 0.707; }; // Near enough a bell curve, one wide.
const round = (x) => +x.toPrecision(4);

// A dial's value moved a little from `was`; what a card's "breed" may say of it: `steps`, the places a switch has; `reach`, how far it goes
// beside the others (1); `log`, that it goes by ratios; `whole`, that the machine's dials are whole numbers, but for those `inParts`.
const fit = (b, d, was, x) => { if (!b.whole || (b.inParts || []).includes(d.name)) return round(x); const y = Math.round(x); return y !== was ? y : x < was ? Math.max(d.lo, y - 1) : Math.min(d.hi, y + 1); };
function moved(b, d, was, stray, r) {
    const places = (b.steps || {})[d.name];
    if (places) { const others = places.filter((x) => Math.abs(x - was) > 0.001); return others[Math.floor(r() * others.length)] ?? was; }
    const log = (d.log || (b.log || []).includes(d.name)) && d.lo > 0, at = log ? Math.log(Math.max(was, d.lo) / d.lo) / Math.log(d.hi / d.lo) : (was - d.lo) / (d.hi - d.lo);
    const f = Math.min(1, Math.max(0, at + bell(r) * (0.03 + 0.24 * stray) * ((b.reach || {})[d.name] ?? 1)));
    return fit(b, d, was, log ? d.lo * (d.hi / d.lo) ** f : d.lo + f * (d.hi - d.lo));
}

// The dials that make no difference to a sound as it is (`now(name)`: any dial of it), which are left alone. `idle`: those that do nothing while `on`, one
// dial or each of several, is at `at` (a voice that is off). `modules`: of a machine wired by cables, what each has, {dials, jacks: the dials that hold the
// number of the output plugged into it, outs: its own outputs' numbers}: those that no cable leads from to one of the jacks in `ends` are not heard.
// `normal`: what a jack with no cable in it hears, by the number of that output.
function unheard(b, now) {
    const off = new Set((b.idle || []).filter((x) => [x.on].flat().every((n) => Math.abs(now(n) - x.at) < 0.01)).flatMap((x) => x.dials));
    if (b.modules) {
        const on = new Set(), into = (j) => now(j) || (b.normal || {})[j] || 0, look = b.ends.map(into);
        while (look.length) { const k = Math.round(look.pop()); b.modules.forEach((m, i) => { if (m.outs.includes(k) && !on.has(i)) { on.add(i); look.push(...m.jacks.map(into)); } }); }
        const used = new Set(b.modules.filter((_, i) => on.has(i)).flatMap((m) => [...m.dials, ...m.jacks]));
        for (const m of b.modules) for (const n of [...m.dials, ...m.jacks]) if (!used.has(n)) off.add(n);
    }
    return off;
}
// Relatives of a sound. `all`: every dial of it, where some that are not bred say what is heard. `parent`: its bred dials; `stray`: 0 to 1, how far from it they go; `locked`: names of groups left alone; `r`: chance.
export function relatives(card, parent, {stray = 0.35, locked = [], n = 6, r = Math.random, all = {}} = {}) {
    const b = card.breed, dial = Object.fromEntries(card.dials.map((d) => [d.name, d]));
    // What is not heard is left alone too.
    const idle = unheard(b, (n) => parent[n] ?? all[n]);
    const free = Object.entries(b.groups).filter(([g]) => !locked.includes(g)).flatMap(([, names]) => names).filter((n) => !idle.has(n)), out = [];
    if (!free.length) return out;
    // Some dials go to one of a list of places, not a little up or down: those named there with a figure after them (r2, r3) too.
    const listOf = (name) => (b.list || {})[name] || (b.list || {})[name.replace(/\d$/, "")];
    const change = (name, was) => {
        const d = dial[name], list = listOf(name);
        if (list) { const near = [...new Set(list)].filter((x) => Math.abs(x - was) > 0.001).sort((x, y) => Math.abs(Math.log(x / was)) - Math.abs(Math.log(y / was))); return near[Math.floor(r() ** 1.5 * Math.max(3, near.length * stray))] ?? was; }
        return moved(b, d, was, stray, r);
    };
    // What is at rest mostly stays there, so that not every relative wobbles; and what is awake can go back to rest.
    const odds = (name) => { const rest = (b.still || {})[name]; if (listOf(name)) return 0.08 + stray * 0.4; if ((b.steps || {})[name]) return 0.04 + stray * 0.3; return rest !== undefined && Math.abs(parent[name] - rest) < 1e-6 ? stray * 0.25 : 0.25 + stray * 0.5 + (free.length < 9 ? 0.2 : 0); }; // (with few dials, more of them at a time)
    for (let i = 0; i < n; i++) {
        const kid = {...parent};
        let moved = 0;
        for (let turn = 0; turn < 20 && moved < 2; turn++) {
            for (const name of free) if (r() < odds(name) * (b.share ?? 1)) { // (`share`: of a machine with a great many dials, only some at a time)
                const rest = (b.still || {})[name];
                kid[name] = rest !== undefined && Math.abs(kid[name] - rest) > 1e-6 && r() < 0.15 ? rest : change(name, kid[name]);
                if (kid[name] !== parent[name]) moved++;
            }
        }
        out.push(kid);
    }
    return out;
}

// Children of two sounds. `a` and `b` are their bred dials. Each group comes whole from one of them or is a mixture, dial by dial, of which
// some lie between the two; then a few dials stray a little. What is locked is `a`'s.
export function children(card, a, b, {stray = 0.35, locked = [], n = 6, r = Math.random} = {}) {
    const g = card.breed, dial = Object.fromEntries(card.dials.map((d) => [d.name, d])), free = Object.entries(g.groups).filter(([k]) => !locked.includes(k)), out = [];
    if (!free.length) return out;
    for (let i = 0; i < n; i++) {
        const kid = {...a};
        // Something of both: of two groups or more one is `a`'s and one `b`'s; a single one is mixed.
        const from = free.map(() => ["a", "b", "mix"][Math.floor(r() * 3)]), first = Math.floor(r() * free.length);
        if (free.length > 1) { from[first] = "b"; const other = (first + 1 + Math.floor(r() * (free.length - 1))) % free.length; if (from[other] === "b") from[other] = "a"; } else from[0] = "mix";
        free.forEach(([, names], k) => {
            for (const name of names) {
                const x = a[name], y = b[name] ?? x, fixed = (g.steps || {})[name] || (g.list || {})[name] || (g.list || {})[name.replace(/\d$/, "")], u = r();
                kid[name] = from[k] === "a" ? x : from[k] === "b" ? y : u < 0.35 ? x : u < 0.7 || fixed || x === y ? y : fit(g, dial[name], NaN, x + (y - x) * r());
                if (!fixed && r() < 0.06 + stray * 0.2) kid[name] = moved(g, dial[name], kid[name], stray * 0.5, r);
            }
        });
        out.push(kid);
    }
    return out;
}

// The notes of a section with a relative each. `how`: "turns" (1, 2, 3 ... and round), "dealt" (by chance, never the same twice running), or null: none.
// Notes that start together have the same one.
export function shared(notes, count, how, r = Math.random) {
    let at = null, k = 0;
    return [...notes].sort((a, b) => a[0] - b[0]).map((n) => {
        const {kin, ...args} = n[3], m = [...n];
        if (how && count) {
            if (at === null || n[0] - at > 1e-4) { at = n[0]; k = how === "turns" ? k % count + 1 : count < 2 ? 1 : k ? (k - 1 + 1 + Math.floor(r() * (count - 1))) % count + 1 : 1 + Math.floor(r() * count); }
            args.kin = k;
        }
        m[3] = args;
        return m;
    });
}
// Takes one of a family away: the notes that had it go back to the sound's own dials, and those after it move down.
export function takeAway(studio, def, i) {
    const all = studio.families, list = all[def].filter((_, j) => j !== i);
    if (list.length) all[def] = list; else delete all[def];
    if (!Object.keys(all).length) delete studio.families;
    for (const s of studio.sections || []) for (const n of s.notes || []) if (n[1] === def && n[3] && n[3].kin) { if (n[3].kin === i + 1) delete n[3].kin; else if (n[3].kin > i + 1) n[3].kin--; }
}
