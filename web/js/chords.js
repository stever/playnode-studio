// chords.js — chords for the piano roll (editor.js) and the keyboard (keys.js): the shapes there are, the keys one lands on from the note pressed,
// what a group of keys is called, which one is picked, for both of them alike, and the panel they are picked in.
// Chords need not be known by name, so
// each says how it feels, and a pick is heard at once. What is put in are ordinary notes.
import {NAMES, SCALES, pitchClass} from "./scales.js";
import {openPanel} from "./openpanel.js";

// [id, name, how it feels, semitones above the bottom note, the same in steps of a seven-note scale (null: each note goes
// to the scale's nearest), how common it is in electro, by a count of 227 records, whichever of its notes is at the
// bottom]. The two sus chords and the fourths are one another turned over, so those are counted as they stand.
export const CHORDS = [
    ["Dark", [["min", "Minor", "dark, plain", [0, 3, 7], [0, 2, 4], 71], ["min7", "Minor 7", "smooth and dark: the techno stab", [0, 3, 7, 10], [0, 2, 4, 6], 12],
        ["min9", "Minor 9", "the same, lusher", [0, 3, 7, 10, 14], [0, 2, 4, 6, 8], 10], ["minadd9", "Minor add 9", "dark with a close rub in it", [0, 2, 3, 7], [0, 1, 2, 4], 7],
        ["min6", "Minor 6", "dark and sour", [0, 3, 7, 9], [0, 2, 4, 5], 3]]],
    ["Bright", [["maj", "Major", "bright, plain", [0, 4, 7], [0, 2, 4], 21], ["maj7", "Major 7", "warm, dreamy", [0, 4, 7, 11], [0, 2, 4, 6], 8],
        ["maj7no5", "Major 7, no fifth", "the same, thinner and stranger", [0, 4, 11], [0, 2, 6], 11],
        ["maj9", "Major 9", "dreamier still", [0, 4, 7, 11, 14], [0, 2, 4, 6, 8], 2], ["dom7", "Seventh", "bluesy, wants to move on", [0, 4, 7, 10], [0, 2, 4, 6], 1]]],
    ["Open", [["fifth", "Fifth", "bare and hard, neither happy nor sad", [0, 7], [0, 4], 95], ["no3", "Seventh, no third", "bare and hard, with an edge", [0, 7, 10], [0, 4, 6], 13],
        ["sus4", "Sus 4", "open, unresolved", [0, 5, 7], [0, 3, 4], 7], ["sus2", "Sus 2", "open, airy", [0, 2, 7], [0, 1, 4], 14], ["fourths", "Fourths", "hollow, modern", [0, 5, 10], [0, 3, 6], 5]]],
    ["Two notes", [["third", "Minor third", "dark and small", [0, 3], [0, 2], 66], ["semitone", "Semitone", "a clash, beating", [0, 1], null, 45], ["tritone", "Tritone", "an alarm", [0, 6], null, 23]]],
    ["Tense", [["dim", "Diminished", "tense, uneasy", [0, 3, 6], [0, 2, 4], 8], ["half", "Half-diminished", "uneasy but softer", [0, 3, 6, 10], [0, 2, 4, 6], 3], ["dim7", "Diminished 7", "horror film", [0, 3, 6, 9], [0, 2, 4, 6], 1],
        ["aug", "Augmented", "eerie, floating", [0, 4, 8], [0, 2, 4], 0]]],
];
const COMMON_CHORD = 20;
export const isCommon = (c) => c[5] >= COMMON_CHORD;
const ALL = CHORDS.flatMap(([, list]) => list);
// Others that fitting to a scale can make: only named.
const NAMED = [["", "Ninth", "", [0, 4, 7, 10, 14]], ["", "Major 6", "", [0, 4, 7, 9]], ["", "Minor 7 flat 9", "", [0, 3, 7, 10, 13]], ["", "Half-diminished flat 9", "", [0, 3, 6, 10, 13]]];
export const chordOf = (id) => ALL.find((c) => c[0] === id) || null;

// The chord a key plays and a press in the piano roll puts in, kept in this browser. `fit`: kept to a scale, where there is one.
export const chord = {id: null, spread: "close", turn: "0", fit: true};
try {
    const {spread, turn, fit, chord: id} = JSON.parse(localStorage.getItem("studio.keys")) || {}; // (where the keyboard's own was, before there was one for both)
    for (const [k, v] of Object.entries({id, spread, turn, fit, ...JSON.parse(localStorage.getItem("studio.chord"))})) if (k in chord && v !== undefined) chord[k] = v;
} catch (e) { /* as it comes */ }
if (!chordOf(chord.id)) chord.id = null;
const told = new Set();
export function onChord(fn) { told.add(fn); return () => told.delete(fn); }
export function tellChord() { for (const fn of [...told]) fn(); }
export function pickChord(change) {
    Object.assign(chord, change);
    try { localStorage.setItem("studio.chord", JSON.stringify(chord)); } catch (e) { /* not kept */ }
    tellChord();
}
// What the button that opens the panel says.
export function showPicked(b) { b.textContent = chord.id ? `Chord: ${chordOf(chord.id)[1]}` : "Chord…"; b.classList.toggle("on", !!chord.id); }

export const SPREADS = [["close", "Close", "The notes next to each other"], ["open", "Open", "The second note an octave up"], ["wide", "Wide", "All but the bottom note an octave up: clearer low down"]];
export const TURNS = [["0", "Not turned", "The chord's own first note at the bottom"], ["1", "Turned once", "The same chord with its second note at the bottom: the first goes to the top"], ["2", "Turned twice", "The same chord with its third note at the bottom (a chord of two notes is back as it was)"]];

// The keys of a chord from its bottom one. `scale` ({root, steps}) keeps it in a scale; a key off the scale takes the shape as it is.
// `turn`: which of the chord's notes the key pressed is, 0 to 2; those below it go up an octave.
export function chordKeys(id, key, spread = "close", scale = null, turn = 0) {
    const c = chordOf(id);
    if (!c) return [key];
    const t = (+turn || 0) % c[3].length, turned = (list, round) => list.map((s) => s - list[t] + (s < list[t] ? round : 0));
    let up = turned(c[3], 12);
    const at = scale ? scale.steps.indexOf(pitchClass(key - scale.root)) : -1;
    if (at >= 0 && scale.steps.length === 7 && c[4]) up = turned(c[4], 7).map((s) => scale.steps[(at + s) % 7] + 12 * Math.floor((at + s) / 7) - scale.steps[at]);
    // A scale of fewer or more notes has no thirds to count in: each note goes to the nearest key of the scale.
    else if (at >= 0) up = up.map((s) => [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6].map((d) => s + d).find((x) => scale.steps.includes(pitchClass(key + x - scale.root))));
    up = [...new Set(up)].sort((a, b) => a - b).map((s, i) => s + ((spread === "open" && i === 1 && up.length > 2) || (spread === "wide" && i) ? 12 : 0));
    return [...new Set(up)].map((s) => key + s).filter((k) => k <= 127).sort((a, b) => a - b);
}

// What some keys are called: "A minor 7", counted from the lowest if that is a chord, else from another of them, as a chord
// turned over: "A minor, C at the bottom". Null for no chord known here.
export function chordName(keys) {
    const low = Math.min(...keys), set = (list) => [...new Set(list.map((s) => pitchClass(s)))].sort((a, b) => a - b).join(), known = [...ALL, ...NAMED];
    const from = (root) => { const mine = set(keys.map((k) => k - root)); return known.find((x) => set(x[3]) === mine); };
    const own = from(low);
    if (own) return `${NAMES[pitchClass(low)]} ${own[1].toLowerCase()}`;
    const found = keys.map((k) => [k, from(k)]).filter(([, c]) => c).sort((a, b) => known.indexOf(a[1]) - known.indexOf(b[1]))[0];
    return found ? `${NAMES[pitchClass(found[0])]} ${found[1][1].toLowerCase()}, ${NAMES[pitchClass(low)]} at the bottom` : null;
}

export const scaleOf = (view) => { const s = SCALES.find(([k]) => k === view.keys); return s ? {root: view.root ?? 0, steps: s[2], name: `${NAMES[view.root ?? 0]} ${s[1].toLowerCase()}`} : null; };

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

// The panel. `now()` is {scale (the name of the one they are kept to, or null), selected (how many chords or notes a pick changes)};
// `set(change)` is called with what was pressed, and the panel stays open so that several can be tried.
export function showChords(anchor, {now, set, above = false}) {
    const box = el("div", "pattern-finder chord-panel"), head = el("div", "pf-head"), rows = el("div", "chord-opts"), list = el("div", "pf-list"), foot = el("div", "pf-foot dim");
    head.append(el("b", "", "Chords"), el("span", "pf-for"));
    const row = (label, items) => {
        const r = el("div", "pf-kinds");
        r.append(el("span", "dim", label), ...items.map(([key, value, name, title]) => { const b = el("button", "small", name); b.type = "button"; b.title = title; b.dataset.key = key; b.dataset.value = value; b.addEventListener("click", () => { set({[key]: key === "fit" ? value === "yes" : value}); draw(); }); return b; }));
        rows.append(r);
    };
    row("Each press gives", [["fit", "no", "The same shape", "Exactly the chord picked, wherever you press: one shape slid about is the classic stab"], ["fit", "yes", "What fits the scale", "The version of the chord that stays in the scale chosen in the piano roll, or in the keyboard's settings"]]);
    row("Notes", SPREADS.map(([k, name, title]) => ["spread", k, name, title]));
    row("Turned over", TURNS.map(([k, name, title]) => ["turn", k, name, title]));
    const item = (id, name, feel, c) => { const b = el("button", "pf-item"); b.type = "button"; b.dataset.id = id; b.append(el("span", "chord-n", name), el("span", "chord-f", feel)); if (c) {  if (isCommon(c)) { b.classList.add("common"); b.append(el("span", "chord-c", "common")); } } b.addEventListener("click", () => { set({id: id || null}); draw(); }); return b; };
    list.append(item("", "One note", "no chord"));
    for (const [group, chords] of CHORDS) list.append(el("div", "pf-group", group), ...chords.map((c) => item(c[0], c[1], c[2], c)));
    const draw = () => {
        if (told.has(draw) && !box.isConnected) { told.delete(draw); return; }
        const n = {...chord, ...now()};
        box.querySelectorAll("[data-id]").forEach((b) => b.classList.toggle("on", b.dataset.id === (n.id || "")));
        box.querySelectorAll("[data-key]").forEach((b) => { b.classList.toggle("on", b.dataset.key === "fit" ? (b.dataset.value === "yes") === (n.fit && !!n.scale) : b.dataset.value === String(n[b.dataset.key])); b.disabled = b.dataset.key === "fit" && b.dataset.value === "yes" && !n.scale; });
        head.lastChild.textContent = n.selected ? "A pick changes what is selected" : "";
        foot.textContent = `${n.fit && n.scale ? `Kept to ${n.scale}. ` : ""}Each key plays it, and a press in the piano roll puts it in.${n.scale ? "" : " For chords that fit together, choose a scale first, in the piano roll or in the keyboard's settings (⚙)."}`;
    };
    box.append(head, rows, list, foot);
    draw();
    openPanel(box, anchor, above);
    told.add(draw);
}
