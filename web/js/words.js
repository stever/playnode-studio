// words.js — what a voice that speaks says: a sound whose synth has a control `say`. The words are a
// part of their own, laid on the Words lane under its piano roll (editor.js), and the notes above are the pitches they
// are spoken at, as with a vocoder: every note sounding while a word lasts says that word, whether or not it starts with
// it. A note with no word under it is silent (but see `whole`); a word with no note is spoken at the last pitch before it.
//
// A word is kept among its channel's notes, so that whatever is done to a clip is done to its words too:
//   [beat, "word", stem, {say, by}, length in beats, null, {w: as written, p: its phonemes, guess: true if guessed}]
// `say` is its sounds as the synth takes them (20 numbers) and `by` the synth that speaks it where there is no note;
// both are worked out here at every edit (main.js, commit). `says` is the instrument's card (/api/says).
// Only data in and out, no page.
export const WORD = "word";
const MOST = 20, LEAST = 1 / 16;   // the shortest overlap of a word and a note that is played, in beats
export const speaks = (piece, def) => (piece.defaults[def] || {}).say !== undefined;
export const q = (beat) => Math.round(beat * 48) / 48;
export const isWord = (n) => n[1] === WORD;
export const endOf = (n) => n[0] + (n[4] ?? 0.5);

// Which note says which word, from when to when: [{word, note, from, to, ghost}]. A `ghost` is a word with no note.
export function joins(words, notes) {
    const out = [];
    for (const w of words) {
        const some = [], a = w[0], b = endOf(w);
        for (const n of notes) {
            const from = Math.max(a, n[0]), to = Math.min(b, endOf(n));
            if (to - from >= Math.min(LEAST, (b - a) / 2, (endOf(n) - n[0]) / 2) && to > from) some.push({word: w, note: n, from, to});
        }
        if (!some.length) {
            const last = Math.max(...notes.filter((n) => n[0] < a).map((n) => q(n[0]))), chord = notes.filter((n) => n[0] < a && q(n[0]) === last);
            for (const n of chord.length ? chord : [null]) some.push({word: w, note: n, from: a, to: b, ghost: true});
        }
        out.push(...some);
    }
    return out;
}

// One of them as a note the synth can play. `beat` is seconds a beat.
// (`piece`: for one word heard by itself, which a voice of `melts` is given in its own form.)
export function spoken(j, beat, piece = null) {
    const w = j.word, n = j.note, args = n ? {...n[3]} : {freq: 110, amp: 1};
    if (j.ghost) delete args.slideFrom;
    Object.assign(args, {say: w[3].say, noteLen: (endOf(w) - w[0]) * beat, wordAt: (j.from - w[0]) * beat, noteAt: j.ghost ? 0 : (j.from - n[0]) * beat});
    if (piece && melts(piece, n ? n[1] : w[3].by)) args.say = filled(welded(w[3].say));
    return [j.from, n ? n[1] : w[3].by, w[2], args, j.to - j.from, n ? n[5] : null];
}

// A synth that plays more than the words (a control `sayPart`) sounds without any
// too: a note that is one word from end to end is one note of it, and any other is one for each word and one for the rest.
const whole = (piece, def) => (piece.defaults[def] || {}).sayPart !== undefined;
const same = (j) => Math.abs(j.from - j.note[0]) < 1e-6 && Math.abs(j.to - endOf(j.note)) < 1e-6;
// A voice whose words run into each other (a control `sayPrev`). A word's first consonants are sung ahead of its place, so that
// its vowel is on the beat: out of the end of the word before where that touches it (never more than 0.45 of it), or out of the silence before, but not
// from before the section. Each is told the sound on either side of it, and slides from the note before.
const PART = new Set([12, 14, 16, 18, 20, 38, 39, 41, 42, 44, 45, 47, 49, 51, 53, 55]), SILENCE = 56060; // The rows that are the rest of the sound before them.
export const melts = (piece, def) => (piece.defaults[def] || {}).sayPrev !== undefined;
export function welded(say) {
    const out = [], row = (c) => Math.floor(c / 1000);
    for (const c of say) { if (c < 0) break; if (PART.has(row(c)) && out.length) out[out.length - 1] += c % 1000; else out.push(c); }
    for (let i = 0; i + 2 < out.length; i++) if (row(out[i]) === 62 && row(out[i + 1]) === 63 && row(out[i + 2]) === 62) out.splice(i, 3, 63000 + out[i] % 1000 + out[i + 1] % 1000 + out[i + 2] % 1000);
    // HH and W together are the breathed wh (WH, which the other voices say as those two).
    for (let i = 0; i + 1 < out.length; i++) if (row(out[i]) === 36 && row(out[i + 1]) === 21) out.splice(i, 2, 70000 + out[i] % 1000 + out[i + 1] % 1000);
    return out;
}
function placed(words, beat) {
    const list = [...words].sort((a, b) => a[0] - b[0]), by = new Map();
    list.forEach((w, i) => {
        const before = list[i - 1], codes = welded(w[3].say), open = codes.findIndex((c) => c < 21000 || (c >= 57000 && c < 62000)), touch = !!before && w[0] - endOf(before) < 1 / 32;
        const lead = Math.min(open > 0 ? codes.slice(0, open).reduce((a, c) => a + c % 1000, 0) / 1000 / beat : 0, touch ? 0.45 * (endOf(before) - before[0]) : Math.max(0, w[0] - (before ? endOf(before) : 0)));
        by.set(w, {codes, start: w[0] - lead, end: endOf(w), prev: SILENCE, next: SILENCE});
        if (touch) { const b = by.get(before); b.end = w[0] - lead; b.next = codes[0] ?? SILENCE; by.get(w).prev = b.codes[b.codes.length - 1] ?? SILENCE; }
    });
    return by;
}
function melted(j, s, list, by, beat) {
    const p = by.get(j.word), near = (a, b) => Math.abs(a - b) < 1e-6, from = near(j.from, j.word[0]) ? p.start : j.from, to = near(j.to, endOf(j.word)) ? p.end : j.to;
    if (to - from < 0.01) return null;
    const args = {...s[3], say: filled(p.codes), noteLen: (p.end - p.start) * beat, wordAt: (from - p.start) * beat, noteAt: j.ghost ? 0 : Math.max(0, from - j.note[0]) * beat, sayPrev: p.prev, sayNext: p.next};
    const was = list.filter((k) => k !== j && !k.ghost && near(k.to, j.from));
    if (!j.ghost && args.slideFrom === undefined && was.length === 1 && list.filter((k) => near(k.from, j.from)).length === 1) args.slideFrom = was[0].note[3].freq;
    return [from, s[1], s[2], args, to - from, s[5]];
}
// A section's notes with its words said: what is played. A note that carries its own `say` (written in code, or before
// the words had a lane) is played as it is.
export function sung(piece, notes) {
    const mine = (n) => !isWord(n) && speaks(piece, n[1]) && !n[3].say;
    if (!notes.some((n) => isWord(n) || mine(n))) return notes;
    const out = notes.filter((n) => !isWord(n) && !mine(n)), once = new Set();
    for (const stem of new Set(notes.filter(isWord).map((n) => n[2]))) {
        const words = notes.filter((n) => isWord(n) && n[2] === stem && n[3].say);
        const all = joins(words, notes.filter((n) => n[2] === stem && mine(n))), by = all.some((j) => melts(piece, j.note ? j.note[1] : j.word[3].by)) ? placed(words, piece.beat) : null;
        for (const j of all) if (!j.ghost || j.word[3].by) {
            const s = spoken(j, piece.beat);
            if (by && melts(piece, s[1])) { const m = melted(j, s, all, by, piece.beat); if (m) out.push(m); continue; }
            const more = whole(piece, s[1]) && (j.ghost || !same(j));
            if (more) s[3].sayPart = 1; else if (whole(piece, s[1])) once.add(j.note);
            out.push(s);
        }
    }
    // What such a synth plays besides the words goes on under them, for the note's own length.
    for (const n of notes) if (mine(n) && whole(piece, n[1]) && !once.has(n)) out.push([n[0], n[1], n[2], {...n[3], sayPart: 2}, ...n.slice(4)]);
    return out.sort((a, b) => a[0] - b[0]);
}

const filled = (list) => [...list, ...Array(MOST).fill(-1)].slice(0, MOST);

// At every edit: no two words of a channel at once (the earlier gives way), and each word's `say` and `by`.
export function sayWords(piece, studio, says) {
    if (!piece || !says) return;
    const all = (studio.sections || []).flatMap((e) => e.notes || []), by = new Map();
    for (const n of all) if (isWord(n) && !by.has(n[2])) {
        const plays = [...new Set(all.filter((x) => x[2] === n[2] && !isWord(x)).map((x) => x[1]))], own = piece.sounds.filter((s) => s.stem === n[2]).map((s) => s.def);
        by.set(n[2], (plays.length ? plays : own).find((d) => speaks(piece, d)));
    }
    for (const entry of studio.sections || []) {
        if (!(entry.notes || []).some(isWord)) continue;
        const gone = new Set();
        for (const stem of new Set(entry.notes.filter(isWord).map((n) => n[2]))) {
            const words = entry.notes.filter((n) => isWord(n) && n[2] === stem).sort((a, b) => a[0] - b[0]);
            words.forEach((w, i) => {
                const next = words[i + 1];
                if (next && endOf(w) > next[0]) w[4] = next[0] - w[0];
                if (w[4] < 0.02) { gone.add(w); return; }
                w[3] = {say: filled(w[6].p.split(" ").flatMap((p) => says.says[p] || []))};
                if (by.get(stem)) w[3].by = by.get(stem);
            });
        }
        if (gone.size) entry.notes = entry.notes.filter((n) => !gone.has(n));
    }
}

// Before the lane a word was kept on each note that said it, and "-" held it on through the next: made into
// words of the lane. Changes `studio`; nothing where there are none.
export function toWords(studio) {
    for (const entry of studio.sections || []) {
        const old = (entry.notes || []).filter((n) => n[6] && !isWord(n));
        if (!old.length) continue;
        const made = [];
        for (const stem of new Set(old.map((n) => n[2]))) {
            const at = new Map();
            for (const n of old) if (n[2] === stem) { const b = q(n[0]); if (!at.has(b)) at.set(b, []); at.get(b).push(n); }
            let last = null;
            for (const b of [...at.keys()].sort((x, y) => x - y)) {
                const list = at.get(b), start = Math.min(...list.map((n) => n[0])), end = Math.max(...list.map(endOf)), word = list[0][6];
                if (last && endOf(last) > start) last[4] = start - last[0];
                if (word.w === "-" && last) { last[4] = end - last[0]; continue; }
                last = [start, WORD, stem, list[0][3].say ? {say: list[0][3].say, by: list[0][1]} : {}, end - start, null, word.w === "-" ? {w: "ah", p: "AA"} : {...word}];
                made.push(last);
            }
            // Every note of the channel, those that had no word of their own too: the word is the column's now.
            for (const n of entry.notes) if (n[2] === stem) { delete n[3].say; n.length = Math.min(n.length, 6); }
        }
        entry.notes = [...entry.notes, ...made].sort((a, b) => a[0] - b[0]);
    }
}
