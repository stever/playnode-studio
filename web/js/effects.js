// effects.js — the Effects tab: the chosen channel's effects from left to right, in the order the sound goes through them,
// each a card; and the small slots for them on every strip of the Mixer. What they do is in fx.js, their sound in
// the server's list. An EQ or a compressor can listen to another channel (`key`): a bass that dips where and when the kick hits.
import {echoPanel} from "./panelthreap.js";
import {hallPanel} from "./panelkirk.js";
import {knob} from "./knob.js";
import {isGroupKey} from "./rows.js";
import {showMenu} from "./menu.js";
import {MIX, SHARED, isShared, RETURN_OF, LOOPS, placed, nameOf, Name, BANDS, chainOf, settings, response, squeeze, reach, curveKey, tidyCurves} from "./fx.js";
import {escapable} from "./float.js";

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const LIST_W = 150, LIST_LEAST = 120; // The width of the list of effects: the usual, and the least before it folds.
const SHORT = {eq: "EQ", comp: "Comp", echo: "Threap", hall: "Kirk"};
const PANELS = {echo: echoPanel, hall: hallPanel}; // Those with a front of their own.
const LO = 20, HI = 20000, TOP = 18, FLOOR = -84; // The graph: 20 Hz to 20 kHz, 18 dB up and down; its spectra from FLOOR to 0.
const hz = (v) => v >= 1000 ? `${Number((v / 1000).toFixed(v >= 9950 ? 0 : 1))}k` : v.toFixed(0);
const dB = (v) => `${v > 0.04 ? "+" : ""}${Math.abs(v) < 0.05 ? "0" : v.toFixed(1)}`;
const FORMAT = {Hz: (v) => v <= 0 ? "off" : hz(v), dB, Q: (v) => v.toFixed(1), ":1": (v) => `${v.toFixed(1)}:1`, s: (v) => v < 1 ? `${(v * 1000).toFixed(v < 0.01 ? 1 : 0)}ms` : `${v.toFixed(2)}s`, "": (v) => `${Math.round(v * 100)}%`};
const LOG = new Set(["Hz", "Q", ":1", "s"]);

// A short Fourier transform of real samples, windowed: levels in dB, bin by bin.
const N = 8192, WINDOW = Float32Array.from({length: N}, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
function levels(x) {
    const re = new Float32Array(N), im = new Float32Array(N);
    for (let i = 0, j = 0; i < N; i++) {
        re[j] = x[i] * WINDOW[i];
        let m = N >> 1;
        while (m >= 1 && j & m) { j ^= m; m >>= 1; }
        j |= m;
    }
    for (let size = 2; size <= N; size *= 2) {
        const half = size / 2, a = -2 * Math.PI / size, wr = Math.cos(a), wi = Math.sin(a);
        for (let s = 0; s < N; s += size) {
            let cr = 1, ci = 0;
            for (let k = s; k < s + half; k++) {
                const r = re[k + half] * cr - im[k + half] * ci, i = re[k + half] * ci + im[k + half] * cr;
                re[k + half] = re[k] - r; im[k + half] = im[k] - i; re[k] += r; im[k] += i;
                const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
            }
        }
    }
    const out = new Float32Array(N / 2);
    for (let i = 0; i < out.length; i++) out[i] = 10 * Math.log10((re[i] * re[i] + im[i] * im[i]) * (16 / (N * N)) + 1e-12);
    return out;
}

export class Effects {
    // ctx: {spec(), problem(), piece(), studio(), stem(), choose(stem), channels(), colour(stem), engine, begin(), commit(label), cancel(), show(), entry(), automate(stem, key)}
    constructor(box, ctx) {
        this.box = box;
        this.ctx = ctx;
        this.mix = false;    // Or the whole mix, the echo or the reverb (SHARED) where that is shown, not the chosen channel.
        this.bands = {};     // The band chosen on each EQ: effect id -> band.
        this.cards = [];
        this.slots = new Map();
        this.list = {w: null, folded: false}; // The list of effects at the left: its width (null: the usual), and whether it is folded away.
        try { const was = JSON.parse(localStorage.getItem("studio.fxlist") || "{}"); this.list = {w: was.w ?? null, folded: !!was.folded}; } catch (e) { /* the usual width */ }
        new ResizeObserver(() => this.fit()).observe(box);
        this.held = {};      // Spectra falling back slowly: channel -> levels.
    }
    get stem() { if (isGroupKey(this.mix) && !this.ctx.groups().some((g) => g.key === this.mix)) this.mix = false; return this.mix || this.ctx.stem(); } // (a group may have gone)
    name(stem) { return nameOf(this.ctx.studio(), stem); }
    // The channels that can be listened to, the kick (the first) first.
    keys(stem) { const all = this.ctx.piece().stems.slice(0, 30), here = new Set(this.ctx.channels()); return all.filter((s) => s !== stem && here.has(s)); }
    // The kick, by its name, or else the channel the others duck under; none for the kick itself or for the whole mix.
    kick(stem) {
        const stems = this.ctx.piece().stems, all = this.ctx.channels().filter((s) => stems.includes(s)), k = all.find((s) => /^(bd|kick|bass ?drum)/i.test(s)) || stems[0];
        const g = this.ctx.groups().find((x) => x.key === stem); // (nor for a group that it is in)
        return stem !== MIX && k !== stem && !(g && g.rows.includes(k)) && this.keys(stem).includes(k) ? k : null;
    }

    // ---- changes ----
    edit(label, fn) { this.ctx.begin(); this.ctx.keepGroups(); fn(this.ctx.studio()); this.ctx.commit(label); }
    // An echo or a reverb put where the channels send to begins with what suits it there.
    usual(stem, type) {
        if (!(stem in RETURN_OF) || !LOOPS.has(type)) return null;
        const own = (this.ctx.returns() || {})[stem];
        return own && own.type === type ? {...own.set} : type === "echo" ? {echo: 0.5} : {mix: 0.5};
    }
    // The machine that takes the place of the mixer's own echo or reverb.
    vintage(stem) { const own = (this.ctx.returns() || {})[stem]; return own && !placed(this.ctx.studio(), stem) ? own : null; }
    add(stem, d) {
        const own = this.usual(stem, d.type);
        if (own && !d.set) d = {...d, set: own};
        const id = "f" + Math.random().toString(36).slice(2, 8);
        this.edit(`${SHORT[d.type]} on ${this.name(stem)}`, (s) => { const all = s.effects || (s.effects = {}); (all[stem] || (all[stem] = [])).push({type: d.type, id, ...d}); });
        return id;
    }
    // An EQ that takes the kick's low end out of this channel while the kick sounds; its bell is then dragged to where the kick is.
    room(stem) {
        const key = this.kick(stem), id = this.add(stem, {type: "eq", key, set: {b1Hz: 60, b1Q: 0.9, b1Key: -8}});
        this.bands[id] = "b1";
        this.draw();
    }
    remove(stem, id) {
        this.edit(`Take an effect off ${this.name(stem)}`, (s) => {
            s.effects[stem] = s.effects[stem].filter((d) => d.id !== id);
            if (!s.effects[stem].length) delete s.effects[stem];
            if (!Object.keys(s.effects).length) delete s.effects;
            tidyCurves(s);
        });
    }
    move(stem, id, to) {
        this.edit(`Order of the effects on ${this.name(stem)}`, (s) => {
            const list = s.effects[stem], from = list.findIndex((d) => d.id === id), [d] = list.splice(from, 1);
            list.splice(to > from ? to - 1 : to, 0, d);
        });
    }
    toggle(stem, d) { this.edit(`${SHORT[d.type]} of ${this.name(stem)} ${d.off ? "on" : "off"}`, () => { if (d.off) delete d.off; else d.off = true; }); }
    put(d, k, v) {
        const p = this.ctx.spec()[d.type].params[k];
        if (!d.set) d.set = {};
        d.set[k] = Math.round(Math.min(p[2], Math.max(p[1], v)) * 1e4) / 1e4;
        this.ctx.engine.syncEffects();
    }
    addItems(stem) {
        const kick = this.kick(stem), has = this.ctx.spec() || {};
        return [has.eq && {label: "Add an EQ", tip: "An equaliser: turns chosen pitches up or down", run: () => { this.add(stem, {type: "eq"}); this.open(stem); }},
            has.comp && {label: "Add a compressor", tip: "A compressor: evens out the loud and the quiet, or ducks under another channel", run: () => { this.add(stem, {type: "comp"}); this.open(stem); }},
            has.echo && {label: "Add The Threap", tip: "A tape echo with springs: three heads, overload and a tape that wavers. A threap is Scots for saying a thing over and over", run: () => { this.add(stem, {type: "echo"}); this.open(stem); }},
            has.hall && {label: "Add The Kirk", tip: "A digital reverb: halls, plates, a chamber and a room. A kirk is a church", run: () => { this.add(stem, {type: "hall"}); this.open(stem); }},
            has.eq && kick && {label: `Make room for ${kick}`, tip: "An EQ that dips on this channel only while the kick sounds, where the kick is", run: () => { this.room(stem); this.open(stem); }}].filter(Boolean);
    }
    menu(e, stem, d) {
        const list = chainOf(this.ctx.studio(), stem), at = list.indexOf(d);
        showMenu(e, [{label: "On", on: !d.off, run: () => this.toggle(stem, d)}, null,
            {label: "Move left", off: at === 0, run: () => this.move(stem, d.id, at - 1)}, {label: "Move right", off: at === list.length - 1, run: () => this.move(stem, d.id, at + 2)}, null,
            {label: "Back to its usual settings", off: !d.set, run: () => this.edit(`${SHORT[d.type]} of ${this.name(stem)} as it comes`, () => { const own = this.usual(stem, d.type); if (own) d.set = own; else delete d.set; })},
            {label: `Delete ${this.ctx.spec()[d.type].title}`, danger: true, run: () => this.remove(stem, d.id)}]);
    }
    curveItems(stem, d) {
        const own = (this.ctx.entry() || {}).auto || {};
        return Object.entries(this.ctx.spec()[d.type].curves || {}).map(([k, [label]]) => ({label: label[0].toUpperCase() + label.slice(1), key: k === "feed" || (k === "input" && d.type === "echo") ? "what goes in: throws one hit" : "", on: !!(own[curveKey(d, k)] || []).length, run: () => this.ctx.automate(stem, curveKey(d, k))}));
    }
    open(stem) { this.mix = isShared(stem) && stem; if (!this.mix) this.ctx.choose(stem); this.ctx.show(); this.draw(); }

    // ---- the tab ----
    draw() {
        if (this.busy) return; // A dial or a point is being dragged: it draws itself.
        const box = this.box, piece = this.ctx.piece(), scroll = this.chainEl ? this.chainEl.scrollLeft : 0, down = this.sideEl ? this.sideEl.scrollTop : 0;
        this.drawSlots();
        // Machines whose settings alone have changed are left standing and only shown again: made anew, they would flash each time
        // a control is let go. (After an Undo the effects are other objects, and all is drawn.)
        const now = piece && this.ctx.spec() ? chainOf(this.ctx.studio(), this.stem) : [], what = JSON.stringify([this.stem, this.name(this.stem), this.ctx.channels(), this.ctx.channels().map((s) => this.name(s)), now.map((d) => [d.id, d.off])]);
        if (now.length && what === this.drawn && this.cards.length === now.length && this.cards.every((u, i) => u.again && u.d === now[i] && u.card.isConnected)) { for (const u of this.cards) { u.again(); u.follows(); } return; }
        this.drawn = what;
        box.replaceChildren();
        this.cards = [];
        if (!piece) return;
        if (!this.ctx.spec()) { box.append(el("div", "note-only fx-empty", this.ctx.problem() || "Loading the effects…")); return; }
        const stem = this.stem, list = chainOf(this.ctx.studio(), stem), side = this.sideEl = el("div", "fx-side");
        const pick = el("select");
        pick.title = "The channel whose effects these are";
        for (const s of this.ctx.channels()) pick.append(new Option(this.name(s), s));
        for (const g of this.ctx.groups()) pick.append(new Option(`${g.name} (group)`, g.key));
        for (const s of Object.keys(SHARED)) if (s === MIX || (this.ctx.returns() && piece.returns[RETURN_OF[s]])) pick.append(new Option(Name(this.name(s)), s));
        pick.value = stem;
        pick.addEventListener("change", () => { this.mix = isShared(pick.value) && pick.value; if (this.mix) this.draw(); else this.ctx.choose(pick.value); });
        side.append(pick);
        if (stem in RETURN_OF) {
            const b = el("button", "", "Rename…");
            b.title = "Another name for this return track, here and on every channel's send to it";
            b.addEventListener("click", () => this.ctx.rename(RETURN_OF[stem]));
            side.append(b);
        }
        for (const item of this.addItems(stem).filter(Boolean)) {
            const b = el("button", "", item.label.replace(/^Add (an? )?/, "+ ").replace("compressor", "Compressor").replace(/^Make/, "+ Make"));
            b.title = item.tip;
            b.addEventListener("click", item.run);
            side.append(b);
        }
        const chain = this.chainEl = el("div", "fx-chain");
        list.forEach((d, i) => { if (i) chain.append(el("div", "fx-arrow", "›")); chain.append(this.card(stem, d)); });
        if (!list.length && stem in RETURN_OF) chain.append(el("div", "note-only fx-empty", placed(this.ctx.studio(), stem) ? `Nothing is on ${this.name(stem)}, so it is silent. What every channel's ${this.name(stem)} dial sends here goes through the effects put on it.` : `This is what every channel's ${this.name(stem)} dial sends to: now the mixer's own ${RETURN_OF[stem] === "echo" ? "echo" : "reverb"}. A machine put here takes its place; an EQ or a compressor goes before it.`));
        else if (!list.length) chain.append(el("div", "note-only fx-empty", `No effects on ${this.name(stem)}. An EQ shapes its tone and a compressor evens it out; the others are an echo and a reverb. The first two can listen to another channel, so that this one makes way when the kick hits.`));
        else chain.append(el("div", "fx-arrow dim", stem === MIX ? "› master" : stem in SHARED ? "› the mix" : "› fader"));
        box.append(side, ...this.listBar(), chain);
        this.fit();
        chain.scrollLeft = scroll; side.scrollTop = down;
    }

    // ---- the width of the list: dragged, folded and kept as the list of instruments is (main.js) ----
    listFit(w) { return Math.max(LIST_LEAST, Math.min(w, 640, this.box.clientWidth / 2 || 640)); }
    get listW() { return Math.round(this.listFit(this.list.w ?? LIST_W)); }
    sizeList(list) {
        this.list = list; this.fit();
        try { localStorage.setItem("studio.fxlist", JSON.stringify(list)); } catch (e) { /* not kept */ }
    }
    setList(w, before) { this.sizeList(w < 70 ? {w: before, folded: true} : {w: this.listFit(w), folded: false}); }
    listBar() {
        const strip = el("button", "fx-strip", "▸"), bar = el("div", "fx-splitter");
        strip.type = "button"; strip.title = "Open the list of effects"; strip.setAttribute("aria-label", strip.title);
        strip.addEventListener("click", () => this.sizeList({...this.list, folded: false}));
        bar.tabIndex = 0; bar.title = "Drag to resize the list of effects. Double click for the usual width.";
        for (const [k, v] of [["role", "separator"], ["aria-orientation", "vertical"], ["aria-label", "Width of the list of effects"]]) bar.setAttribute(k, v);
        bar.addEventListener("pointerdown", (e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            const x = e.clientX, was = {...this.list}, w = was.folded ? 0 : this.listW;
            bar.setPointerCapture(e.pointerId);
            bar.classList.add("dragging");
            const move = (ev) => { if (ev.clientX !== x) this.setList(w + ev.clientX - x, was.w); };
            const up = () => { bar.classList.remove("dragging"); bar.removeEventListener("pointermove", move); bar.removeEventListener("lostpointercapture", up); };
            bar.addEventListener("pointermove", move); bar.addEventListener("lostpointercapture", up);
            escapable(() => { up(); this.sizeList(was); });
        });
        bar.addEventListener("dblclick", () => this.sizeList({w: null, folded: false}));
        bar.addEventListener("keydown", (e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault(); e.stopPropagation();
            const more = e.key === "ArrowRight", w = this.listW;
            this.setList(this.list.folded ? (more ? LIST_LEAST : 0) : w === LIST_LEAST && !more ? 0 : w + (more ? 24 : -24), this.list.w);
        });
        return [strip, bar];
    }

    // The machines' fronts as large as the tab has room for. It is measured on the tab, which no scrollbar inside it changes, with
    // the place of one always left, and set before anything is shown: else they jump at every change, or never settle.
    fit() {
        this.box.classList.toggle("list-folded", this.list.folded);
        this.box.style.setProperty("--fx-list", `${this.listW}px`);
        const w = this.box.clientWidth - (this.list.folded ? 28 : this.listW) - 60, h = this.box.clientHeight - 66;
        if (h > 0) this.box.style.setProperty("--front", Math.floor(Math.min(1.6, Math.max(0.8, Math.min(h / 296, w / 880))) * 100) / 100);
    }

    card(stem, d) {
        const spec = this.ctx.spec()[d.type], card = el("div", `fx-card ${d.type}${PANELS[d.type] ? " machine" : ""}${d.off ? " off" : ""}`), head = el("div", "fx-head"), ui = {stem, d, card, v: settings(this.ctx.spec(), d), log: []};
        card.dataset.fx = d.id; // (for the curves of its knobs: `curveAt` in main.js)
        const on = el("button", "fx-on" + (d.off ? "" : " on"));
        on.title = d.off ? "Off: the sound passes unchanged. Click to turn it on" : "On. Click to hear the channel without it";
        on.setAttribute("aria-label", "On"); on.setAttribute("aria-pressed", String(!d.off));
        on.addEventListener("click", () => this.toggle(stem, d));
        const listens = el("label", "fx-key", "Listens to "), key = el("select");
        key.append(new Option(d.type === "eq" ? "nothing" : "itself", ""));
        for (const s of this.keys(stem)) key.append(new Option(this.name(s), s));
        if (d.key && !this.keys(stem).includes(d.key)) key.append(new Option(`${this.name(d.key)} (deleted)`, d.key));
        key.value = d.key || "";
        key.title = d.type === "eq" ? "With a channel here, each band can move while that channel sounds" : "With a channel here, that channel's level turns this one down";
        key.addEventListener("change", () => this.edit(`${SHORT[d.type]} of ${this.name(stem)} listens to ${key.value ? this.name(key.value) : d.type === "eq" ? "nothing" : "itself"}`, () => { if (key.value) d.key = key.value; else delete d.key; }));
        listens.append(key);
        const x = el("button", "fx-x", "✕");
        x.title = "Take it off (Undo brings it back)";
        x.addEventListener("click", () => this.remove(stem, d.id));
        ui.now = el("span", "fx-now");
        // Its knobs drawn as curves, in the Notes tab's lane. The button tells which of them have one, in any section.
        const auto = el("button", "fx-auto");
        auto.addEventListener("click", (e) => showMenu(e, this.curveItems(stem, d)));
        ui.follows = () => {
            const has = Object.entries(spec.curves || {}).filter(([k]) => (this.ctx.studio().sections || []).some((s) => s.auto && (s.auto[curveKey(d, k)] || []).length)).map(([, c]) => c[0]);
            auto.textContent = has.length ? `Automated: ${has.length > 2 ? `${has.length} knobs` : has.join(" and ")}` : "Automate";
            auto.classList.toggle("has", !!has.length);
            auto.title = has.length ? `Drawn as curves: ${has.join("; ")}. Where a section has the curve, it has the say and not the knob. Click for the knobs` : "Draw how a knob moves through the section";
        };
        ui.follows();
        head.append(on, el("b", "", spec.title), ...(spec.presets ? [this.picker(ui, spec)] : []), ui.now, ...(PANELS[d.type] ? [] : [listens]), auto, x);
        head.title = "Drag to change the order; right click for more";
        head.addEventListener("pointerdown", (e) => this.dragCard(e, ui));
        head.addEventListener("contextmenu", (e) => this.menu(e, stem, d));
        if (PANELS[d.type]) { card.append(head, PANELS[d.type](this, ui)); this.cards.push(ui); return card; }
        if (!Object.keys(this.ctx.spec()[d.type].params).length) { card.append(head, el("p", "fx-none", spec.about)); this.cards.push(ui); return card; } // (one with no settings of its own)
        const graph = ui.graph = el("canvas", "fx-graph");
        card.append(head, graph);
        (d.type === "eq" ? this.eq : this.comp).call(this, ui);
        this.cards.push(ui);
        return card;
    }

    // The presets of a machine that has them (`presets` and, for their order, `groups` in the list of effects), in its card's bar: the name of the one in
    // use, a list of them all, and arrows to the one before and the next, round and round. The effect keeps its preset's name in `from`, only
    // so that the name can still be shown once a knob has been moved ("…, changed"); what is heard is all in `set`.
    picker(ui, spec) {
        const {d, stem} = ui, box = el("span", "fx-pick"), list = el("select"), other = new Option("", "~"), PLAIN = "As it comes", names = [PLAIN, ...Object.values(spec.groups).flat()], round = (v) => Math.round(v * 1e4) / 1e4;
        const is = (name) => { const want = name === PLAIN ? {} : spec.presets[name]; return !!want && Object.entries(spec.params).every(([k, p]) => Math.abs(round((d.set || {})[k] ?? p[0]) - round(want[k] ?? p[0])) < 1e-6); };
        // Which it is (or was, before it was changed), and whether it still is.
        const now = () => { const same = d.from && is(d.from) ? d.from : names.find(is); return same ? [same, true] : [names.includes(d.from) ? d.from : null, false]; };
        const take = (name) => {
            this.edit(`${name} on ${this.name(stem)}'s ${SHORT[d.type]}`, () => {
                delete d.set; delete d.from;
                if (name !== PLAIN) { d.from = name; const p = spec.params; d.set = Object.fromEntries(Object.entries(spec.presets[name]).map(([k, v]) => [k, round(Math.min(p[k][2], Math.max(p[k][1], v)))])); }
                this.ctx.engine.syncEffects();
            });
            if (ui.again) ui.again();
        };
        const step = (by) => { const [name, same] = now(), at = names.indexOf(name); take(names[at < 0 ? (by > 0 ? 1 : names.length - 1) : !same && by < 0 ? at : (at + by + names.length) % names.length]); }; // (back from a changed one: to it as it was)
        const arrow = (text, tip, by) => { const b = el("button", "", text); b.type = "button"; b.title = tip; b.setAttribute("aria-label", tip); b.addEventListener("click", () => step(by)); return b; };
        other.hidden = true; list.append(other, new Option(PLAIN, PLAIN)); list.setAttribute("aria-label", "Preset"); list.title = "Presets. One takes the place of all its knobs; Undo brings those back";
        for (const [label, all] of Object.entries(spec.groups)) { const g = el("optgroup"); g.label = label; g.append(...all.map((n) => new Option(n, n))); list.append(g); }
        list.addEventListener("change", () => take(list.value));
        ui.named = () => { const [name, same] = now(); other.textContent = name ? `${name}, changed` : "Settings of its own"; list.value = same ? name : "~"; box.classList.toggle("changed", !same); };
        ui.named();
        box.append(arrow("◀", "The preset before", -1), list, arrow("▶", "The next preset", 1));
        return box;
    }
    // One dial. `more`: {hidden label text, title}.
    dial(ui, k, label, title) {
        const {d, stem} = ui, p = this.ctx.spec()[d.type].params[k], cut = k === "lowcut" || k === "highcut";
        const [lo, hi] = cut ? (k === "lowcut" ? [LO, p[2]] : [1000, HI]) : [p[1], p[2]];
        const shown = cut && !(d.set || {})[k] ? (k === "lowcut" ? lo : hi) : undefined;
        const value = (v) => cut && (k === "lowcut" ? v <= lo * 1.01 : v >= hi * 0.995) ? 0 : v; // A cut at its end is off.
        const kn = knob({label, min: lo, max: hi, value: shown ?? ui.v[k], set: (d.set || {})[k] !== undefined, fallback: shown ?? (cut ? (k === "lowcut" ? lo : hi) : p[0]), log: LOG.has(p[3]),
            format: (v) => FORMAT[p[3]](cut ? value(v) : v),
            onInput: (v) => { this.busy = true; this.ctx.begin(); this.put(d, k, value(v)); ui.v = settings(this.ctx.spec(), d); this.paint(ui); },
            onChange: () => { this.busy = false; this.ctx.commit(`${label} of ${this.name(stem)}'s ${SHORT[d.type]}`); },
            onReset: () => { this.busy = false; this.edit(`${label} of ${this.name(stem)}'s ${SHORT[d.type]}`, () => { if (d.set) { delete d.set[k]; if (!Object.keys(d.set).length) delete d.set; } }); }});
        if (title) kn.title = `${title}. ${kn.title}`;
        kn.dataset.dial = k;
        return kn;
    }

    // ---- the equaliser ----
    eq(ui) {
        const {d, stem, card} = ui, bands = el("div", "fx-bands"), row = el("div", "fx-dials");
        const band = () => this.bands[d.id] || (this.bands[d.id] = "b1");
        const dials = () => {
            const b = band(), kn = [], cut = b === "lowcut" || b === "highcut";
            for (const x of bands.children) x.classList.toggle("on", x.dataset.band === b);
            if (cut) kn.push(this.dial(ui, b, "Freq", "What is beyond this pitch is taken away"));
            else {
                kn.push(this.dial(ui, b + "Hz", "Freq"), this.dial(ui, b + "Db", "Gain"));
                if (b[0] === "b") kn.push(this.dial(ui, b + "Q", "Narrow", "How narrow the band is"));
                if (d.key) { const k = this.dial(ui, b + "Key", `On ${this.name(d.key)}`, `How much this band moves while ${this.name(d.key)} sounds`); k.classList.add("keyed"); kn.push(k); }
            }
            const rest = el("div", "fx-rest");
            if (d.key) rest.append(this.dial(ui, "thresh", "Sensitivity", `How loud ${this.name(d.key)} has to be: turn it down and quieter hits count`), this.dial(ui, "release", "Let go", "How long it takes to come back after the hit"));
            rest.append(this.dial(ui, "gain", "Output"));
            row.replaceChildren(...kn, rest);
        };
        for (const [b, label] of BANDS) {
            const x = el("button", "small", label);
            x.dataset.band = b;
            x.addEventListener("click", () => { this.bands[d.id] = b; dials(); this.paint(ui); });
            bands.append(x);
        }
        card.append(bands, row);
        dials();
        const c = ui.graph;
        c.title = "Drag a point to shape the tone. Double click a point to put it flat, or an empty place for a new one. The wheel on the chosen point makes it narrower or wider.";
        const at = (e) => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
        const near = (e) => { const [x, y] = at(e); return this.points(ui).map((p) => ({...p, far: Math.hypot(p.x - x, p.y - y)})).filter((p) => p.far < 14).sort((a, b) => a.far - b.far || (b.band === band()) - (a.band === band()))[0]; };
        const xHz = (x) => LO * (HI / LO) ** Math.min(1, Math.max(0, x / c.clientWidth)), yDb = (y) => (1 - 2 * y / c.clientHeight) * TOP;
        c.addEventListener("pointerdown", (e) => {
            const p = e.button === 0 && near(e);
            if (!p) return;
            e.preventDefault();
            this.bands[d.id] = p.band;
            dials(); this.paint(ui);
            const start = at(e), dx = p.x - start[0], dy = p.y - start[1];
            let moved = false;
            const move = (ev) => {
                const [x, y] = at(ev);
                if (!moved && Math.hypot(x - start[0], y - start[1]) < 3) return;
                moved = this.busy = true;
                this.ctx.begin();
                const f = xHz(x + dx), g = yDb(y + dy);
                if (p.keyed) this.put(d, p.band + "Key", g - ui.v[p.band + "Db"]);
                else if (p.band === "lowcut") this.put(d, "lowcut", f < 21 ? 0 : f);
                else if (p.band === "highcut") this.put(d, "highcut", f > 19500 ? 0 : f);
                else { this.put(d, p.band + "Hz", f); if (!ev.shiftKey) this.put(d, p.band + "Db", Math.abs(g) < 0.3 ? 0 : g); }
                ui.v = settings(this.ctx.spec(), d);
                dials(); this.paint(ui);
            };
            const up = () => {
                window.removeEventListener("pointermove", move);
                for (const t of ["pointerup", "pointercancel"]) window.removeEventListener(t, up);
                if (moved) { this.busy = false; this.ctx.commit(`EQ of ${this.name(stem)}`); }
            };
            window.addEventListener("pointermove", move);
            for (const t of ["pointerup", "pointercancel"]) window.addEventListener(t, up);
        });
        c.addEventListener("pointermove", (e) => { c.style.cursor = near(e) ? "grab" : "default"; });
        c.addEventListener("dblclick", (e) => {
            const p = near(e), own = (b) => (b === "lowcut" || b === "highcut") ? [b] : [b + "Hz", b + "Db", b + "Q", b + "Key"];
            if (p) { this.edit(`EQ of ${this.name(stem)}: a band flat`, () => { for (const k of p.keyed ? [p.band + "Key"] : own(p.band)) if (d.set) delete d.set[k]; }); return; }
            const free = ["b1", "b2", "b3"].find((b) => !ui.v[b + "Db"] && !ui.v[b + "Key"]);
            if (!free) return;
            const [x, y] = at(e);
            this.bands[d.id] = free;
            this.edit(`EQ of ${this.name(stem)}: a new band`, () => { this.put(d, free + "Hz", xHz(x)); this.put(d, free + "Db", yDb(y)); });
        });
        c.addEventListener("wheel", (e) => {
            const p = near(e), b = band();
            if (!p || p.band !== b || b[0] !== "b") return;
            e.preventDefault();
            this.busy = true;
            this.ctx.begin();
            this.put(d, b + "Q", ui.v[b + "Q"] * 1.12 ** -Math.sign(e.deltaY));
            ui.v = settings(this.ctx.spec(), d);
            dials(); this.paint(ui);
            clearTimeout(ui.wheel);
            ui.wheel = setTimeout(() => { this.busy = false; this.ctx.commit(`EQ of ${this.name(stem)}`); }, 400);
        }, {passive: false});
    }
    // Where each band's point stands on the graph, and the point of how far the chosen one moves with its key.
    points(ui) {
        const {d, v, graph: c} = ui, w = c.clientWidth, h = c.clientHeight, X = (f) => Math.log(f / LO) / Math.log(HI / LO) * w, Y = (g) => h / 2 - g / TOP * h / 2;
        const out = BANDS.map(([b, label]) => b === "lowcut" ? {band: b, label: "", x: Math.max(7, X(v.lowcut || LO)), y: h / 2, idle: !v.lowcut}
            : b === "highcut" ? {band: b, label: "", x: Math.min(w - 7, X(v.highcut || HI)), y: h / 2, idle: !v.highcut}
            : {band: b, label: b[0] === "b" ? label : label[0], x: X(v[b + "Hz"]), y: Y(v[b + "Db"]), idle: !v[b + "Db"] && !v[b + "Key"]});
        const b = this.bands[d.id];
        if (d.key && b && b !== "lowcut" && b !== "highcut" && v[b + "Key"]) out.push({band: b, keyed: true, label: "", x: X(v[b + "Hz"]), y: Math.min(h - 6, Math.max(6, Y(v[b + "Db"] + v[b + "Key"])))});
        return out;
    }

    // ---- the compressor ----
    comp(ui) {
        const {d, stem} = ui, row = el("div", "fx-dials"), who = d.key ? this.name(d.key) : "it";
        for (const [k, label, title] of [["thresh", "Threshold", `Above this level ${who} turns the channel down`], ["ratio", "Ratio", "How hard: at 4:1, 4 dB over comes out as 1"], ["attack", "Attack", "How fast it clamps down: slower lets the hit through"],
            ["release", "Release", "How long it takes to let go"], ["gain", "Makeup", "Level put back afterwards"], ["mix", "Mix", "How much of the compressed sound: less leaves some of it as it was"]]) row.append(this.dial(ui, k, label, title));
        ui.card.append(row);
        const c = ui.graph;
        c.title = "Left: level in against level out. Right: the level it hears, and in orange what it takes off. Drag up or down to set the threshold.";
        c.addEventListener("pointerdown", (e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            const y0 = e.clientY, t0 = ui.v.thresh;
            let moved = false;
            const move = (ev) => {
                if (!moved && Math.abs(ev.clientY - y0) < 3) return;
                moved = this.busy = true;
                this.ctx.begin();
                this.put(d, "thresh", t0 - (ev.clientY - y0) / c.clientHeight * 60);
                ui.v = settings(this.ctx.spec(), d);
                row.replaceChild(this.dial(ui, "thresh", "Threshold"), row.firstChild);
                this.paint(ui);
            };
            const up = () => { window.removeEventListener("pointermove", move); for (const t of ["pointerup", "pointercancel"]) window.removeEventListener(t, up); if (moved) { this.busy = false; this.ctx.commit(`Threshold of ${this.name(stem)}'s Comp`); } };
            window.addEventListener("pointermove", move);
            for (const t of ["pointerup", "pointercancel"]) window.addEventListener(t, up);
        });
    }

    // A card dragged by its head to another place in the chain.
    dragCard(e, ui) {
        if (e.button !== 0 || e.target.closest("button, select")) return;
        const x0 = e.clientX, all = this.cards;
        let place = null;
        const clear = () => all.forEach((u) => u.card.classList.remove("before", "after"));
        const move = (ev) => {
            if (place === null && Math.abs(ev.clientX - x0) < 6) return;
            clear();
            ui.card.classList.add("moving");
            place = all.findIndex((u) => { const r = u.card.getBoundingClientRect(); return ev.clientX < r.left + r.width / 2; });
            if (place < 0) place = all.length;
            if (place < all.length) all[place].card.classList.add("before"); else all[all.length - 1].card.classList.add("after");
        };
        const up = (ev) => {
            window.removeEventListener("pointermove", move);
            for (const t of ["pointerup", "pointercancel"]) window.removeEventListener(t, up);
            clear(); ui.card.classList.remove("moving");
            const at = all.indexOf(ui);
            if (ev.type === "pointerup" && place !== null && place !== at && place !== at + 1) this.move(ui.stem, ui.d.id, place);
        };
        window.addEventListener("pointermove", move);
        for (const t of ["pointerup", "pointercancel"]) window.addEventListener(t, up);
    }

    // ---- drawing, every frame while the tab is open ----
    frame() {
        for (const ui of this.cards) if (ui.card.isConnected) this.paint(ui);
    }
    spectrum(stem) {
        const was = this.held[stem], x = this.ctx.engine.samples(stem, N);
        const now = x ? levels(x) : null;
        if (!now) return was && was.on ? was.on : null;
        const v = was ? was.on : now.slice();
        if (was) for (let i = 0; i < v.length; i++) v[i] = Math.max(now[i], v[i] - 1.2);
        this.held[stem] = {on: v};
        return v;
    }
    paint(ui) {
        if (ui.paint) { ui.paint(this.ctx.engine.effectMeter(ui.stem, ui.d.id)); return; }
        const c = ui.graph, w = c.clientWidth, h = c.clientHeight, dpr = window.devicePixelRatio || 1;
        if (!w || !h) return;
        if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
        const g = c.getContext("2d"), m = this.ctx.engine.effectMeter(ui.stem, ui.d.id);
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, w, h);
        g.font = "10px system-ui, sans-serif";
        (ui.d.type === "eq" ? this.paintEq : this.paintComp).call(this, ui, g, w, h, ui.d.off ? null : m);
    }
    paintEq(ui, g, w, h, m) {
        const {d, v, stem} = ui, X = (f) => Math.log(f / LO) / Math.log(HI / LO) * w, Y = (x) => h / 2 - x / TOP * h / 2;
        g.lineWidth = 1;
        for (const f of [30, 40, 50, 60, 70, 80, 90, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000]) {
            const main = f === 100 || f === 1000 || f === 10000;
            g.strokeStyle = main ? "#3a3a40" : "#232327";
            g.beginPath(); g.moveTo(X(f), 0); g.lineTo(X(f), h); g.stroke();
            if (main) { g.fillStyle = "#77777d"; g.fillText(hz(f), X(f) + 3, h - 4); }
        }
        for (const x of [-12, -6, 0, 6, 12]) {
            g.strokeStyle = x ? "#232327" : "#45454c";
            g.beginPath(); g.moveTo(0, Y(x)); g.lineTo(w, Y(x)); g.stroke();
            if (x) { g.fillStyle = "#77777d"; g.fillText(dB(x).replace(".0", ""), 3, Y(x) - 2); }
        }
        // Behind the curve, what the listened-to channel and this one sound like now.
        const spectrum = (s, fill, line) => {
            const y = this.spectrum(s);
            if (!y) return;
            const bin = this.ctx.engine.ctx.sampleRate / N;
            g.beginPath(); g.moveTo(0, h);
            for (let x = 0; x <= w; x += 2) {
                const a = LO * (HI / LO) ** (x / w) / bin, b = LO * (HI / LO) ** ((x + 2) / w) / bin;
                let top = -120;
                if (b - a < 1) { const i = Math.floor(a); top = y[i] + (y[i + 1] - y[i]) * (a - i); } else for (let i = Math.floor(a); i < b && i < y.length; i++) top = Math.max(top, y[i]);
                g.lineTo(x, h - Math.max(0, Math.min(1, (top + 3 * Math.log2(Math.max(1, a * bin / 100)) - FLOOR) / -FLOOR)) * h); // Tilted 3 dB an octave, so that the top is seen.
            }
            g.lineTo(w, h); g.closePath();
            g.globalAlpha = fill; g.fillStyle = this.ctx.colour(s); g.fill();
            if (line) { g.globalAlpha = 0.7; g.strokeStyle = this.ctx.colour(s); g.stroke(); }
            g.globalAlpha = 1;
        };
        if (d.key) spectrum(d.key, 0.28, false);
        spectrum(stem, 0.16, true);
        const curve = (much, style, width, dash = []) => {
            const f = response(v, much);
            g.beginPath();
            for (let x = 0; x <= w; x += 2) { const y = Y(f(LO * (HI / LO) ** (x / w))); x ? g.lineTo(x, y) : g.moveTo(x, y); }
            g.strokeStyle = style; g.lineWidth = width; g.setLineDash(dash); g.stroke(); g.setLineDash([]);
        };
        const lit = d.off ? "#77777d" : "#ffad33", keyed = d.key && ["low", "b1", "b2", "b3", "high"].some((b) => v[b + "Key"]);
        const much = m && keyed ? reach(v, m.b) : 0;
        if (keyed) { curve(1, this.ctx.colour(d.key), 1.2, [4, 3]); }
        curve(much, lit, 2);
        for (const p of this.points(ui)) {
            const on = p.band === this.bands[d.id];
            g.beginPath(); g.arc(p.x, p.y, p.keyed ? 5 : 7, 0, 7);
            g.globalAlpha = p.idle && !on ? 0.45 : 1;
            g.fillStyle = p.keyed ? this.ctx.colour(d.key) : on ? lit : "#2f2f32"; g.fill();
            g.strokeStyle = p.keyed ? "#111" : lit; g.lineWidth = 1.3; g.stroke();
            g.fillStyle = on ? "#1b1b1c" : "#d8d8d8"; g.textAlign = "center"; g.fillText(p.label, p.x, p.y + 3.5); g.textAlign = "left";
            g.globalAlpha = 1;
        }
        const text = keyed && m ? `${Math.round(much * 100)}%` : "";
        if (ui.now.textContent !== text) { ui.now.textContent = text; ui.now.title = d.key ? `How far ${this.name(d.key)} has moved it now` : ""; }
    }
    paintComp(ui, g, w, h, m) {
        const {d, v} = ui, side = Math.min(h, w * 0.4), Y = (x) => -x / 60 * h, X = (x) => (1 + x / 60) * side, x0 = side + 12, n = Math.floor((w - x0) / 2);
        const lit = d.off ? "#77777d" : "#ffad33", who = d.key ? this.ctx.colour(d.key) : isShared(ui.stem) ? "#9a9aa2" : this.ctx.colour(ui.stem);
        g.lineWidth = 1;
        for (const x of [-48, -36, -24, -12]) {
            g.strokeStyle = "#26262a";
            g.beginPath(); g.moveTo(0, Y(x)); g.lineTo(side, Y(x)); g.moveTo(X(x), 0); g.lineTo(X(x), h); g.moveTo(x0, Y(x)); g.lineTo(w, Y(x)); g.stroke();
            g.fillStyle = "#77777d"; g.fillText(String(x), w - 20, Y(x) - 2);
        }
        // Level in to level out (what it takes off is set by the level it hears, its own or another channel's).
        g.strokeStyle = "#45454c"; g.beginPath(); g.moveTo(0, h); g.lineTo(side, 0); g.stroke();
        g.strokeStyle = lit; g.lineWidth = 2; g.beginPath();
        for (let x = -60; x <= 0; x++) { const y = Y(x - squeeze(v, x) * v.mix); x === -60 ? g.moveTo(X(x), y) : g.lineTo(X(x), y); }
        g.stroke();
        const level = m ? Math.max(-60, Math.min(0, m.b)) : null;
        if (level !== null && level > -60) { g.fillStyle = who; g.beginPath(); g.arc(X(level), Y(level - squeeze(v, level) * v.mix), 4, 0, 7); g.fill(); }
        // The last seconds: the level heard, the threshold, and from the top what is taken off.
        if (this.ctx.engine.playing) { ui.log.push(m ? [m.b, m.a] : [-90, 0]); if (ui.log.length > n) ui.log.splice(0, ui.log.length - n); }
        const from = w - ui.log.length * 2;
        g.fillStyle = who; g.globalAlpha = 0.35;
        ui.log.forEach(([b], i) => { const y = Math.min(h, Math.max(0, Y(b))); g.fillRect(from + i * 2, y, 2, h - y); });
        g.globalAlpha = 0.85; g.fillStyle = lit;
        ui.log.forEach(([, a], i) => g.fillRect(from + i * 2, 0, 2, Math.min(h, a / 60 * h * 2)));
        g.globalAlpha = 1;
        g.strokeStyle = lit; g.lineWidth = 1; g.setLineDash([5, 4]);
        g.beginPath(); g.moveTo(0, Y(v.thresh)); g.lineTo(side, Y(v.thresh)); g.moveTo(x0, Y(v.thresh)); g.lineTo(w, Y(v.thresh)); g.stroke(); g.setLineDash([]);
        const text = m && this.ctx.engine.playing ? m.a < 0.05 ? "0 dB" : `−${m.a.toFixed(1)} dB` : "";
        if (ui.now.textContent !== text) { ui.now.textContent = text; ui.now.title = "What it takes off now"; }
    }

    // ---- the slots on a strip of the Mixer ----
    slot(stem) {
        const box = el("div", "strip-fx");
        box.addEventListener("click", (e) => e.stopPropagation());
        this.slots.set(stem, {box, shape: null, bars: []});
        return box;
    }
    drawSlots() {
        const spec = this.ctx.spec();
        for (const [stem, s] of this.slots) {
            const list = spec ? chainOf(this.ctx.studio(), stem) : [], shape = JSON.stringify([!!spec, !!this.vintage(stem), this.name(stem), list.map((d) => [d.id, d.type, d.off, d.key, d.key && this.name(d.key)])]);
            if (shape === s.shape) continue;
            s.shape = shape;
            if (stem in RETURN_OF && !this.ctx.returns()) { s.box.replaceChildren(); continue; } // (a server older than this page)
            s.bars = [];
            const all = list.map((d) => {
                const b = el("button", "fx-chip" + (d.off ? " off" : ""), SHORT[d.type]), bar = el("i");
                b.title = `${spec[d.type].title}${d.key ? `, listening to ${this.name(d.key)}` : ""}${d.off ? " (off)" : ""}. Click to open it, right click for more`;
                if (d.key) { b.classList.add("keyed"); b.style.setProperty("--key", this.ctx.colour(d.key)); }
                b.append(bar);
                b.addEventListener("click", () => this.open(stem));
                b.addEventListener("contextmenu", (e) => this.menu(e, stem, d));
                s.bars.push([d, bar]);
                return b;
            });
            if (!this.addItems(stem).length) { s.box.replaceChildren(...all); continue; } // There is none to add.
            const plus = el("button", "fx-chip plus", list.length ? "+" : "+ Effect");
            plus.title = isShared(stem) ? `Add an effect to ${this.name(stem)}` : "Add an effect to this channel";
            plus.disabled = !spec;
            plus.addEventListener("click", (e) => showMenu(e, this.addItems(stem)));
            const own = spec && this.vintage(stem);
            if (own) {
                const b = el("button", "fx-chip plus", `Use ${spec[own.type].title}`);
                b.title = `Put a ${spec[own.type].title} in place of the mixer's own ${RETURN_OF[stem] === "echo" ? "echo" : "reverb"}: every channel's sends then go to it. Undo, or taking it off, brings the old one back`;
                b.addEventListener("click", () => { this.add(stem, {type: own.type}); this.open(stem); });
                all.push(b);
            }
            s.box.replaceChildren(...all, plus);
        }
    }
    // The line under each chip: how much it is taking off, how far its key has moved it, or how loud the tape or the tank is.
    frameSlots() {
        for (const [stem, s] of this.slots) for (const [d, bar] of s.bars) {
            const m = d.off ? null : this.ctx.engine.effectMeter(stem, d.id);
            const f = !m ? 0 : PANELS[d.type] ? Math.min(1, m.a / 0.6) : d.type === "comp" ? Math.min(1, m.a / 12) : d.key ? m.a : 0;
            bar.style.width = `${Math.round(f * 100)}%`;
        }
    }
}
