// riff.js — the step sequencer's part of a panel. What a pattern is and how it plays: arp.js, "THE SEQUENCER".
import {arpeggiated, stepAt, RIFF_RATES, MOST_STEPS, MOST_PITCH} from "./arp.js";
import {knob} from "./knob.js";
import {el} from "./face.js";

const PAGE = 16, copy = (x) => JSON.parse(JSON.stringify(x)), within = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const blank = () => ({on: true, rate: "1/16", gate: 0.5, accent: 0.5, steps: Array.from({length: PAGE}, () => ({}))});
export const riffOf = (studio, def) => (studio.riffs || {})[def] || null;
export function putRiff(studio, def, riff) {
    const all = {...studio.riffs};
    if (riff) all[def] = copy(riff); else delete all[def];
    if (Object.keys(all).length) studio.riffs = all; else delete studio.riffs;
}

const pages = new Map(); // Which sixteen steps of each are shown.
const KINDS = [["play", "●", "Plays"], ["hold", "▬", "Holds: the note before goes on through it"], ["rest", "·", "Rests"]];

// `desk` is the panel's (face.js, deskOf). `watch(fn)`: fn is called at every frame.
export function drawRiff(def, ctx, desk, watch) {
    const riff = riffOf(ctx.studio(), def), on = !!(riff && riff.on), now = riff || blank(), id = `${def}|${ctx.stem()}`, stem = ctx.stem(), n = now.steps.length;
    // One change to it is one step of Undo. The first one made turns it on, and the arpeggio gives way.
    const change = (what, fn) => { ctx.edit(`${what} of ${def}`, (s) => { const r = riff ? copy(riff) : blank(); fn(r); if (r.on) desk.quiet("arp"); putRiff(s, def, r); }); ctx.again(); };
    const page = Math.min(pages.get(id) || 0, Math.ceil(n / PAGE) - 1), first = page * PAGE;

    const power = desk.key(on, on ? "ON" : "OFF", on ? "The sequencer is on: a held key plays the steps, moved to that key. Press to turn it off" : "Turn the sequencer on: a held key plays the steps, moved to that key", () => change(on ? "Sequencer off" : "Sequencer on", (r) => { r.on = !on; }), null, "power");
    const rate = desk.key(false, `${now.rate} ▾`, "How long a step is", (e) => ctx.menu(e, Object.keys(RIFF_RATES).map((x) => ({label: x, on: x === now.rate, run: () => change("Sequencer rate", (r) => { r.rate = x; })}))));
    rate.setAttribute("aria-haspopup", "menu");
    const longer = (by) => change("Sequencer length", (r) => { const to = within(n + by, 1, MOST_STEPS); while (r.steps.length < to) r.steps.push({}); r.steps.length = to; });
    const count = el("div", {className: "rf-count"}, desk.key(false, "−", "One step fewer", () => longer(-1)), el("output", {textContent: `${n} STEP${n === 1 ? "" : "S"}`}), desk.key(false, "+", "One step more, 32 at most", () => longer(1)));
    const dial = (label, k, title) => { let v = now[k] ?? 0.5; const d = knob({label: label.toUpperCase(), cap: "#222221", min: k === "gate" ? 0.05 : 0, max: 1, value: v, format: (x) => `${Math.round(x * 100)}%`, onInput: (x) => { v = x; }, onChange: () => change(`Sequencer ${label.toLowerCase()}`, (r) => { r[k] = Math.round(v * 100) / 100; }), onReset: () => change(`Sequencer ${label.toLowerCase()}`, (r) => { r[k] = 0.5; })}); d.title = title; return d; };

    const cells = now.steps.slice(first, first + PAGE).map((s, j) => {
        const i = first + j, at = s.at || "play", kind = KINDS.find(([k]) => k === at), step = (what, fn) => change(what, (r) => fn(r.steps[i]));
        const mark = el("i", {}), said = el("b", {}), pitch = el("div", {className: "rf-pitch", title: `Step ${i + 1}: its pitch from the key held, in semitones. Drag up or down; double click for the key itself`}, mark, said);
        const show = (v) => { mark.style.bottom = `${(v + MOST_PITCH) / (2 * MOST_PITCH) * 100}%`; said.textContent = v > 0 ? `+${v}` : v; }; show(s.pitch || 0);
        pitch.addEventListener("pointerdown", (e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            const from = s.pitch || 0; let v = from;
            const move = (ev) => { v = within(from + Math.round((e.clientY - ev.clientY) / 5), -MOST_PITCH, MOST_PITCH); show(v); };
            const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); if (v !== from) step("Sequencer pitch", (x) => { if (v) x.pitch = v; else delete x.pitch; }); };
            window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
        });
        pitch.addEventListener("dblclick", () => { if (s.pitch) step("Sequencer pitch", (x) => { delete x.pitch; }); });
        const does = desk.key(at === "play", kind[1], `Step ${i + 1}. ${kind[2]}. Press to change`, () => step("Sequencer step", (x) => { const next = KINDS[(KINDS.indexOf(kind) + 1) % 3][0]; if (next === "play") delete x.at; else x.at = next; }));
        const flag = (k, mark_, title) => { const b = desk.key(s[k], mark_, `Step ${i + 1}: ${title}`, () => step(`Sequencer ${k}`, (x) => { if (x[k]) delete x[k]; else x[k] = true; })); b.disabled = at !== "play"; return b; };
        return el("div", {className: `rf-step ${at}${i % 4 ? "" : " beat"}`}, el("small", {textContent: i + 1}), pitch, does, flag("accent", "A", "an accent: louder than those without"), flag("slide", "S", "a slide: the note before runs into it, and it glides from there at the sound's glide time"));
    });

    // What there is to play it from, in the section shown.
    const notes = ctx.steps.notes(def, stem), end = (ctx.bars() || 4) * 4;
    const write = notes.length ? desk.key(false, "TO NOTES", "Write what it plays in this section as notes, and turn the sequencer off", () => {
        const made = arpeggiated(ctx.piece(), notes, ctx.studio().controls, end, ctx.studio().riffs).map((x) => { const y = [...x]; y[0] = Math.round(x[0] * 1e4) / 1e4; y[4] = Math.round(x[4] * 1e4) / 1e4; return y; });
        ctx.begin(); putRiff(ctx.studio(), def, {...riff, on: false}); ctx.steps.edit(`The sequencer as notes of ${def}`, def, stem, () => made); ctx.again();
    }) : desk.key(false, "HOLD A NOTE", "This section has no notes of this sound: put in one C, held to its end, for the sequencer to play", () => { ctx.steps.edit(`A held note of ${def}`, def, stem, () => [[0, def, stem, {freq: 65.406, amp: 1}, end, null]]); ctx.again(); });
    write.disabled = !on;
    const clear = desk.key(false, "CLEAR", "Sixteen plain steps again", () => change("Clear the sequencer", (r) => { Object.assign(r, {...blank(), on: r.on}); }));
    const turn = n > PAGE && el("div", {className: "pn-row"}, ...[0, 1].map((p) => desk.key(p === page, p ? "17–32" : "1–16", `Show steps ${p ? "17 to 32" : "1 to 16"}`, () => { pages.set(id, p); ctx.draw(); })));

    const grid = el("div", {className: "rf-grid"}, el("div", {className: "rf-names"}, el("small", {}), el("span", {textContent: "PITCH"}), el("span", {textContent: "STEP"}), el("span", {textContent: "ACCENT"}), el("span", {textContent: "SLIDE"})), ...cells);
    let lit = -1;
    watch(() => {
        const k = on ? ctx.heard(def, stem, (notes_, end_, beat) => stepAt(notes_, end_, RIFF_RATES[now.rate] || 0.25, beat)) : -1, at = k < 0 ? -1 : k % n - first;
        if (at !== lit) { if (cells[lit]) cells[lit].classList.remove("now"); if (cells[at]) cells[at].classList.add("now"); lit = at; }
    });
    return desk.part("SEQUENCER", `riff${on ? "" : " off"}`, el("div", {className: "rf-set"}, el("div", {className: "pn-row"}, power, rate), count, el("div", {className: "pn-row"}, dial("Length", "gate", "How much of its last step each note sounds for. Drag, or double click for half"), dial("Accent", "accent", "How much quieter the steps without an accent are. Drag, or double click for half")), el("div", {className: "pn-row"}, write, clear), turn), grid);
}
