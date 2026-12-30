// tuning.js — a tuning for the whole track: studio.json's "tuning",
//   "tuning": {"name": "Pure", "root": 9, "cents": [0, 12, ...], "amount": 0.5, "stretch": 4, "plain": ["fiddle"]}
// `cents`: how far each of the twelve keys from C is moved from its usual pitch, -120 to 120. `amount` (1) is how much of that is done.
// `stretch`: cents by which every octave is wider than usual, counted from middle C. `plain`: channels that stay as they were. `name` and `root` (the
// key it was made from) are the window's. A note is moved as the last thing before it is sent, so arpeggios, sequences and slides are tuned by the keys
// they land on, and a pitch between two keys keeps its distance from the nearest. Notes are kept as written. Without "tuning" nothing is touched.
// Only data in and out, no page.
export const MOST_CENTS = 120, MOST_STRETCH = 50;
export const KEYS = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
// Pipes and horns that find the nearest of their own notes by the key they are given.
const OWN_SCALE = /^(.*_)?(chanter|drones|carnyx)\d*$/;
export const ownScale = (def) => OWN_SCALE.test(def);
export const centsAt = (t, midi) => { const k = Math.round(midi); return ((t.cents || [])[((k % 12) + 12) % 12] || 0) * (t.amount ?? 1) + (t.stretch || 0) * (k - 60) / 12; };
// (Less than 0 for a slide that goes on from the note before.)
export function tuneHz(t, hz) { return !t || !hz || !Number.isFinite(hz) ? hz : hz * 2 ** (centsAt(t, 69 + 12 * Math.log2(Math.abs(hz) / 440)) / 1200); }
export const follows = (t, def, stem) => !!t && !ownScale(def) && !(t.plain || []).includes(stem);
// A note's values, tuned: the ones given where there is nothing to do.
export function tuned(t, def, stem, args) {
    if (!follows(t, def, stem) || (typeof args.freq !== "number" && typeof args.slideFrom !== "number")) return args;
    const out = {...args};
    for (const k of ["freq", "slideFrom"]) if (typeof out[k] === "number") out[k] = tuneHz(t, out[k]);
    return out;
}

// ---- tunings to begin from, each worked out from its root ----
const ofRatios = (...r) => r.map((x, i) => 1200 * Math.log2(x) - 100 * i);
const steps = (n) => Array.from({length: 12}, (_, i) => Math.round(i * n / 12) * 1200 / n - 100 * i);
const fifths = (size, order) => order.map((k, i) => { const x = k * size; return x - 1200 * Math.floor(x / 1200 + 1e-9) - 100 * i; });
const CHAIN = [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5]; // How many fifths from the root each key is.
export const TUNINGS = [
    ["Pure", "Chords with no beating in them, in one key; sour in the far ones", ofRatios(1, 16 / 15, 9 / 8, 6 / 5, 5 / 4, 4 / 3, 45 / 32, 3 / 2, 8 / 5, 5 / 3, 9 / 5, 15 / 8)],
    ["Overtones", "The 16th to the 30th harmonic of one low note: glassy, and like nothing on a piano", ofRatios(1, 17 / 16, 18 / 16, 19 / 16, 20 / 16, 21 / 16, 22 / 16, 24 / 16, 26 / 16, 27 / 16, 28 / 16, 30 / 16)],
    ["Fifths", "Made of pure fifths only, as the Greeks had it: hard, bright thirds", fifths(1200 * Math.log2(1.5), CHAIN)],
    ["Meantone", "Of the 1500s: sweet thirds, and one howling fifth", fifths(300 * Math.log2(5), [0, 7, 2, -3, 4, -1, 6, 1, 8, 3, -2, 5])],
    ["Werckmeister", "Of 1691: every key can be used, and each has its own colour. Subtle", [0, 90.225, 192.18, 294.135, 390.225, 498.045, 588.27, 696.09, 792.18, 888.27, 996.09, 1092.18].map((x, i) => x - 100 * i)],
    ["Well-Tuned", "After La Monte Young's The Well-Tuned Piano: fifths and sevenths only. Some keys are nearly the same note, and two pairs cross", ofRatios(1, 567 / 512, 9 / 8, 147 / 128, 21 / 16, 1323 / 1024, 189 / 128, 3 / 2, 49 / 32, 7 / 4, 441 / 256, 63 / 32)],
    ["Neutral", "Thirds, sixths and sevenths half way between major and minor", [0, 0, 0, 50, -50, 0, 0, 0, 50, -50, 50, -50]],
    ["Five", "The octave in five equal steps; neighbouring keys share a note", steps(5)],
    ["Seven", "The octave in seven equal steps; neighbouring keys share a note", steps(7)]
].map(([name, about, cents]) => ({name, about, cents: cents.map((x) => +x.toFixed(2))}));
// A tuning made from C, from another root.
export const fromRoot = (cents, root) => Array.from({length: 12}, (_, i) => cents[(i - root + 12) % 12]);
// Every key a little off by chance, the root left alone.
export const byChance = (root, far, r = Math.random) => Array.from({length: 12}, (_, i) => i === root ? 0 : Math.round((r() + r() - 1) * far));

// A Scala file (.scl): a line of words, how many notes, then each in cents (it has a point) or as a ratio; lines that begin with ! are left out.
// With another number of notes than twelve each key has the nearest. Throws what is wrong with it, in words.
export function readScala(text) {
    const lines = text.split(/\r?\n/).filter((l) => !l.trimStart().startsWith("!")), n = parseInt(lines[1], 10);
    if (!(n > 0)) throw new Error("This is not a Scala tuning");
    const notes = lines.slice(2).filter((l) => l.trim()).slice(0, n).map((l) => { const w = l.trim().split(/\s+/)[0], [a, b = "1"] = w.split("/"); return w.includes(".") ? parseFloat(w) : 1200 * Math.log2(Number(a) / Number(b)); });
    if (notes.length < n || notes.some((x) => !Number.isFinite(x))) throw new Error("This Scala tuning could not be read to its end");
    const top = notes[n - 1]; if (Math.abs(top - 1200) > 60) throw new Error(`This tuning comes round after ${Math.round(top)} cents, not an octave, which the studio's keys cannot do`);
    const all = [0, ...notes.slice(0, -1)], stretch = +(top - 1200).toFixed(2);
    const cents = Array.from({length: 12}, (_, i) => { const x = n === 12 ? all[i] : [...all, top].reduce((a, b) => Math.abs(b - 100 * i) < Math.abs(a - 100 * i) ? b : a); return +Math.max(-MOST_CENTS, Math.min(MOST_CENTS, x - 100 * i)).toFixed(2); });
    return {name: (lines[0] || "").trim().slice(0, 40) || "Scala file", cents, stretch: Math.max(-MOST_STRETCH, Math.min(MOST_STRETCH, stretch))};
}

// Puts a change into the studio's data, and takes the whole away where nothing of it is left to hear.
export function setTuning(studio, change) {
    const t = {...(studio.tuning || {cents: Array(12).fill(0), root: 0}), ...change};
    if (t.amount === 1) delete t.amount;
    if (!t.stretch) delete t.stretch;
    if (!(t.plain || []).length) delete t.plain;
    if (!t.name) delete t.name;
    if (t.cents.every((x) => !x) && !t.stretch && !t.plain) delete studio.tuning; else studio.tuning = t;
}
export const tuningText = (t) => t ? `${t.name || "Its own"}${t.amount !== undefined ? ` ${Math.round(t.amount * 100)}%` : ""}` : "Plain";
