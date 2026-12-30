// listen.js — what the breeder hears of a sound that nobody has: each is played for a moment into a pair of buses that goes nowhere, beside a
// synth that says how loud eight bands of it are (Engine.overhear). From that come how loud it seems, whether it is silent,
// whether two are the same, and a picture. Only data in and out, no page.
const BANDS = [50, 110, 240, 520, 1100, 2400, 5200, 11000];
// How much each band counts towards loudness: near enough the K-weighting of ITU-R BS.1770.
const EAR = [-3, -0.6, 0, 0.1, 0.6, 3, 4, 4].map((x) => 10 ** (x / 10));
const db = (x) => 10 * Math.log10(Math.max(x, 1e-12));

// `frames`: a list of eight powers, twenty a second. {loud: its loudest eighth of a second, in dB, silent, frames}.
export function heardAs(frames) {
    const total = frames.map((f) => f.reduce((s, x, i) => s + x * EAR[i], 0)), pair = total.map((x, i) => (x + (total[i + 1] ?? x) + (total[i + 2] ?? x)) / 3);
    const loud = db(Math.max(0, ...pair)), bad = frames.some((f) => f.some((x) => !Number.isFinite(x)));
    return {loud, silent: bad || !frames.length || loud < -62, frames};
}
// One sound heard several times: the mean of them. (The notes of some synths differ by 3 or 4 dB by themselves.)
// How loud it is is the mean of how loud each was, since their peaks do not fall together.
export function heardIn(takes) {
    const all = takes.map(heardAs), mean = takes[0].map((f, i) => f.map((_, k) => takes.reduce((s, t) => s + (t[i] ? t[i][k] : 0), 0) / takes.length));
    return {loud: db(all.reduce((s, x) => s + 10 ** (x.loud / 10), 0) / all.length), silent: all.some((x) => x.silent), frames: mean, wave: waveFrom((takes.find((t) => t.wave) || {}).wave)};
}
// How unlike two sounds are once they are as loud as each other, by all that is within 40 dB of the top. Under 1 they pass for the same: that is
// 1.2 dB on the whole and 4 at any one moment, so that a fall or a click at the start alone makes another sound.
export function unlike(a, b) {
    let sum = 0, n = 0, worst = 0;
    for (let i = 0; i < Math.min(a.frames.length, b.frames.length); i++) {
        let s = 0, m = 0;
        for (let k = 0; k < BANDS.length; k++) {
            const x = Math.max(-40, db(a.frames[i][k]) - a.loud), y = Math.max(-40, db(b.frames[i][k]) - b.loud);
            if (x > -40 || y > -40) { s += Math.abs(x - y); m++; }
        }
        sum += s; n += m; if (m) worst = Math.max(worst, s / m);
    }
    return n ? Math.max(sum / n / 1.2, worst / 4) : 0;
}
// The dials with the card's level dial moved by `gain` dB, and how much of that it could not do. `law`: a card's "level", [the dial, "power" (the
// level is the dial to that power) or "db" (so many dB a step), the figure]. `levels`: others that move with it, by the same ratio (a machine with two
// outputs and no master): then none may go past its end.
export function levelled(card, set, gain) {
    const [name, law, by] = card.breed.level, d = card.dials.find((x) => x.name === name), was = set[name];
    if (card.breed.levels) {
        const all = [name, ...card.breed.levels], top = Math.max(...all.map((n) => set[n])); if (top < 0.01) return {set, done: 0, left: gain};
        const k = Math.min(d.hi / top, 10 ** (gain / 20 / by)), done = 20 * by * Math.log10(k);
        return {set: {...set, ...Object.fromEntries(all.map((n) => [n, +(set[n] * k).toPrecision(4)]))}, done, left: gain - done};
    }
    const to = law === "db" ? was + gain / by : Math.max(was, 0.01) * 10 ** (gain / 20 / by), now = +Math.min(d.hi, Math.max(d.lo, to)).toPrecision(4);
    const done = law === "db" ? (now - was) * by : 20 * by * Math.log10(Math.max(now, 0.01) / Math.max(was, 0.01));
    return {set: {...set, [name]: now}, done, left: gain - done};
}

// Six sounds out of as many tries as it takes: `make(n)` gives sets of dials, `hear(sets)` what each sounds like (null where it cannot be heard:
// then they go unchecked). Those that are silent, too quiet to be evened, or like the parent or another, are left out.
// {kids: [{set, as}], parent: how the parent sounds}
export async function pick(card, parent, make, hear, n = 6) {
    const kids = [], spare = [], near = [];
    let base = null;
    for (let round = 0; round < 3 && kids.length < n; round++) {
        const sets = make(round ? 8 : 10), all = await hear(round ? sets : [parent, ...sets]);
        if (!all) return {kids: [...kids, ...make(n).map((set) => ({set, as: null}))].slice(0, n), parent: base, unheard: true};
        if (!round) base = all.shift();
        sets.forEach((set, i) => {
            const as = all[i]; if (!as || as.silent) return;
            const {set: even, done, left} = base.silent ? {set, done: 0, left: 0} : levelled(card, set, base.loud - as.loud);
            const kid = {set: even, as: {...as, loud: as.loud + done, frames: as.frames.map((f) => f.map((x) => x * 10 ** (done / 10)))}};
            const apart = Math.min(9, ...[base, ...kids.map((k) => k.as)].filter((x) => !x.silent).map((x) => unlike(x, kid.as)));
            if (apart < 1) { near.push({...kid, apart: Math.abs(left) > 2 ? 0 : apart}); return; }
            if (Math.abs(left) > 2) spare.push({...kid, left}); else if (kids.length < n) kids.push(kid);
        });
    }
    spare.sort((a, b) => Math.abs(a.left) - Math.abs(b.left));
    while (kids.length < n && spare.length && Math.abs(spare[0].left) < 5) kids.push(spare.shift());
    // Still not six (a small sound with few dials): the least alike of the rest.
    near.sort((a, b) => b.apart - a.apart);
    while (kids.length < n && near.length && near[0].apart > 0.35) kids.push(near.shift());
    return {kids, parent: base};
}

// Blue where it is low, through green to yellow where it is high.
const tint = (f) => { const all = f.reduce((s, x) => s + x, 0), at = all ? f.reduce((s, x, i) => s + x * i, 0) / all / (BANDS.length - 1) : 0; return `hsl(${Math.round(225 - 185 * at)} 62% ${Math.round(38 + 8 * at)}%)`; };
const bar = (x, w, h, colour, foot = 29) => `<rect x="${x.toFixed(1)}" y="${(foot - h).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="${colour}"/>`;
// When, in seconds, to look at the sound itself: 0.3, so that two sounds are seen at the same moment, or where it is loudest if it has gone by then.
export function scopeAt(frames) {
    const all = frames.map((f) => db(f.reduce((s, x, i) => s + x * EAR[i], 0))), top = Math.max(...all), i = Math.min(6, all.length - 1);
    return all[i] > top - 12 ? 0.3 : 0.05 * (all.indexOf(top) + 0.5);
}
const ROUND = 72; // Points in a cycle.
// What the engine read of a sound, as three cycles at so many points, begun where its fundamental starts to rise; a hit is kept as it came.
export function waveFrom(w) {
    if (!w) return null;
    if (w.up) return Math.max(...w.up, ...w.down) > 1e-5 ? w : null;
    const step = w.sr / w.hz / ROUND, n = Math.min(4 * ROUND, Math.floor((w.y.length - 1) / step)); if (n < 3 * ROUND) return null;
    const y = Array.from({length: n}, (_, i) => { const a = Math.floor(i * step), b = Math.max(a + 1, Math.floor((i + 1) * step)); let s = 0; for (let k = a; k < b; k++) s += w.y[Math.min(k, w.y.length - 1)]; return s / (b - a); });
    const mid = y.reduce((s, x) => s + x, 0) / n; let re = 0, im = 0;
    for (let i = 0; i < 2 * ROUND; i++) { re += (y[i] - mid) * Math.cos(2 * Math.PI * i / ROUND); im += (y[i] - mid) * Math.sin(2 * Math.PI * i / ROUND); }
    const from = Math.round((Math.atan2(-re, im) / (2 * Math.PI) + 1) * ROUND) % ROUND;
    return {y: y.map((x) => x - mid), from};
}
// Where to begin `w` so that it lies over `on` as well as it can.
function begun(w, on) {
    if (!on || !on.y) return w.from;
    let best = -Infinity, at = w.from;
    for (let s = 0; s < ROUND; s++) { let sum = 0; for (let i = 0; i < 2 * ROUND; i++) sum += w.y[s + i] * on.y[on.from + i]; if (sum > best) { best = sum; at = s; } }
    return at;
}
// Two cycles as a line, or a whole hit as a shape, in 58 by `tall` from the top.
function trace(w, on, tall, cls) {
    const mid = 1 + tall / 2, half = tall / 2;
    if (w.up) {
        const top = Math.max(...w.up, ...w.down), x = (i) => (1 + 58 * i / (w.up.length - 1)).toFixed(1), h = (v) => Math.max(0.25, half * v / top);
        return `<path class="${cls} hit" d="M${w.up.map((v, i) => `${x(i)},${(mid - h(v)).toFixed(1)}`).join("L")}L${w.down.map((v, i) => `${x(i)},${(mid + h(v)).toFixed(1)}`).reverse().join("L")}Z"/>`;
    }
    const at = begun(w, on), y = w.y.slice(at, at + 2 * ROUND + 1), top = Math.max(1e-9, ...y.map(Math.abs));
    return `<path class="${cls}" d="M${y.map((v, i) => `${(1 + 58 * i / (2 * ROUND)).toFixed(1)},${(mid - half * v / top).toFixed(1)}`).join("L")}"/>`;
}
// The sound itself, and behind it the one it came from (`parent`), which is begun first so that what is the same lies on the same place. Under it,
// in 60 by 38 (`small` leaves that out: 60 by 30), how loud it is as it goes, coloured by how high it lies.
export function pictureOf(as, parent = null, small = false) {
    if (!as || !as.frames.length) return "";
    const w = 58 / as.frames.length, tall = as.wave ? 6 : 27, foot = as.wave ? 37 : 29;
    const loud = small && as.wave ? "" : as.frames.map((f, i) => { const h = tall * Math.min(1.04, Math.max(0, 1 + (db(f.reduce((s, x) => s + x, 0)) - as.loud) / 36)); return h > 0.3 ? bar(1 + i * w, w * 0.86, h, tint(f), foot) : ""; }).join("");
    const from = parent && parent.wave && as.wave && !parent.wave.up === !as.wave.up ? parent.wave : null;
    return `${from ? trace(from, null, 27, "ghost") : ""}${as.wave ? trace(as.wave, from, 27, "wave") : ""}${loud}`;
}
// What is different about a sound beside the one it came from, in a few words, the plainest first: [[word, how much, 1 is easily heard]].
export function changes(as, from) {
    if (!as || !from || as.silent || from.silent) return [];
    const about = (a) => {
        const all = a.frames.map((f) => f.reduce((s, x) => s + x, 0)), on = all.map((x, i) => i).filter((i) => db(all[i]) > a.loud - 24), whole = on.reduce((s, i) => s + all[i], 0) || 1;
        const high = a.frames.map((f, i) => f.reduce((s, x, k) => s + x * k, 0) / (all[i] || 1)), mean = on.reduce((s, i) => s + high[i] * all[i], 0) / whole;
        const top = Math.max(...all), y = a.wave && a.wave.y;
        // How well it repeats, after one cycle or after two (an octave below): noise does neither.
        const again = (by) => { let ab = 0, aa = 0, bb = 0; for (let i = 0; i + by < y.length; i++) { ab += y[i] * y[i + by]; aa += y[i] ** 2; bb += y[i + by] ** 2; } return ab / Math.sqrt(aa * bb || 1); };
        const same = y ? Math.max(again(ROUND), again(2 * ROUND)) : null;
        return {high: mean, long: on.length, start: all.findIndex((x) => x > top / 3), move: Math.sqrt(on.reduce((s, i) => s + (high[i] - mean) ** 2 * all[i], 0) / whole), low: db(on.reduce((s, i) => s + a.frames[i][0] + a.frames[i][1], 0) / whole), same};
    };
    const a = about(as), b = about(from), say = (x, by, up, down) => [x > 0 ? up : down, Math.abs(x) / by];
    const list = [say(a.high - b.high, 0.35, "brighter", "darker"), say(a.long - b.long, 3, "longer", "shorter"), say(a.start - b.start, 2, "softer start", "sharper start"), say(a.move - b.move, 0.25, "livelier", "steadier"), say(Math.max(-24, a.low) - Math.max(-24, b.low), 5, "deeper", "thinner")];
    if (a.same !== null && b.same !== null) list.push(say(b.same - a.same, 0.2, "noisier", "cleaner"));
    return list.sort((x, y) => y[1] - x[1]);
}
export function wordsFor(as, from) {
    const list = changes(as, from), sure = list.filter((x) => x[1] >= 1).slice(0, 3).map((x) => x[0]);
    return sure.length ? sure : list.length ? (list[0][1] >= 0.35 ? [`a bit ${list[0][0]}`] : ["nearly the same"]) : [];
}
// Of a kit: a bar for each drum, as tall as it is long, and an outline as tall as the parent's.
export function kitPicture(list, parent = null) {
    const w = 58 / Math.max(1, list.length), tall = (as) => 3 + 25 * as.frames.filter((f) => db(f.reduce((s, x) => s + x, 0)) > as.loud - 25).length / as.frames.length;
    return (parent || []).map((as, i) => as && !as.silent ? `<rect class="ghost" x="${(1 + i * w).toFixed(1)}" y="${(29 - tall(as)).toFixed(1)}" width="${(w * 0.8).toFixed(1)}" height="${tall(as).toFixed(1)}"/>` : "").join("") + list.map((as, i) => { if (!as || as.silent) return ""; return bar(1 + i * w + (parent ? w * 0.14 : 0), w * (parent ? 0.52 : 0.8), tall(as), tint(as.frames.reduce((s, f) => s.map((x, k) => x + f[k]), Array(BANDS.length).fill(0)))); }).join("");
}
