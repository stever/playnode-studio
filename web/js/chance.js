// chance.js — notes that are only sometimes played: a note's value `chance`, from 0 to 1 (always, where it has none). It is
// kept among the note's values but is not a control of the synth, and is taken off before the note is sent.
// Whether one plays is worked out from where it is (its section's id, its step, its sound) and studio.json's "dice", a
// number: so a section sounds the same each time it is played. Another number is another roll.
// What a sound plays at one step has one throw, so that a chord with one chance is played whole or not at all.
// Only data in and out, no page.
export const chanceOf = (n) => typeof n[3].chance === "number" ? n[3].chance : 1;
export function thrown(text) {
    let h = 1;
    const M = 16777213; // Small enough that a square is exact in both languages. Without the squares, steps side by side fall alike.
    for (let i = 0; i < text.length; i++) h = (h * 48271 + text.charCodeAt(i)) % M;
    for (let i = 0; i < 4; i++) h = (h * h + 7) % M;
    return h / M;
}
export const plays = (n, id, dice) => chanceOf(n) >= 1 || thrown(`${dice || 0}|${id ?? ""}|${Math.floor(n[0] * 48 + 0.5)}|${n[1]}|${n[2]}`) < chanceOf(n);
export const chanced = (notes, id, dice) => notes.some((n) => chanceOf(n) < 1) ? notes.filter((n) => plays(n, id, dice)) : notes;
