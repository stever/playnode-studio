// scales.js — which keys the piano roll shows (editor.js): all of them, the octaves that have notes or a single one,
// and in those every key, the keys that are used, or a scale's. A scale is its semitones above the root.
export const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
// The last number is how common the scale is in electro, by a count of 164 records.
export const SCALES = [
    ["major", "Major", [0, 2, 4, 5, 7, 9, 11], 6], ["minor", "Minor", [0, 2, 3, 5, 7, 8, 10], 14],
    ["minor2s", "Minor, both 2nds", [0, 1, 2, 3, 5, 7, 8, 10], 15],
    ["harmonic", "Harmonic minor", [0, 2, 3, 5, 7, 8, 11], 2], ["melodic", "Melodic minor", [0, 2, 3, 5, 7, 9, 11], 0],
    ["dorian", "Dorian", [0, 2, 3, 5, 7, 9, 10], 13], ["phrygian", "Phrygian", [0, 1, 3, 5, 7, 8, 10], 12],
    ["phrygian5s", "Phrygian, both 5ths", [0, 1, 3, 5, 6, 7, 8, 10], 12], ["phrygian3s", "Phrygian, both 3rds", [0, 1, 3, 4, 5, 7, 8, 10], 10],
    ["phrygianno4", "Phrygian without its 4th", [0, 1, 3, 7, 8, 10], 7],
    ["phrygiandom", "Phrygian dominant", [0, 1, 4, 5, 7, 8, 10], 1], ["lydian", "Lydian", [0, 2, 4, 6, 7, 9, 11], 6],
    ["mixolydian", "Mixolydian", [0, 2, 4, 5, 7, 9, 10], 1], ["locrian", "Locrian", [0, 1, 3, 5, 6, 8, 10], 5],
    ["locrianno6", "Locrian without its 6th", [0, 1, 3, 5, 6, 10], 8], ["threenote", "Three-note bass", [0, 1, 10], 14],
    ["minorpent", "Minor pentatonic", [0, 3, 5, 7, 10], 1], ["majorpent", "Major pentatonic", [0, 2, 4, 7, 9], 0],
    ["insen", "Insen", [0, 1, 5, 7, 10], 1], ["hirajoshi", "Hirajoshi", [0, 2, 3, 7, 8], 1], ["pelog", "Pelog", [0, 1, 3, 7, 8], 1],
    ["blues", "Blues", [0, 3, 5, 6, 7, 10], 2], ["wholetone", "Whole tone", [0, 2, 4, 6, 8, 10], 0],
    ["diminished", "Diminished", [0, 2, 3, 5, 6, 8, 9, 11], 1],
];
// The scales for a list to pick from: those common in electro first, the most used at the top, then the rest.
export const COMMON_SCALE = 7;
export function scaleGroups() {
    const common = SCALES.filter((s) => s[3] >= COMMON_SCALE).sort((a, b) => b[3] - a[3]), rest = SCALES.filter((s) => s[3] < COMMON_SCALE);
    return [["Scales common in electro", common], ["Other scales", rest]].map(([label, list]) => { const g = document.createElement("optgroup"); g.label = label; g.append(...list.map(([id, name]) => new Option(name, id))); return g; });
}
export const octaveOf = (m) => Math.floor(m / 12) - 1; // C0 is MIDI 12
export const pitchClass = (m) => ((m % 12) + 12) % 12;

// The keys from the top down. `octaves`: "all", "used" or a number; `keys`: "all", "used" or a scale's name, from `root`;
// `used`: the keys that have notes. `off`: keys not in the scale that are shown because notes are on them.
export function shownKeys({octaves, keys, root}, used, lo, hi) {
    const with_ = new Set([...used].map(octaveOf)), scale = SCALES.find(([k]) => k === keys), off = new Set();
    const inOctave = (m) => octaves === "all" || (octaves === "used" ? !with_.size || with_.has(octaveOf(m)) : octaveOf(m) === octaves);
    const range = [];
    for (let m = hi; m >= lo; m--) if (inOctave(m)) range.push(m);
    let list = range;
    if (scale) list = range.filter((m) => { const is = scale[2].includes(pitchClass(m - root)); if (!is && used.has(m)) off.add(m); return is || used.has(m); });
    else if (keys === "used") list = range.filter((m) => used.has(m));
    if (!list.length) list = range; // Nothing used here yet: every key, so that a note can be put in.
    return {keys: list, off, scale: !!scale};
}
