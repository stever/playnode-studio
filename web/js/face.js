// face.js — what the panels of the synths share (panelhaar.js the Haar, panelgirn.js the Girn): the dials and
// patches behind a panel, the parts it is made of, and the column at its left with the presets. An instrument whose card has a "face" has one.
import {fader, knob} from "./knob.js";
import {riffOf, putRiff} from "./riff.js";
import {showPresets} from "./presets.js";
// Every control is an ordinary dial of the sound, kept in studio.json's "controls": curves and Undo need nothing new.
export const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
export const svg = (w, h, inside, cls = "") => { const e = el("span", {className: `pn-svg ${cls}`}); e.innerHTML = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">${inside}</svg>`; return e; };
export const icon = (d) => svg(22, 12, `<path d="${d}"/>`, "pn-icon");
export const PULSE = "M2,10V2H11V10H20V2", SAW = "M2,10L18,2V10", TRI = "M2,9L7,3L14,9L19,3", UP = "M2,10L6,2L11,5H16L20,10", DOWN = "M2,2L6,10L11,7H16L20,2", GATE = "M2,10H6V2H15V10H20";

// The machine a sound is, if it is one with a panel: told by its dials, so that it is found under any name.
export function faceOf(piece, def, catalogue) {
    const d = piece.defaults[def] || {};
    return (catalogue || []).reduce((best, m) => m.face && m.dials.every((x) => d[x.name] !== undefined) && (!best || m.dials.length > best.dials.length) ? m : best, null); // one's dials may all be among another's: the fuller match is it
}

// Which patch is on is read from the dials: the one with the fewest that differ, `changed` where some do. `kept` is the id of
// the one last chosen (studio.json's "presets"): it stays the one that is on while its dials are moved, and of two alike it is that one.
export function patchNow(face, get, kept) {
    const off = (p, most = Infinity) => { let n = 0; for (const k in p.set) if (k !== "lfoOn" && !(Math.abs(get(k) - p.set[k]) < 0.006) && ++n >= most) break; return n; }; // (no further than `most`: there can be thousands)
    const mine = kept && face.patches.find((p) => p.id === kept);
    if (mine && !off(mine)) return {patch: mine, changed: false};
    let best = face.patches[0], least = Infinity;
    for (const p of face.patches) { const n = off(p, least); if (n < least) { best = p; least = n; if (!n) break; } }
    return least && mine ? {patch: mine, changed: true} : {patch: best, changed: least > 0};
}

// `ctx`: {piece(), studio(), stem(), begin(), commit(label), edit(label, fn), controlsOf(def), tidyControls(def), live(def, control, value),
//   menu(event, items), again(), keys()}.
export function deskOf(face, def, ctx) {
    const own = ctx.piece().defaults[def] || {}, dial = Object.fromEntries(face.dials.map((d) => [d.name, d]));
    const get = (n) => ((ctx.studio().controls || {})[def] || {})[n] ?? own[n];
    const kept = () => (ctx.studio().presets || {})[def], {patch, changed} = patchNow(face, get, kept()), home = (n) => patch.set[n] ?? own[n];
    const put = (n, v) => { if (Math.abs(v - own[n]) < 1e-6) { delete ctx.controlsOf(def)[n]; ctx.tidyControls(def); } else ctx.controlsOf(def)[n] = v; };
    // Does it change what an arpeggio plays?
    const steps = (n) => n.startsWith("arp") || (n === "rate" && !dial.arpRate && get("arp") > 0.5);
    // Several dials at once, as one step of Undo: `all` is {name: value}. `also(studio)`: something more in the same step.
    const setAll = (all, what, also) => { ctx.edit(`${what} of ${def}`, () => { for (const [k, v] of Object.entries(all)) put(k, v); if (also) also(ctx.studio()); }); for (const [k, v] of Object.entries(all)) ctx.live(def, k, v); if (also || Object.keys(all).some(steps)) ctx.again(); };
    const set = (n, v, what) => setAll({[n]: v}, what);
    const keep = (id) => { const s = ctx.studio(), all = {...s.presets}; if (id) all[def] = id; else delete all[def]; if (Object.keys(all).length) s.presets = all; else delete s.presets; };
    const usePatch = (p) => {
        // What the patch before set and this one leaves alone (an arpeggio, a transpose) goes with it. A sequence stays, unless this one has its own.
        const was = patchNow(face, get, kept()).patch, all = {...Object.fromEntries(Object.keys(was.set).filter((n) => p.set[n] === undefined).map((n) => [n, own[n]])), ...p.set};
        ctx.edit(`Patch ${p.n} ${p.name} on ${def}`, () => { for (const [n, v] of Object.entries(all)) put(n, v); if (p.id) keep(p.id); if (p.riff) putRiff(ctx.studio(), def, p.riff); });
        for (const [n, v] of Object.entries(all)) ctx.live(def, n, v);
        if (p.riff || Object.keys(all).some(steps)) ctx.again();
    };
    // The finder of presets, by where they come from; it can put the sound back as it was.
    const browse = (e) => {
        const before = {...ctx.controlsOf(def)}, id = kept(), riff = riffOf(ctx.studio(), def); ctx.tidyControls(def);
        showPresets(e.currentTarget, {title: face.short, groups: face.groups, now: () => patchNow(face, get, kept()).patch, use: usePatch, back: () => {
            ctx.edit(`${def} as it was`, () => { const c = ctx.controlsOf(def); for (const n of Object.keys(c)) if (dial[n]) delete c[n]; Object.assign(c, before); ctx.tidyControls(def); keep(id); putRiff(ctx.studio(), def, riff); });
            for (const n of Object.keys(dial)) ctx.live(def, n, get(n));
            ctx.again();
        }});
    };
    // What a slider or a knob calls while it is dragged, when it is let go, and to put it back to the patch's own. `seen(x)`: it is being moved.
    const hand = (n, long, seen = () => {}) => ({
        onInput: (x) => { ctx.begin(); ctx.controlsOf(def)[n] = x; ctx.live(def, n, x); seen(x); },
        onChange: () => { ctx.commit(`${long} of ${def}`); if (steps(n)) ctx.again(); },
        onReset: () => set(n, home(n), long)});

    // ---- the parts a panel is made of: `n` is the dial, `name` what is written there, `long` what it is called elsewhere ----
    const tenth = (x) => x.toFixed(1);
    // A slider in its slot, with the printed scale behind it and its value under it. `marks`: what the scale says at its top, middle and foot;
    // `mark`: the colour of the line on its cap, where the panel has several; `lines`: how many steps the scale has.
    const slide = (n, name, {long = name, format = tenth, step = 0, marks = ["10", "5", "0"], mark = "", lines = 10} = {}) => {
        const d = dial[n], out = el("output", {textContent: format(get(n))});
        const f = fader({min: d.lo, max: d.hi, value: get(n), title: `${long}: ${d.hint}`, step, ...hand(n, long, (x) => { out.textContent = format(x); })});
        f.dataset.dial = n;
        const scale = el("div", {className: "pn-scale", ariaHidden: "true"}, ...marks.map((x) => el("s", {textContent: x}))); scale.style.setProperty("--lines", lines);
        return el("div", {className: `pn-slide ${mark}`}, el("label", {}, name), el("div", {className: "pn-track"}, scale, f), out);
    };
    const turn = (n, name, {long = name, format = tenth} = {}) => {
        const d = dial[n], k = knob({label: name, min: d.lo, max: d.hi, value: get(n), format, cap: "#222221", ...hand(n, long)});
        k.title = `${long}: ${d.hint}. Drag, or press it and use the wheel (shift for fine). Double click puts it back`; k.dataset.dial = n;
        return k;
    };
    // A switch of a few places, `at` is [value, words, icon?] from the top down: a press on the switch goes on to the next, one on a name goes there.
    const places = (n, long, at) => {
        const now = Math.max(0, at.findIndex(([v]) => v === Math.round(get(n)))), go = (i) => { if (i !== now) set(n, at[i][0], long); };
        const names = at.map(([, words, ic], i) => {
            const b = el("button", {type: "button", className: i === now ? "on" : "", title: `${long}: ${words}. ${dial[n].hint}`}, ...(ic ? [words && el("span", {textContent: words}), icon(ic)] : [el("span", {textContent: words})]));
            b.style.setProperty("--i", i); b.setAttribute("aria-pressed", String(i === now)); b.setAttribute("aria-label", `${long}: ${words || i + 1}`); b.addEventListener("click", () => go(i)); return b;
        });
        return {now, names, next: () => go((now + 1) % at.length)};
    };
    const flick = (n, name, at, {long = name, cls = ""} = {}) => {
        const {now, names, next} = places(n, long, at), lever = el("button", {type: "button", className: "pn-lever", title: `${long}: ${dial[n].hint}. Press for the next`}, el("i"));
        lever.setAttribute("aria-label", `${long}: the next`); lever.dataset.dial = n; lever.addEventListener("click", next);
        const box = el("div", {className: `pn-flick ${cls}`, role: "group", ariaLabel: long}, el("label", {}, name), el("div", {className: "pn-places"}, lever, ...names));
        box.style.setProperty("--at", now); box.style.setProperty("--n", at.length); return box;
    };
    // The same as a pointer knob, its places round it.
    const rotary = (n, name, at, long = name) => {
        const {now, names, next} = places(n, long, at), deg = (i) => (i - (at.length - 1) / 2) * 42;
        const k = el("button", {type: "button", className: "pn-pointer", title: `${long}: ${dial[n].hint}. Press for the next`}, el("i"));
        k.setAttribute("aria-label", `${long}: the next`); k.dataset.dial = n; k.style.setProperty("--deg", `${deg(now)}deg`); k.addEventListener("click", next);
        names.forEach((b, i) => { const r = deg(i) * Math.PI / 180; b.style.left = `${(50 + 42 * Math.sin(r)).toFixed(1)}%`; b.style.top = `${(46 - 40 * Math.cos(r)).toFixed(1)}px`; });
        return el("div", {className: "pn-rotary", role: "group", ariaLabel: long}, el("label", {textContent: name}), el("div", {className: "pn-round"}, k, ...names));
    };
    // A key that does something, and one with a lamp over it that is on or off.
    const key = (lit, words, title, run, name, cls = "") => {
        const b = el("button", {type: "button", className: `pn-key ${cls}`, title}, words); b.setAttribute("aria-pressed", String(!!lit)); if (name) b.dataset.dial = name;
        b.addEventListener("click", (e) => run(e, b)); return b;
    };
    const push = (lit, name, title, run, dialName, cls = "") => {
        const b = key(lit, "", title, run, dialName, cls); if (typeof name === "string") b.setAttribute("aria-label", name);
        return el("div", {className: "pn-push"}, el("label", {}, name), el("i", {className: `pn-lamp${lit ? " lit" : ""}`}), b);
    };
    const onOff = (n, name, long, cls) => { const on = get(n) > 0.5; return push(on, name, `${long}: ${dial[n].hint}. Press to turn it ${on ? "off" : "on"}`, () => set(n, on ? 0 : 1, long), n, cls); };
    // Semitones, one at a time.
    const semis = (n, name, long) => {
        const v = Math.round(get(n)), by = (d) => set(n, Math.max(dial[n].lo, Math.min(dial[n].hi, v + d)), long);
        return el("div", {className: "pn-semis"}, el("label", {textContent: name}), el("div", {}, key(false, "−", `${long}: a semitone down`, () => by(-1)), el("output", {textContent: `${v > 0 ? "+" : ""}${v}`}), key(false, "+", `${long}: a semitone up`, () => by(1))));
    };
    const part = (title, cls, ...kids) => el("section", {className: `pn-part ${cls}`}, el("h4", {textContent: title}), el("div", {className: "pn-body"}, ...kids));
    const pair = (...kids) => el("div", {className: "pn-pair"}, ...kids); // a slider and the switch that belongs to it: a printed line joins them

    // The column at the left: the name, what it is, the preset, `more`, and where else to go.
    const side = (name, what, near, change, ...more) => {
        const step = (by) => { const all = patch.group ? patch.group.patches : face.patches; usePatch(all[(all.indexOf(patch) + by + all.length) % all.length]); };
        const choose = key(false, "", `Preset ${patch.n} ${patch.name}${changed ? ", with changes" : ""}. Press to choose another`, () => {}, null, "chosen");
        choose.append(el("b", {textContent: `${patch.n} ${patch.name}${changed ? " *" : ""}`}), el("span", {textContent: patch.brief || patch.about || ""}));
        if ((face.groups || []).length > 1 || face.patches.some((p) => p.kind)) choose.addEventListener("click", browse);
        else choose.addEventListener("click", (e) => ctx.menu(e, near(patch).map((p) => ({label: `${p.n} ${p.name}`, on: p === patch && !changed, run: () => usePatch(p)}))));
        return el("header", {className: "pn-side"}, el("div", {className: "pn-name"}, el("b", {textContent: name}), el("span", {textContent: what})),
            part("PRESET", "preset", choose, el("div", {className: "pn-row"}, key(false, "◀", "The preset before", () => step(-1)), key(false, "AS IT WAS", `Put preset ${patch.n} back as it was stored`, () => usePatch(patch), null, "wide"), key(false, "▶", "The next preset", () => step(1))), ...more),
            el("div", {className: "pn-row foot"}, key(false, "KEYBOARD", "Open the keyboard, to play this", () => ctx.keys(), null, "wide"), change && key(false, "CHANGE SOUND", "Try other instruments for this channel's notes", (e, b) => change(b), null, "wide")));
    };
    // Puts a dial at rest within another step.
    const quiet = (n) => { if (get(n) > 0.5) put(n, 0); };
    return {quiet, dial, get, set, setAll, usePatch, slide, turn, flick, rotary, key, push, onOff, semis, part, pair, side, patch, changed};
}
