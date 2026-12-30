// panelkirk.js — the Kirk's card in the Effects tab: a digital reverb. Its settings are effects/effects.json's "hall", its sound fx_hall in
// effects/effects.scd. A program's button brings the settings that suit it, 7 and 8 are switches, and the display tells the slider in
// hand, or else the average of the two reverb times.
import {fader} from "./knob.js";
import {settings} from "./fx.js";

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
export const PROGRAMS = [
    ["SMALL HALL", "A small concert hall", {bass: 2.2, mid: 1.8, cross: 500, treble: 5000, depth: 30, pre: 0.008}],
    ["VOCAL PLATE", "A bright plate, at once dense", {bass: 1.8, mid: 2.2, cross: 400, treble: 8000, depth: 0, pre: 0}],
    ["LARGE HALL", "A large concert hall: slow, wide and dark", {bass: 3.6, mid: 2.8, cross: 600, treble: 4200, depth: 40, pre: 0.02}],
    ["CHAMBER", "An echo chamber", {bass: 1.4, mid: 1.3, cross: 700, treble: 6000, depth: 15, pre: 0}],
    ["DRUM PLATE", "A short plate for percussion", {bass: 1.1, mid: 1.3, cross: 500, treble: 9500, depth: 0, pre: 0}],
    ["ROOM", "A small room", {bass: 0.7, mid: 0.7, cross: 600, treble: 6000, depth: 10, pre: 0}]];
const time = (v) => [v < 10 ? v.toFixed(1) : v.toFixed(0), "sec"], pitch = (v) => v < 1000 ? [v.toFixed(0), "Hz"] : [(v / 1000).toFixed(1), "kHz"];
const SLIDERS = [["bass", "BASS", "How long the lows ring, below CROSSOVER", time, true], ["mid", "MID", "How long the rest rings, above CROSSOVER", time, true], ["cross", "CROSS\nOVER", "Where the lows end and the rest begins", pitch, true],
    ["treble", "TREBLE\nDECAY", "What lies above this dies away fast: turn it down for a darker tail", pitch, true], ["depth", "DEPTH", "How far off you are: close at the bottom, distant at the top", (v) => [v.toFixed(0), ""], false],
    ["pre", "PRE-\nDELAY", "The time before the reverb begins", (v) => [(v * 1000).toFixed(0), "ms"], false], ["mix", "MIX", "From the sound alone, through both in the middle, to the reverb alone", (v) => [(v * 100).toFixed(0), "%"], false]];
// The display's figures, of seven strokes each.
const SEG = {0: "abcdef", 1: "bc", 2: "abged", 3: "abgcd", 4: "fgbc", 5: "afgcd", 6: "afgedc", 7: "abc", 8: "abcdefg", 9: "abcdfg", "-": "g", E: "adefg"};
// Each a bar with pointed ends, clear of its neighbours. The unlit ones are drawn first, and the lit ones glow as one.
const across = (y) => `M4.6,${y}L6.3,${y - 1.7}H15.7L17.4,${y}L15.7,${y + 1.7}H6.3Z`, down = (x, y) => `M${x},${y}L${x + 1.7},${y + 1.7}V${y + 9.7}L${x},${y + 11.4}L${x - 1.7},${y + 9.7}V${y + 1.7}Z`;
const STROKE = {a: across(3), g: across(16), d: across(29), f: down(4, 3.8), b: down(18, 3.8), e: down(4, 16.8), c: down(18, 16.8)};
// `n` of them, the last at the right.
export const digits = (text, n = 3) => {
    const all = text.replace(".", "").padStart(n), dot = text.includes(".") ? n - text.split(".")[1].length : -1, off = [], on = [];
    for (const [i, c] of [...all].entries()) {
        for (const [k, d] of Object.entries(STROKE)) ((SEG[c] || "").includes(k) ? on : off).push(`<path transform="translate(${i * 27} 0) skewX(-6)" d="${d}"/>`);
        if (i + 1 === dot) on.push(`<circle cx="${i * 27 + 20.5}" cy="29.4" r="2"/>`);
    }
    return `<g class="off">${off.join("")}</g><g class="on">${on.join("")}</g>`;
};

export function hallPanel(fx, ui) {
    const {d, stem} = ui, spec = () => fx.ctx.spec(), name = `${fx.name(stem)}'s Kirk`, face = el("div", "kirk"), show = [];
    let held = null; // The slider in hand, or under the pointer.
    const now = () => { ui.v = settings(spec(), d); show.forEach((f) => f()); };
    const turn = (all) => { fx.busy = true; fx.ctx.begin(); for (const [k, v] of Object.entries(all)) fx.put(d, k, v); now(); };
    const done = (label) => { fx.busy = false; fx.ctx.commit(`${label} of ${name}`); };

    const brand = el("div", "lx-name"), left = el("div", "lx-left"), right = el("div", "lx-right"), body = el("div", "lx-body");
    brand.append(el("b", "", "The Kirk"), el("span", "", "Digital reverb"));

    const screen = el("div", "lx-black lx-screen"), rooms = ["L", "R"].map((s) => { const r = el("div", "lx-leds"); r.append(el("span", "", s), ...[24, 18, 12, 6, 0].map((n) => { const i = el("i", n ? "" : "top"); i.dataset.db = n; return i; })); return r; });
    const head = el("div", "lx-head"), scale = el("div", "lx-leds lx-scale"), over = el("div", "lx-over");
    scale.append(el("span"), ...[24, 18, 12, 6, 0].map((n) => el("em", "", String(n))));
    head.append(...rooms, scale, el("small", "", "HEADROOM dB"));
    head.title = "How far the sound going in is below full scale";
    over.append(el("i"), el("small", "", "OVFL"));
    over.title = "Lights when the reverb itself is too loud: turn down the channel or the reverb times";
    const figure = el("div", "lx-figure"), units = el("div", "lx-units"), unit = ["sec", "ms", "Hz", "kHz"].map((u) => { const e = el("div", "", u); e.prepend(el("i")); units.append(e); return [u, e]; });
    screen.append(head, over, figure, units);

    const row = el("div", "lx-black lx-programs");
    const buttons = [...PROGRAMS.map(([label, tip, set], i) => { const b = el("button"); b.title = `${tip}. It brings the settings that suit it`; b.addEventListener("click", () => { turn({program: i + 1, ...set}); done(label[0] + label.slice(1).toLowerCase()); }); return [b, label, () => Math.round(ui.v.program) === i + 1]; }),
        ...[["enhance", "MODE\nENHANCE", "Mode enhancement: the tail keeps moving, which smooths and warms it", "Mode enhancement"], ["optimize", "DECAY\nOPTIMIZE", "Decay optimization: held down while the channel sounds, and let ring when it stops, so that it stays clear", "Decay optimization"]].map(([k, label, tip, says]) => { const b = el("button", "lx-switch"); b.title = tip; b.addEventListener("click", () => { turn({[k]: ui.v[k] > 0.5 ? 0 : 1}); done(says); }); return [b, label, () => ui.v[k] > 0.5]; })];
    for (const [i, [b, label]] of buttons.entries()) { b.append(el("span", "", String(i + 1)), el("i"), el("small", "", label)); b.setAttribute("aria-label", label.replace("\n", " ")); row.append(b); }
    const title = el("div", "lx-title", "PROGRAM");
    left.append(screen, title, row);

    const lamps = {}, faders = SLIDERS.map(([k, label, tip, says, log]) => {
        const p = spec().hall.params[k], to = (v) => log ? Math.log(v / p[1]) / Math.log(p[2] / p[1]) : (v - p[1]) / (p[2] - p[1]), from = (f) => log ? p[1] * (p[2] / p[1]) ** f : p[1] + f * (p[2] - p[1]), words = label.replace("-\n", "-").replace("\n", " ");
        const f = fader({min: 0, max: 1, value: to(ui.v[k]), title: tip, onInput: (x) => turn({[k]: from(x)}), onChange: () => done(words),
            onReset: () => { fx.busy = false; fx.edit(`${words} of ${name}`, () => { const own = k !== "mix" && PROGRAMS[Math.round(ui.v.program) - 1][2][k]; fx.put(d, k, own === false ? p[0] : own); }); }});
        const col = el("div", "lx-slider"), lamp = lamps[k] = el("i", "lx-lamp");
        f.dataset.dial = k;
        const hold = (on) => { held = on ? k : held === k ? null : held; show.forEach((s) => s()); };
        col.addEventListener("pointerenter", () => hold(true)); col.addEventListener("pointerleave", () => hold(false));
        col.append(f, el("span", "", label), lamp);
        show.push(() => f.update(to(ui.v[k])));
        right.append(col);
        return [k, says];
    });
    right.append(el("div", "lx-both", "REVERB TIME"));
    const lines = el("div", "lx-lines"); // Drawn, not made of boxes, so that they are alike at any size.
    lines.innerHTML = `<svg viewBox="0 0 340 134" preserveAspectRatio="none" aria-hidden="true"><path d="${[...Array(6).keys()].map((n) => `M0,${2 + n * 26}H340`).join("")}"/></svg>`;
    right.prepend(lines);
    show.push(() => {
        const [text, u] = held ? faders.find(([k]) => k === held)[1](ui.v[held]) : time((ui.v.bass + ui.v.mid) / 2);
        figure.innerHTML = `<svg viewBox="-6 -2 88 37" aria-hidden="true">${digits(text)}</svg>`;
        figure.setAttribute("aria-label", `${text} ${u}`);
        for (const [n, e] of unit) e.classList.toggle("on", n === u);
        for (const k in lamps) lamps[k].classList.toggle("on", held ? k === held : k === "bass" || k === "mid");
        for (const [b, , on] of buttons) b.setAttribute("aria-pressed", String(on()));
    });
    body.append(left, right);
    face.append(brand, body);
    now();
    ui.again = now;
    ui.paint = (m) => {
        const live = m && !d.off;
        for (const [i, r] of rooms.entries()) for (const l of r.querySelectorAll("i")) l.classList.toggle("on", !!live && [m.b, m.c][i] >= -l.dataset.db - 0.5);
        over.classList.toggle("on", !!live && m.a > 0.95);
    };
    const box = el("div", "re-box"); // (its size on the page: `fit` in effects.js)
    box.append(face);
    return box;
}
