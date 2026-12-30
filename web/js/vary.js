// vary.js — new lines made out of the one that is there: the "Vary" panel of the notes editor (editor.js).
// A line is what a sound plays in one round of its loop: `steps` sixteenths and `notes`, {at, len, key, src, free}: the
// place and the length in sixteenths, the MIDI key (null for a drum or a chord told no other way), `src` the index of the
// note it takes its loudness and settings from, and whether it may change (`may`: apart from what Keep holds). Every tool answers a new list from the line
// and never from its own last answer, so trying one after another does not wander off; "Build on this" moves the start.
// Chance comes from a seed, so an answer can be made again with other settings.
import {SCALES, NAMES, pitchClass, scaleGroups} from "./scales.js";
import {openPanel, closePanel} from "./openpanel.js";
import {loopName} from "./clips.js";

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
export function random(seed) { // mulberry32
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pickOf = (r, list) => list[Math.floor(r() * list.length)];
function weighted(r, list, weight) {
    const w = list.map(weight);
    let x = r() * w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < list.length; i++) if ((x -= w[i]) < 0) return list[i];
    return list[list.length - 1];
}
function shuffled(r, list) { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const some = (r, list, amount, least = 1) => shuffled(r, list).slice(0, Math.min(list.length, Math.max(least, Math.round(list.length * amount))));

// The rungs of a ladder besides the scale's own: semitones up from the note it starts on, round an octave.
export const RUNGS = [["scale", "The scale's notes"], ["semitones", "Semitones", [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]], ["tones", "Whole tones", [0, 2, 4, 6, 8, 10]],
    ["thirds", "Minor thirds", [0, 3, 6, 9]], ["minor", "Minor chord", [0, 3, 7]], ["major", "Major chord", [0, 4, 7]], ["fifths", "Fifths and octaves", [0, 7]], ["octaves", "Octaves", [0]]];

// The key a line is at home on: the one played most, the lower of two.
export function homeOf(notes) {
    const count = new Map();
    for (const n of notes) if (n.key !== null) count.set(n.key, (count.get(n.key) || 0) + 1);
    return [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? null;
}
function keysOf(line, o) {
    // The keys that may be used, over the line's own range and at least an octave, and home among them.
    const own = line.notes.map((n) => n.key).filter((k) => k !== null), classes = new Set(own.map(pitchClass)), scale = SCALES.find(([k]) => k === o.scale);
    const ok = (m) => o.scale === "all" || (scale ? scale[2].includes(pitchClass(m - o.root)) : classes.has(pitchClass(m)));
    const nearest = (m) => { for (let d = 0; d < 12; d++) { if (ok(m - d)) return m - d; if (ok(m + d)) return m + d; } return m; };
    const most = homeOf(line.notes);
    let home = most;
    if (scale) { const d = pitchClass(o.root - most); home = d <= 6 ? most + d : most + d - 12; }
    let lo = Math.min(...own, home), hi = Math.max(...own, home);
    if (hi - lo < 12) hi = lo + 12;
    const list = (a, b) => { const l = []; for (let m = a; m <= b; m++) if (ok(m)) l.push(m); return l; };
    return {ok, nearest, home, lo, hi, list, own};
}
const step = (n) => Math.floor(n.at + 1e-6);
// The steps that no note which must stay is on.
const openSteps = (line) => { const held = new Set(line.notes.filter((n) => !n.free).map(step)); return Array.from({length: line.steps}, (_, i) => i).filter((i) => !held.has(i)); };
const rekey = (line, keys) => { const free = line.notes.filter((n) => n.free && n.key !== null), to = new Map(free.map((n, i) => [n, keys[i]])); return line.notes.map((n) => to.has(n) ? {...n, key: to.get(n)} : {...n}); };
const freeKeys = (line) => line.notes.filter((n) => n.free && n.key !== null).map((n) => n.key);

function similar(line, o, r) {
    const k = keysOf(line, o), all = line.notes.filter((n) => n.key !== null), next = new Map();
    all.forEach((n, i) => { const b = all[(i + 1) % all.length].key; if (!next.has(n.key)) next.set(n.key, []); next.get(n.key).push(b); });
    const change = new Set(some(r, all.filter((n) => n.free), o.amount)), range = o.scale === "line" ? [] : k.list(k.lo, k.hi);
    let before = all.length ? all[all.length - 1].key : null;
    return line.notes.map((n) => {
        if (n.key === null) return {...n};
        let key = n.key;
        if (change.has(n)) {
            // Another key than its own: one that follows the note before somewhere in the line, or any of the line's.
            const from = [...(next.get(before) || []), ...(next.get(before) || []), ...all.map((x) => x.key)].filter((x) => x !== n.key);
            if (from.length) key = pickOf(r, from);
            if (range.length > 1 && (!from.length || r() < 0.4 || !k.ok(key))) key = weighted(r, range.filter((m) => m !== n.key), (m) => 1 / (1 + Math.abs(m - key)));
        }
        before = key;
        return {...n, key};
    });
}
function move(line, o, r) {
    const open = openSteps(line), taken = new Set(line.notes.map(step)), hits = [...new Set(line.notes.filter((n) => n.free).map(step))].filter((s) => open.includes(s)), to = new Map();
    for (const s of some(r, hits, o.amount)) {
        const empty = open.filter((x) => !taken.has(x));
        if (!empty.length) break;
        const away = (x) => { const d = Math.abs(x - s); return Math.min(d, line.steps - d); };
        const t = weighted(r, empty, (x) => 1 / away(x) ** 2);
        taken.delete(s); taken.add(t); to.set(s, t);
    }
    return line.notes.map((n) => n.free && to.has(step(n)) ? {...n, at: n.at - step(n) + to.get(step(n))} : {...n});
}
function ladder(line, o) {
    const k = keysOf(line, o), rungs = RUNGS.find(([x]) => x === o.rungs), top = k.home + 12 * o.height;
    let list = rungs[2] ? Array.from({length: 12 * o.height + 1}, (_, i) => k.home + i).filter((m) => rungs[2].includes((m - k.home) % 12)) : k.list(k.home, top);
    if (!list.length) list = [k.home];
    // On the places there are, or on every second or every sixteenth, each new note after the nearest one there.
    let notes = line.notes.map((n) => ({...n}));
    if (o.on !== "places") {
        const every = o.on === "eighths" ? 2 : 1, near = line.notes.filter((n) => n.key !== null);
        notes = notes.filter((n) => !n.free);
        for (const s of openSteps(line)) if (s % every === 0) {
            const t = near.reduce((a, b) => Math.abs(b.at - s) < Math.abs(a.at - s) ? b : a);
            notes.push({...t, at: s, len: t.len === null ? null : Math.min(t.len, every), free: true, may: true});
        }
        notes.sort((a, b) => a.at - b.at);
    }
    const round = o.again || line.steps, runs = new Map();
    for (const n of notes) if (n.free && n.key !== null) { const g = Math.floor(n.at / round + 1e-6); if (!runs.has(g)) runs.set(g, []); runs.get(g).push(n); }
    for (const run of runs.values()) {
        const places = [...new Set(run.map((n) => n.at))], turns = o.way === "updown" || o.way === "downup";
        const high = Math.min(list.length, turns ? Math.floor(places.length / 2) + 1 : places.length), wave = Math.max(1, 2 * (high - 1));
        for (const n of run) {
            const i = places.indexOf(n.at), up = turns ? (i % wave < high ? i % wave : wave - i % wave) : i % high;
            n.key = list[o.way === "up" || o.way === "updown" ? up : high - 1 - up];
        }
    }
    return notes;
}

// [id, name, what it does, needs a pitch, uses: "amount" (the slider), "count" (each press goes one further), "ladder"]
export const TOOLS = [
    ["Start here", [
        ["variation", "Variation", "A close relative: some notes take other pitches of the line, and a few hits move", false, "amount"]]],
    ["Same rhythm, same notes", [
        ["shuffle", "Shuffle", "The line's own pitches dealt out again over its places", true, "amount"],
        ["turn", "Turn", "Every pitch goes to the next place; press again to go one further", true, "count"],
        ["backwards", "Backwards", "The pitches in reverse over the same places", true]]],
    ["Same rhythm, new notes", [
        ["similar", "Similar", "Other pitches that move the way the line does", true, "amount"],
        ["shape", "Same shape", "Rises and falls where the line does, by other steps; repeated notes stay repeated", true],
        ["walk", "New line", "A new line in the scale: mostly small steps, coming home often", true, "amount"],
        ["mirror", "Upside down", "What rose now falls, about the line's home note", true],
        ["fit", "Fit to scale", "Each note goes to the nearest one in the scale", true]]],
    ["Ladder", [
        ["ladder", "Ladder", "Climbs or falls a rung on every note", true, "ladder"]]],
    ["New rhythm, same notes", [
        ["move", "Move hits", "Some hits go to empty places, mostly near by", false, "amount"],
        ["slide", "Slide along", "The whole line a sixteenth later, round the loop; press again to go one further", false, "count"],
        ["fewer", "Fewer", "Some hits taken out", false, "amount"],
        ["more", "More", "Hits put in empty places, with pitches of the line", false, "amount"]]],
];
export const toolOf = (id) => TOOLS.flatMap(([, l]) => l).find((t) => t[0] === id);

// `o`: {amount 0-1, scale "line", "all" or a scale's name, root, count, rungs, way, height (octaves), again (sixteenths, 0
// for the whole loop), on}; `r` a source of chance.
export function vary(id, line, o, r) {
    const pitched = freeKeys(line).length > 0, keys = freeKeys(line);
    if (toolOf(id)[3] && !pitched) return line.notes.map((n) => ({...n}));
    let out;
    if (id === "variation") out = move({...line, notes: pitched ? similar(line, o, r) : line.notes}, {...o, amount: o.amount / (pitched ? 2.5 : 1)}, r);
    else if (id === "shuffle") {
        const at = some(r, keys.map((_, i) => i), o.amount, 2), mixed = shuffled(r, at), now = [...keys];
        at.forEach((a, i) => { now[a] = keys[mixed[i]]; });
        out = rekey(line, now);
    } else if (id === "turn") out = rekey(line, keys.map((_, i) => keys[(i - o.count % keys.length + keys.length) % keys.length]));
    else if (id === "backwards") out = rekey(line, [...keys].reverse());
    else if (id === "similar") out = similar(line, o, r);
    else if (id === "shape") {
        const k = keysOf(line, o), used = [...new Set(k.own)].sort((a, b) => a - b), most = homeOf(line.notes), to = new Map([[most, k.home]]);
        // Those below home from below it and those above from above, in order; home itself stays.
        const side = (list, near, far) => { const n = list.length; let from = near(0); for (let more = 1; from.length < n && more < 4; more++) from = near(more); const got = shuffled(r, from).slice(0, n).sort((a, b) => a - b); list.forEach((x, i) => to.set(x, got[i] ?? x)); };
        side(used.filter((x) => x < most), (more) => k.list(Math.min(k.lo, k.home - 7) - 12 * more, k.home - 1));
        side(used.filter((x) => x > most), (more) => k.list(k.home + 1, Math.max(k.hi, k.home + 7) + 12 * more));
        out = rekey(line, keys.map((x) => to.get(x)));
    } else if (id === "walk") {
        const k = keysOf(line, o), list = k.list(k.lo, k.hi), change = new Set(some(r, line.notes.filter((n) => n.free && n.key !== null), o.amount));
        let now = k.home;
        out = line.notes.map((n, i) => {
            if (n.key === null) return {...n};
            if (!change.has(n)) { now = n.key; return {...n}; }
            const here = list.reduce((a, b, j) => Math.abs(b - now) < Math.abs(list[a] - now) ? j : a, 0);
            now = i === 0 || r() < 0.3 ? k.home : list[weighted(r, list.map((_, j) => j), (j) => j === here ? 0.25 : 1 / Math.abs(j - here) ** 1.6)];
            return {...n, key: now};
        });
    } else if (id === "mirror") { const k = keysOf(line, o), most = homeOf(line.notes); out = rekey(line, keys.map((x) => k.nearest(2 * most - x))); }
    else if (id === "fit") { const k = keysOf(line, o); out = rekey(line, keys.map(k.nearest)); }
    else if (id === "ladder") out = ladder(line, o);
    else if (id === "move") out = move(line, o, r);
    else if (id === "slide") {
        const open = openSteps(line);
        out = line.notes.map((n) => { const i = n.free ? open.indexOf(step(n)) : -1; return i < 0 ? {...n} : {...n, at: n.at - step(n) + open[(i + o.count) % open.length]}; });
    } else if (id === "fewer") {
        const gone = new Set(some(r, line.notes.filter((n) => n.free), o.amount * 0.8));
        out = line.notes.filter((n) => !gone.has(n)).map((n) => ({...n}));
        if (!out.length && line.notes.length) out = [{...line.notes[0]}];
    } else if (id === "more") {
        const taken = new Set(line.notes.map(step)), empty = Array.from({length: line.steps}, (_, i) => i).filter((s) => !taken.has(s)), own = line.notes.map((n) => n.key).filter((k) => k !== null);
        out = line.notes.map((n) => ({...n}));
        if (line.notes.length) for (const s of shuffled(r, empty).slice(0, Math.max(1, Math.round(line.notes.length * o.amount)))) {
            const t = [...line.notes].reverse().find((n) => n.at < s) || line.notes[line.notes.length - 1];
            out.push({...t, at: s, may: true, key: t.key === null || !own.length ? t.key : pickOf(r, own)});
        }
    }
    return trimmed(line, out.sort((a, b) => a.at - b.at));
}
// Notes that were one after another stay so: none is held over the next one if none was before. The last may sound on
// over the end of the loop only as far as the first.
function trimmed(line, notes) {
    const over = (list) => list.some((n, i) => { const next = list.slice(i + 1).find((x) => x.at > n.at + 1e-6); return n.len !== null && next && n.at + n.len > next.at + 0.02; });
    if (over(line.notes)) return notes;
    return notes.map((n, i) => {
        if (n.len === null) return n;
        const next = notes.slice(i + 1).find((x) => x.at > n.at + 1e-6), end = next ? next.at : line.steps + Math.min(notes[0].at, line.steps);
        return n.at + n.len > end ? {...n, len: Math.max(0.25, end - n.at)} : n;
    });
}
export const signature = (notes) => notes.map((n) => `${n.at.toFixed(2)}:${n.key}`).join(" ");

// ---- the panel ----
// showVary(anchor, {title, pitched, chosen, bars, length, lines(bars, keep), write(lists or null, bars, label), read(), loop(), scale, root, play()}):
// `lines` answers the line of each clip chosen as it was when this was opened, `write` puts an answer for each in the
// track (null: exactly as it was), and `read` what is there now, as text, to notice an undo or an edit by hand;
// `loop` is how many bars it is before it repeats.
const WAYS = [["up", "Up"], ["down", "Down"], ["updown", "Up and down"], ["downup", "Down and up"]];
const AGAIN = [[8, "Half a bar"], [12, "12 sixteenths"], [16, "A bar"], [32, "Two bars"], [0, "The whole length"]];
export function showVary(anchor, x) {
    const box = el("div", "pattern-finder vary"), head = el("div", "pf-head"), foot = el("div", "pf-foot"), shut = el("button", "small pf-close", "Close"), said = el("span", "dim");
    box.setAttribute("role", "dialog");
    head.append(el("span", "title", "Vary"), el("span", "pf-for", x.title + (x.chosen ? ` · only the ${x.chosen} selected note${x.chosen > 1 ? "s" : ""}` : "")), shut);
    const select = (options, value, title) => { const s = el("select"); for (const [v, name] of options) s.add(new Option(name, v)); s.value = value; s.title = title; return s; };
    const field = (name, ...parts) => { const l = el("label", "vary-field"); l.append(el("span", "dim", name), ...parts); return l; };

    // The settings every tool goes by.
    const amount = el("input"), much = el("span", "vary-much"), scale = select([["line", "This line's notes"], ["all", "All twelve"]], "line", "Where new notes come from");
    scale.append(...scaleGroups()); scale.value = x.scale || "line";
    const root = select(NAMES.map((n, i) => [i, n]), x.root, "The scale's root"), length = select(x.bars.map((b) => [b, loopName(b)]), x.length, "How long the line is before it repeats. Longer: its repeats may differ from each other.");
    amount.type = "range"; amount.min = 10; amount.max = 100; amount.step = 5; amount.value = 40; amount.title = "How much of the line may change";
    const keep = {}, keeps = el("span", "vary-field");
    keeps.append(el("span", "dim", "Keep"));
    for (const [k, name, title] of [["first", "First note", "The first note stays as it is"], ["beats", "On the beat", "Notes on the four beats stay as they are"], ...(x.pitched ? [["home", "Home notes", "Every note at the key played most stays as it is"]] : [])]) {
        const c = el("input"), l = el("label"); c.type = "checkbox"; l.title = title; l.append(c, name); keep[k] = c; keeps.append(l);
    }
    const set = el("div", "vary-set");
    set.append(field("Change", amount, much));
    if (x.pitched) set.append(field("Notes from", scale, root));
    set.append(field("Repeats every", length), keeps);

    const tools = el("div", "vary-tools"), rungs = select(RUNGS, "semitones", "The ladder's steps"), way = select(WAYS, "up", "Which way it goes"), again = select(AGAIN, 16, "Where it starts from the bottom again");
    const height = select([[1, "1 octave"], [2, "2 octaves"], [3, "3 octaves"]], 2, "How far it goes before it starts again"), on = select([["places", "The line's places"], ["eighths", "Every eighth"], ["sixteenths", "Every sixteenth"]], "places", "Where its notes are");
    for (const [name, list] of TOOLS) {
        const here = list.filter((t) => x.pitched || !t[3]);
        if (!here.length) continue;
        const row = el("div", "vary-row"); row.append(el("span", "vary-name dim", name));
        for (const [id, label, about] of here) { const b = el("button", "small", label); b.type = "button"; b.dataset.tool = id; b.title = about; b.addEventListener("click", () => press(id)); row.append(b); }
        if (name === "Ladder") row.append(rungs, way, again, height, on);
        tools.append(row);
    }
    const strip = el("div", "vary-tries"), build = el("button", "small", "Build on this");
    build.title = "Go on from the line chosen here: the tools work from it instead of from the first";
    foot.append(build, said);
    box.append(head, set, tools, strip, foot);

    // What has been tried: the first is the line as it was. `from` is the one the tools work from, `at` the one playing.
    const kept = () => Object.fromEntries(Object.entries(keep).map(([k, c]) => [k, c.checked]));
    const tries = [{name: "As it was", lists: null, bars: x.length, text: x.read()}];
    let at = 0, from = 0, last = null;
    const tell = (text, bad) => { said.textContent = text; said.className = bad ? "warn" : "dim"; };
    const linesOf = (i, bars) => x.lines(bars, kept(), tries[i].lists && {lists: tries[i].lists, bars: tries[i].bars});
    const options = (count) => ({amount: amount.value / 100, scale: scale.value, root: +root.value, count, rungs: rungs.value, way: way.value, height: +height.value, again: +again.value, on: on.value});
    function put(i) { at = i; const t = tries[i]; x.write(t.lists, t.bars, t.name); t.text = x.read(); draw(); }
    // An undo goes back to a line that was tried; an edit by hand is a line of its own, to go on from.
    function look() {
        const text = x.read();
        if (text === null) { tell("Other clips are open now: close this and open it again for them.", true); return false; }
        if (text === tries[at].text) return true;
        const i = tries.findIndex((t) => t.text === text);
        if (i >= 0) at = i;
        else { length.value = x.loop(); const bars = +length.value; tries.push({name: "By hand", lists: x.lines(bars, {}, "now").map((l) => l.notes), bars, text}); at = from = tries.length - 1; last = null; }
        return true;
    }
    function press(id, redo = null) {
        if (!look()) return;
        const [, name, , , uses] = toolOf(id), bars = +length.value, lines = linesOf(from, bars);
        if (id === "fit" && scale.value === "line") return tell("Choose a scale in “Notes from” first.", true);
        if (!lines.some((l) => l.notes.some((n) => n.free))) return tell("Every note is kept: untick something under Keep.", true);
        const same = last && last.id === id && last.from === from;
        const seen = new Set(tries.filter((t, i) => t.lists && i !== redo?.i).map((t) => t.bars + "|" + t.lists.map(signature).join("/"))), was = lines.map((l) => signature(l.notes)).join("/");
        const count = redo ? redo.count : same ? last.count + 1 : 1;
        let lists, seed, now, tried = 0;
        // Chance is asked again until the answer is one that has not been tried.
        do {
            seed = redo && !tried ? redo.seed : Math.floor(Math.random() * 2 ** 32);
            lists = lines.map((l) => vary(id, l, options(count), random(seed)));
            now = lists.map(signature).join("/");
        } while ((now === was || seen.has(bars + "|" + now)) && uses === "amount" && ++tried < 40);
        if (now === was) return tell(uses === "amount" ? "Nothing else comes of it here: change more, or take notes from a scale." : `${name} leaves this line as it is.`, true);
        const t = {name: uses === "count" ? `${name} ${count}` : name, lists, bars};
        const dup = tries.findIndex((y, i) => y.lists && i !== redo?.i && y.bars === bars && y.lists.map(signature).join("/") === now);
        last = {id, from, count, seed, i: dup >= 0 ? dup : redo ? redo.i : tries.length};
        if (dup < 0) tries[last.i] = t;
        put(last.i);
        tell(uses === "amount" ? "Press again for another. Space plays; left and right go through those tried." : "Space plays; left and right go through those tried.");
    }
    // A setting changed: the last answer again with it, in its place.
    function settings() {
        much.textContent = amount.value + "%"; root.disabled = scale.value === "line" || scale.value === "all";
        if (last && at === last.i) press(last.id, last);
    }
    function draw() {
        tools.querySelectorAll("[data-tool]").forEach((b) => b.classList.toggle("on", !!last && last.i === at && b.dataset.tool === last.id));
        build.disabled = at === from;
        strip.textContent = "";
        tries.forEach((t, i) => {
            const b = el("button", "vary-try"), c = el("canvas"), line = linesOf(i, t.bars)[0];
            b.type = "button"; b.classList.toggle("on", i === at); b.classList.toggle("from", i === from);
            b.title = i === from ? "The tools work from this one" : "Put this one back";
            const W = 92, H = 34, dpr = window.devicePixelRatio || 1, g = c.getContext("2d"), keys = line.notes.map((n) => n.key).filter((k) => k !== null), lo = Math.min(...keys), hi = Math.max(...keys);
            c.width = W * dpr; c.height = H * dpr; g.scale(dpr, dpr); g.fillStyle = "#d8a24a";
            for (const n of line.notes) g.fillRect(n.at / line.steps * W, n.key === null || hi === lo ? H / 2 - 1.5 : 2 + (hi - n.key) / (hi - lo) * (H - 7), Math.max(1.5, W / line.steps * Math.min(n.len ?? 1, 1) - 0.5), 3);
            b.append(c, el("span", "", i ? `${i}. ${t.name}` : t.name));
            b.addEventListener("click", () => { if (look()) { put(i); tell(i ? "" : "The line as it was when this was opened."); } });
            strip.append(b);
        });
        strip.children[at]?.scrollIntoView({block: "nearest", inline: "nearest"});
    }
    for (const c of [amount, scale, root, length, rungs, way, again, height, on, ...Object.values(keep)]) c.addEventListener("change", settings);
    amount.addEventListener("input", () => { much.textContent = amount.value + "%"; });
    build.addEventListener("click", () => { from = at; last = null; draw(); tell("The tools now work from this one."); });
    shut.addEventListener("click", closePanel);
    box.addEventListener("keydown", (e) => {
        const typing = e.target.matches("select, input[type=range]");
        if (e.key === " " && !e.target.matches("select")) { e.preventDefault(); x.play(); }
        else if (!typing && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { e.preventDefault(); if (look()) { const i = at + (e.key === "ArrowRight" ? 1 : -1); if (tries[i]) put(i); } }
    });
    box.addEventListener("keyup", (e) => { if (e.key === " " && !e.target.matches("select")) e.preventDefault(); });
    settings(); draw(); tell("Each tool works from the line as it is; press one again for another answer.");
    openPanel(box, anchor, true);
    tools.querySelector("button").focus({preventScroll: true});
}
