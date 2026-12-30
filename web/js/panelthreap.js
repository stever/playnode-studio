// panelthreap.js — the Threap's card in the Effects tab: a tape echo with springs. Its settings are effects/effects.json's "echo", its
// sound fx_echo in effects/effects.scd. Its row of keys says which heads play and when, and holds the time to a note of the track.
import {knob} from "./knob.js";
import {settings} from "./fx.js";

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
export const HEADS = [[1], [2], [3], [2, 3], [1], [2], [3], [1, 2], [2, 3], [1, 3], [1, 2, 3], []]; // by mode, 1 to 12
const STEPS = [[0, "FREE", "REPEAT RATE sets the time"], [1 / 6, "1/16T", "A head every triplet sixteenth"], [0.25, "1/16", "A head every sixteenth"], [0.375, "1/16D", "A head every dotted sixteenth"], [0.5, "1/8", "A head every eighth"]];
const near = (a, b) => Math.abs(a - b) < 0.001;
export const headTime = (v, beat) => Math.min(0.6, Math.max(0.02, v.step > 0 ? v.step * beat : 0.177 * (0.069 / 0.177) ** v.rate)); // (as fx_echo works it out)

export function echoPanel(fx, ui) {
    const {d, stem} = ui, spec = () => fx.ctx.spec(), beat = () => fx.ctx.piece().beat, name = `${fx.name(stem)}'s Threap`;
    const face = el("div", "threap"), show = [];
    const now = () => { ui.v = settings(spec(), d); show.forEach((f) => f()); };
    const turn = (all) => { fx.busy = true; fx.ctx.begin(); for (const [k, v] of Object.entries(all)) fx.put(d, k, v); now(); };
    const done = (label) => { fx.busy = false; fx.ctx.commit(`${label} of ${name}`); };
    const pot = (k, label, tip, format = (v) => (v * 10).toFixed(1)) => {
        const p = spec().echo.params[k];
        const kn = knob({label, min: p[1], max: p[2], value: ui.v[k], set: (d.set || {})[k] !== undefined, fallback: p[0], cap: "#d9dbd8", format,
            // Turning the rate by hand lets go of the track's tempo.
            onInput: (v) => turn(k === "rate" ? {rate: v, step: 0} : {[k]: v}), onChange: () => done(label),
            onReset: () => { fx.busy = false; fx.edit(`${label} of ${name}`, () => { if (d.set) { delete d.set[k]; if (!Object.keys(d.set).length) delete d.set; } }); }});
        kn.dataset.dial = k;
        kn.title = `${tip}. ${kn.title}`;
        return kn;
    };
    const either = (v) => `${v > 0.004 ? "+" : ""}${(v * 5).toFixed(1)}`;

    // The meter: what goes onto the tape; the lamp: the tape is overloading.
    const vu = el("div", "re-vu"), lamp = el("i", "re-lamp"), peak = el("div", "re-peak");
    vu.innerHTML = `<svg viewBox="0 0 120 64" aria-hidden="true"><path d="M20,30 A56,56 0 0 1 78,18" class="g"/><path d="M80,18.6 A56,56 0 0 1 102,31" class="r"/><text x="60" y="42">VU</text><line class="n" x1="60" y1="74" x2="60" y2="20"/></svg>`;
    vu.title = "How loud the sound is as it goes onto the tape";
    peak.title = "Lights when the tape overloads";
    peak.append(lamp, el("span", "", "PEAK LEVEL"));
    const needle = vu.querySelector(".n"), left = el("div", "re-left"), row = el("div", "re-row");
    left.append(peak, vu, row);
    row.append(pot("wobble", "WOBBLE", "How unevenly the tape runs"), pot("wear", "TAPE WEAR", "Old tape is duller and thinner"), pot("input", "INPUT VOLUME", "How hard the sound goes onto the tape: past the middle it overloads"));

    // The selector: twelve places, thirty degrees apart.
    const mode = el("div", "re-mode"), at = (m, r) => { const a = (-150 + (m - 1) * 30) * Math.PI / 180; return [80 + r * Math.sin(a), 76 - r * Math.cos(a)]; };
    const arc = (a, b, r) => { const [x, y] = at(a, r), [X, Y] = at(b, r); return `M${x},${y} A${r},${r} 0 ${b - a > 6 ? 1 : 0} 1 ${X},${Y}`; };
    mode.innerHTML = `<h4>MODE SELECTOR</h4><svg viewBox="0 0 160 164"><path class="line" d="${arc(1, 4.35, 63)}"/><path class="line" d="${arc(4.65, 11, 63)}"/><path id="re-a" d="${arc(1.3, 5, 66)}" fill="none"/><path id="re-b" d="${arc(6.4, 11, 66)}" fill="none"/><text class="arc"><textPath href="#re-a" startOffset="50%">REPEAT</textPath></text><text class="arc"><textPath href="#re-b" startOffset="50%">REVERB ECHO</textPath></text>
        ${HEADS.slice(0, 11).map((_, i) => { const [x, y] = at(i + 1, 51); return `<g class="pos" data-mode="${i + 1}"><circle cx="${x}" cy="${y}" r="10"/><text x="${x}" y="${y + 3.6}">${i + 1}</text></g>`; }).join("")}
        <g class="pos" data-mode="12"><rect x="65" y="122" width="30" height="24"/><text x="80" y="131">REVERB</text><text x="80" y="140">ONLY</text></g>
        <circle class="ring" cx="80" cy="76" r="37"/><circle class="rim" cx="80" cy="76" r="31"/><circle class="top" cx="80" cy="76" r="28"/><line class="hand" x1="80" y1="60" x2="80" y2="46"/></svg>`;
    const hand = mode.querySelector(".hand"), says = (m) => { const h = HEADS[m - 1]; return !h.length ? "the reverb alone" : `head${h.length > 1 ? "s" : ""} ${h.join(" and ").replace("1 and 2 and 3", "1, 2 and 3")}${m > 4 ? " with the reverb" : ""}`; };
    mode.title = "Which of the three heads play, and from 5 the reverb too. Press a number, or drag or use the wheel on the knob";
    const go = (m) => { m = Math.min(12, Math.max(1, m)); if (m === Math.round(ui.v.mode)) return false; turn({mode: m}); return true; };
    for (const p of mode.querySelectorAll(".pos")) {
        const m = +p.dataset.mode, t = document.createElementNS("http://www.w3.org/2000/svg", "title");
        t.textContent = `${m === 12 ? "Reverb only" : `Mode ${m}`}: ${says(m)}`; p.prepend(t);
        p.addEventListener("click", () => { if (go(m)) done("Mode"); });
    }
    for (const c of mode.querySelectorAll("circle.ring, circle.rim, circle.top, .hand")) {
        c.addEventListener("pointerdown", (e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            const y = e.clientY, m0 = Math.round(ui.v.mode); let moved = false;
            const move = (ev) => { if (go(m0 + Math.round((y - ev.clientY) / 14))) moved = true; };
            const up = () => { window.removeEventListener("pointermove", move); for (const t of ["pointerup", "pointercancel"]) window.removeEventListener(t, up); if (moved) done("Mode"); };
            window.addEventListener("pointermove", move);
            for (const t of ["pointerup", "pointercancel"]) window.addEventListener(t, up);
        });
        c.addEventListener("wheel", (e) => { e.preventDefault(); if (go(Math.round(ui.v.mode) - Math.sign(e.deltaY))) { clearTimeout(ui.wheel); ui.wheel = setTimeout(() => done("Mode"), 400); } }, {passive: false});
    }

    const right = el("div", "re-right");
    const volume = pot("echo", "ECHO VOLUME", "From the sound alone, through both, to the echo alone");
    volume.append(el("small", "", "STRAIGHT"), el("small", "", "ECHO"));
    right.append(pot("bass", "BASS", "The echo's lows; the sound itself is not changed", either), pot("treble", "TREBLE", "The echo's highs; the sound itself is not changed", either), pot("verb", "REVERB VOLUME", "How loud the springs are, in modes 5 to 11 and REVERB ONLY"),
        pot("rate", "REPEAT RATE", "The speed of the tape: faster is closer together. The pitch bends while it changes", () => `${Math.round(headTime(ui.v, beat()) * 1000)} ms`), pot("intensity", "INTENSITY", "How much goes round again: past about 7 it feeds itself and does not stop"), volume);

    const strip = el("div", "re-strip"), heads = el("div", "re-heads"), steps = el("div", "re-steps");
    const lamps = [1, 2, 3].map((n) => { const h = el("div", "re-head"), t = el("b"); h.append(el("i"), el("span", "", `HEAD ${n}`), t); heads.append(h); return [n, h, t]; });
    heads.title = "The heads that play in this mode, and how long after the sound each one does";
    steps.append(el("span", "", "TEMPO"));
    const keys = STEPS.map(([v, label, tip]) => { const b = el("button", "", label); b.title = tip; b.addEventListener("click", () => { turn({step: v}); done("Tempo"); }); steps.append(b); return [v, b]; });
    strip.append(heads, steps);

    const rate = right.querySelector('[data-dial="rate"] .knob-value');
    show.push(() => {
        const m = Math.round(ui.v.mode), t = headTime(ui.v, beat()) * 1000;
        hand.setAttribute("transform", `rotate(${-150 + (m - 1) * 30} 80 76)`);
        for (const p of mode.querySelectorAll(".pos")) p.classList.toggle("on", +p.dataset.mode === m);
        for (const [n, h, b] of lamps) { h.classList.toggle("on", HEADS[m - 1].includes(n)); b.textContent = `${Math.round(t * n)} ms`; }
        for (const [v, b] of keys) b.setAttribute("aria-pressed", String(near(v, ui.v.step)));
        rate.textContent = `${Math.round(t)} ms`;
        right.classList.toggle("held", ui.v.step > 0);
    });
    const plate = el("div", "re-plate"), brand = el("div", "re-name");
    brand.append(el("b", "", "The Threap"), el("span", "", "Tape echo"));
    plate.append(left, mode, right);
    face.append(brand, plate, strip);
    now();
    ui.again = () => { now(); for (const k of face.querySelectorAll(".knob")) k.update(ui.v[k.dataset.dial], (d.set || {})[k.dataset.dial] !== undefined); rate.textContent = `${Math.round(headTime(ui.v, beat()) * 1000)} ms`; };
    let swing = 0;
    ui.paint = (m) => {
        const level = m && !d.off ? Math.min(1, Math.max(0, (m.b + 42) / 42)) : 0;
        swing += (level - swing) * (level > swing ? 0.5 : 0.1);
        needle.setAttribute("transform", `rotate(${-42 + swing * 84} 60 74)`);
        lamp.classList.toggle("on", !!m && !d.off && m.a > 0.45);
    };
    const box = el("div", "re-box"); // (its size on the page: `fit` in effects.js)
    box.append(face);
    return box;
}
