// paneldunt.js — the Dunt with a panel of its own, for an instrument whose card says "panel".
// Its sounds are channels like any other. One that is off is a stem in
// studio.json's "removed": its notes and dials stay there, and they are not played. The panel's
// coloured buttons play them, or with ON/OFF lit turn them on and off, all of them if one likes, and the machine's group
// (rows.js, `machine`) stays.
import {knob} from "./knob.js";
import {removedOf} from "./track.js";

export const COLOUR = {red: "#e0452f", orange: "#ee8434", yellow: "#e3c832", white: "#e4e2da", blue: "#6f9fc4"};
const LEVEL = "#ee8b45", CREAM = "#e9e4cd", MOD = "#8fb0bd";
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };

// The track's machines with a panel, [{key, id, title, stems, voices: [{stem, def, title, code, colour, dials}]}]. The key
// is the instrument and its number ("dunt", "dunt2"), which its group is known by.
export function kitsOf(piece, studio, machines, catalogue) {
    const list = [...(machines || []).map((id) => ({id, suffix: ""})), ...(studio.instruments || []).map((e) => typeof e === "string" ? {id: e, suffix: ""} : {id: e.id, suffix: e.suffix || ""})];
    return list.flatMap(({id, suffix}, i) => {
        const m = (catalogue || []).find((x) => x.id === id && x.panel);
        if (!m) return [];
        const voices = m.voices.map((v) => ({...v, voice: v.def, def: v.def + suffix, stem: v.stem + suffix})).filter((v) => piece.stems.includes(v.stem));
        return voices.length ? [{key: id + suffix, id, title: m.short + (list.slice(0, i).some((x) => x.id === id) ? ` ${suffix}` : ""), stems: voices.map((v) => v.stem), voices, kits: m.kits || [], panel: m.panel, machines: m.machines || []}] : [];
    });
}

const said = new Map(); // What the display of each machine says: the dial last turned.
const flipped = new Set(); // The machines whose panel shows the mods.
const switching = new Set(); // The machines whose coloured buttons turn sounds on and off; the others' play them.
const browsing = new Set(); // The machines whose panel shows its kits.
const engineOf = (v, piece, studio) => Math.round(((studio.controls || {})[v.def] || {}).engine ?? (piece.defaults[v.def] || {}).engine ?? 0);
// What a drum is on the Skelp's circuit, where that is what makes it: its name there, and the knobs on its front ({title, code, front: [[dial, its name there]]},
// kept with the engine's dial in the card). The cowbell's channel is the ride, and there are no congas, claves or maracas.
const secondOf = (v, piece, studio) => { const d = v.dials.find((x) => x.name === "engine"); return d && d.switch[engineOf(v, piece, studio)] === "Skelp" ? d.second || {title: v.title, code: v.code, front: []} : null; };
const isSecond = (v, piece, studio) => !!secondOf(v, piece, studio);
// What a dial of it is called and does, for a curve ({label, hint, turns: it is a switch, idle: it does nothing as the voice is set}).
export function dialAbout(v, name, piece, studio) {
    const d = v.dials && v.dials.find((x) => x.name === name);
    if (!d) return {label: name};
    const nine = v.dials.some((x) => x.name === "engine") ? secondOf(v, piece, studio) : null, front = nine && nine.front.find(([n]) => n === name);
    const idle = d.mod === "hidden" || (!front && ((d.engine !== undefined && ![].concat(d.engine).includes(engineOf(v, piece, studio))) || (!!nine && !!d.switch && !d.mod)));
    return {label: front ? front[1] : name, hint: d.switch ? `${d.hint}: ${d.switch.map((x, i) => `${i} ${x}`).join(", ")}` : d.hint, turns: !!d.switch, idle};
}
export const voiceTitle = (v, piece, studio) => (secondOf(v, piece, studio) || v).title;

// Its sounds on the keyboard (keys.js), one to a key and the same in every octave: C to B are twelve keys, as it has twelve
// sounds. The drums are on the notes General MIDI gives them, brought into one octave; the pulse, the ride and the crash
// have the three keys left over. Map(0 to 11 from C: {def, stem, code, title}).
const KEYS = ["kick", "rim", "snare", "clap", "pulse", "lowtom", "hat", "midtom", "cowbell", "hightom", "open", "cymbal"];
export function drumKeys(kit, piece, studio) {
    return new Map(KEYS.flatMap((voice, i) => { const v = kit.voices.find((x) => x.voice === voice), as9 = v && secondOf(v, piece, studio); return v && piece.sounds.some((s) => s.stem === v.stem && s.def === v.def) ? [[i, {def: v.def, stem: v.stem, code: (as9 || v).code.split("/").pop(), title: (as9 || v).title}]] : []; }));
}

// A kit is one setting of all the mods (dials with `mod` in the card), kept in the track as ordinary values of the dials.
// So which one is on is read from them: the kit that most of them agree with, `changed` where some do not.
export const PLAIN = {id: "", name: "THE DUNT", family: "Kits", about: "Every mod at rest", set: {}};
export function kitNow(kit, piece, studio) {
    const mods = kit.voices.flatMap((v) => v.dials.filter((d) => d.mod).map((d) => { const base = (piece.defaults[v.def] || {})[d.name] ?? d.value; return {v: v.voice, d: d.name, base, now: ((studio.controls || {})[v.def] || {})[d.name] ?? base}; }));
    const agree = (k) => mods.filter((m) => Math.abs(((k.set[m.v] || {})[m.d] ?? m.base) - m.now) < 0.006).length;
    const best = [PLAIN, ...kit.kits].map((k) => ({k, n: agree(k)})).reduce((a, b) => b.n > a.n ? b : a);
    return {kit: best.k, changed: best.n < mods.length};
}
export function useKit(kit, k, ctx) {
    said.delete(kit.key);
    ctx.edit(`${k.name} kit on ${kit.title}`, () => {
        for (const v of kit.voices) {
            for (const d of v.dials.filter((x) => x.mod)) { const x = (k.set[v.voice] || {})[d.name]; if (x === undefined) delete ctx.controlsOf(v.def)[d.name]; else ctx.controlsOf(v.def)[d.name] = x; }
            ctx.tidyControls(v.def);
        }
    });
}

// The panel. `ctx`: {piece(), studio(), stem(), begin(), commit(label), edit(label, fn), controlsOf(def), tidyControls(def), live(def, control, value),
//   turn(kit, stems, on), hear(voice), hit(voice), choose(voice)}.
export function drawPanel(kit, ctx) {
    const piece = ctx.piece(), studio = ctx.studio(), off = removedOf(studio), on = kit.voices.filter((v) => !off.has(v.stem));
    const kits = [PLAIN, ...kit.kits], {kit: now, changed} = kitNow(kit, piece, studio), modsOn = flipped.has(kit.key), turns = switching.has(kit.key), browse = browsing.has(kit.key);
    // It wears the Skelp's colours with a kit that says so (`look`), or with its circuits in two of the three main drums.
    const nine = now.look === "skelp" || kit.voices.filter((v) => ["kick", "snare", "hat"].includes(v.voice) && isSecond(v, piece, studio)).length > 1;
    const box = el("section", {className: "face-panel dunt" + (nine ? " skelp" : ""), ariaLabel: `${kit.title}: its panel`});
    const show = el("button", {type: "button", className: "tr-led", title: `The kit: ${now.about}${now.from ? `. After ${now.from}` : ""}${changed ? " (with changes)" : ""}. ${kits.length > 1 ? "Press for all the kits. " : ""}Under it, the dial last turned`});
    const face = (a, b) => show.replaceChildren(el("b", {textContent: now.name + (changed ? "+" : "")}), el("span", {textContent: a}), el("span", {textContent: b}));
    const say = (a, b) => { said.set(kit.key, [a, b]); face(a, b); };
    face(...(said.get(kit.key) || [`${on.length} on`, ""]));
    show.setAttribute("aria-expanded", String(browse));
    if (kits.length > 1) show.addEventListener("click", () => { browse ? browsing.delete(kit.key) : browsing.add(kit.key); ctx.draw(); });
    const step = (by) => useKit(kit, kits[(kits.indexOf(now) + by + kits.length) % kits.length], ctx);
    const push = (text, title, run, lit) => { const p = el("button", {type: "button", className: "tr-push" + (lit ? " lit" : ""), title}, el("i"), el("span", {textContent: text})); p.addEventListener("click", run); return p; };
    box.append(el("div", {className: "tr-side"},
        el("div", {className: "tr-name"}, el("b", {textContent: "Drum machine"}), el("span", {textContent: nine ? kit.title.replace("Dunt", "Skelp") : kit.title})),
        el("div", {className: "tr-tools"}, show,
            kits.length > 1 && el("div", {className: "tr-kit"}, push("◂", "The kit before", () => step(-1)), push("▸", "The next kit", () => step(1))),
            push("MODS", modsOn ? "Back to the machine's own knobs" : "More knobs: pitch, sweep, ring, dirt and so on", () => { modsOn && !browse ? flipped.delete(kit.key) : flipped.add(kit.key); browsing.delete(kit.key); ctx.draw(); }, modsOn && !browse),
            push("ON/OFF", turns ? "The coloured buttons turn sounds on and off. Press for them to play the sounds" : "The coloured buttons play the sounds. Press for them to turn sounds on and off", () => { turns ? switching.delete(kit.key) : switching.add(kit.key); ctx.draw(); }, turns))));
    const tools = box.querySelectorAll(".tr-tools > .tr-push");
    tools[0].setAttribute("aria-pressed", String(modsOn && !browse)); tools[1].setAttribute("aria-pressed", String(turns));
    const cols = el("div", {className: "tr-cols"});
    for (const v of kit.voices) {
        const lit = !off.has(v.stem), own = piece.sounds.some((s) => s.stem === v.stem && s.def === v.def), defaults = piece.defaults[v.def] || {};
        const set = () => ((studio.controls || {})[v.def] || {}), col = el("div", {className: "tr-col" + (lit ? "" : " off") + (own ? "" : " other") + (lit && v.stem === ctx.stem() ? " chosen" : "")});
        col.dataset.def = v.def;
        // A switch says which of its two sounds the voice makes now.
        const as9 = secondOf(v, piece, studio), front = as9 && as9.front.length ? as9.front : null, title = as9 ? as9.title : v.title, code = as9 ? as9.code : v.code, flip = !as9 && v.dials.find((d) => d.switch && !d.mod), up = flip && (set()[flip.name] ?? defaults[flip.name] ?? flip.value) > 0.5, name = flip ? flip.switch[up ? 1 : 0] : title;
        const head = el("button", {type: "button", className: "tr-head", textContent: name, title: lit ? `Hear it and choose its channel (${v.stem})` : "It is off. Press to turn it on"});
        head.addEventListener("click", () => { if (lit) { ctx.choose(v); ctx.hear(v); } else ctx.turn(kit, [v.stem], true); });
        const dials = el("div", {className: "tr-dials" + (modsOn ? " mods" : front && front.length > 3 ? " fours" : "")});
        // Two circuits, chosen among the mods: a mod that only one of them has is shown with that one.
        const eng = v.dials.find((d) => d.name === "engine"), engine = engineOf(v, piece, studio);
        // (What the Skelp has on its front is there, under its own name for it, and not among the mods.)
        const called = new Map(front || []), list = modsOn ? v.dials.filter((x) => x.mod === true && !called.has(x.name) && (x.engine === undefined || [].concat(x.engine).includes(engine))) : front ? front.map(([n]) => v.dials.find((x) => x.name === n)) : v.dials.filter((x) => !x.mod && !(as9 && x.switch));
        for (const d of list) {
            const word = called.get(d.name) || d.name;
            // (A double click on a mod goes back to the kit's own setting of it.)
            const plain = defaults[d.name] ?? d.value, cur = set()[d.name], fallback = d.mod ? (now.set[v.voice] || {})[d.name] ?? plain : plain, label = `${d.name} of ${v.def}`;
            if (d === eng) {
                // One button for each engine it has.
                const b = el("div", {className: "tr-engine"}, ...d.switch.map((t, to) => {
                    const e = el("button", {type: "button", className: to === engine ? "on" : "", textContent: t, title: `${d.hint}: the ${t} circuit`});
                    e.setAttribute("aria-pressed", String(to === engine)); e.setAttribute("aria-label", `${title}: ${t} engine`);
                    e.addEventListener("click", () => {
                        if (to === engine) return;
                        say(`${code} engine`, t);
                        ctx.edit(`${t} engine on ${v.stem}`, () => { if (to === plain) { delete ctx.controlsOf(v.def).engine; ctx.tidyControls(v.def); } else ctx.controlsOf(v.def).engine = to; });
                        if (lit) ctx.hear(v);
                    });
                    return e;
                }));
                dials.append(b);
                continue;
            }
            if (d.switch) {
                const s = el("button", {type: "button", className: "tr-switch" + (up ? " up" : ""), title: `${d.hint}. Press to change it`}, el("em", {textContent: d.switch[1]}), el("i"), el("em", {textContent: d.switch[0]}));
                s.setAttribute("role", "switch"); s.setAttribute("aria-checked", String(!!up)); s.setAttribute("aria-label", `${v.title}: ${d.switch[1]}`);
                s.addEventListener("click", () => {
                    const to = up ? 0 : 1;
                    say(v.code, d.switch[to]);
                    ctx.edit(`${d.switch[to]} on ${v.stem}`, () => { if (to === fallback) { delete ctx.controlsOf(v.def)[d.name]; ctx.tidyControls(v.def); } else ctx.controlsOf(v.def)[d.name] = to; });
                    if (lit) ctx.hear(v);
                });
                dials.append(s);
                continue;
            }
            const tell = (x) => say(`${code} ${word}`, x.toFixed(1));
            const k = knob({label: word, min: d.lo, max: d.hi, value: cur, set: cur !== undefined, fallback, cap: d.mod && modsOn ? MOD : d.name === "level" ? LEVEL : CREAM, format: (x) => x.toFixed(1),
                onInput: (x) => { ctx.begin(); ctx.controlsOf(v.def)[d.name] = x; ctx.live(v.def, d.name, x); tell(x); },
                onChange: () => ctx.commit(label),
                onReset: () => { tell(fallback); ctx.edit(label, () => { if (fallback !== plain) ctx.controlsOf(v.def)[d.name] = fallback; else { delete ctx.controlsOf(v.def)[d.name]; ctx.tidyControls(v.def); } }); }});
            k.title = `${d.hint}. ${k.title}`;
            k.dataset.dial = d.name; k.dataset.called = `${code} ${word}`; // (for its curve: `curveAt` in main.js)
            dials.append(k);
        }
        if (!own) { dials.title = "This channel plays another sound now: its dials are below"; }
        const pad = el("button", {type: "button", className: "tr-pad" + (lit ? " lit" : ""), title: !turns ? `Play ${name}${lit ? "" : ". It is off: ON/OFF puts it in the track"}` : `${name}: ${lit ? "on. Press to take it out of the track; its notes and dials are kept" : "off. Press to put it in the track, on a channel of its own"}`}, el("i"));
        pad.style.setProperty("--pad", COLOUR[v.colour] || COLOUR.white);
        if (turns) pad.setAttribute("aria-pressed", String(lit));
        pad.setAttribute("aria-label", turns ? title : `Play ${title}`);
        pad.dataset.stem = v.stem;
        // (It plays as it is pressed, not as it is let go; a click with no pointer is the keyboard's.)
        if (!turns) pad.addEventListener("pointerdown", (e) => { if (e.button === 0) ctx.hit(v); });
        pad.addEventListener("click", (e) => { if (turns) ctx.turn(kit, [v.stem], !lit); else if (!e.detail) ctx.hit(v); });
        col.append(head, dials, el("div", {className: "tr-foot"}, pad, el("div", {className: "tr-plate", textContent: code})));
        cols.append(col);
    }
    if (browse) {
        // The kits, a column for each family, over the knobs. Choosing one leaves the page open, to try them one after another.
        const families = [...new Set(kits.map((k) => k.family || "Kits"))], page = el("div", {className: "tr-kits"});
        for (const f of families) page.append(el("div", {}, el("h4", {textContent: f}), ...kits.filter((k) => (k.family || "Kits") === f).map((k) => {
            const b = el("button", {type: "button", className: k === now ? "on" : "", title: `${k.about}${k.from ? `. After ${k.from}` : ""}`}, el("i"), el("span", {textContent: k.name + (k === now && changed ? "+" : "")}));
            b.setAttribute("aria-pressed", String(k === now));
            b.addEventListener("click", () => { if (k !== now || changed) useKit(kit, k, ctx); const v = on.find((x) => x.voice === "kick") || on[0]; if (v) ctx.hear(v); });
            return b;
        })));
        cols.classList.add("under");
        cols.append(page);
    }
    box.append(cols);
    return box;
}
