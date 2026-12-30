// tuner.js — the window in which the track is tuned (tuning.js), opened beside Swing. Twelve keys, each dragged up or down in cents; a press on a
// key's name holds its note, on the chosen channel or the first that can, so that two notes can be pulled against each other by ear.
import {el} from "./face.js";
import {movable, placeAt} from "./float.js";
import {KEYS, TUNINGS, MOST_CENTS, MOST_STRETCH, fromRoot, byChance, readScala, setTuning, tuningText, ownScale} from "./tuning.js";
const BLACK = new Set([1, 3, 6, 8, 10]), TALL = 148, say = (x) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(Math.round(x))}`;

export class Tuner {
    // `ctx`: {button, studio(), piece(), begin(), commit(words), retune(), sounds(): [{def, stem, called, on}] those with a pitch, the chosen channel's first; press(sound, midi): its id; lift(id)}
    constructor(ctx) { this.ctx = ctx; this.box = null; this.held = new Map(); this.octave = 0; ctx.button.addEventListener("click", () => this.toggle()); }
    get now() { return this.ctx.studio().tuning || {cents: Array(12).fill(0), root: 0}; }
    toggle(on = !this.box) {
        if (!on) { this.quiet(); if (this.box) this.box.remove(); this.box = null; this.shown(); return; }
        const box = this.box = el("div", {className: "breeder bred tuner", role: "dialog", ariaLabel: "The track's tuning"}), shut = el("button", {type: "button", className: "small", textContent: "✕", title: "Close", ariaLabel: "Close the tuning"});
        shut.addEventListener("click", () => this.toggle(false));
        this.said = el("span", {className: "br-said", role: "status"}); this.body = el("div", {className: "tn-body"});
        box.append(el("div", {className: "br-head"}, el("b", {textContent: "Tuning"}), el("span", {className: "br-for", textContent: "the whole track"}), this.said, shut), this.body);
        box.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); this.toggle(false); this.ctx.button.focus(); } });
        document.body.append(box); this.refresh();
        movable(box, box.querySelector(".br-head"), "tuner", () => placeAt(box, innerWidth - box.offsetWidth - 24, 64));
    }
    shown() {
        const b = this.ctx.button, t = this.ctx.studio() && this.ctx.studio().tuning; b.hidden = !this.ctx.piece();
        b.classList.toggle("on", !!this.box); b.classList.toggle("set", !!t); b.setAttribute("aria-pressed", String(!!this.box));
        b.title = `The tuning of the whole track: ${tuningText(t)}. Press to bend its scale by ear`;
    }
    quiet() { for (const id of this.held.values()) this.ctx.lift(id); this.held.clear(); }
    sound() { return this.ctx.sounds().find((s) => s.on && !ownScale(s.def)) || null; }
    // One step of the history for a whole change; `live` ones go on until `done`.
    edit(words, change) { this.ctx.begin(); setTuning(this.ctx.studio(), change); this.ctx.commit(words); }
    live(change) { this.ctx.begin(); setTuning(this.ctx.studio(), change); this.ctx.retune(); this.shown(); }
    hold(i, on = !this.held.has(i)) {
        if (this.held.has(i)) { this.ctx.lift(this.held.get(i)); this.held.delete(i); }
        const s = on && this.sound(); if (s) { const id = this.ctx.press(s, 60 + i + 12 * this.octave); if (id !== null && id !== undefined) this.held.set(i, id); }
        return this.held.has(i);
    }
    refresh() {
        this.shown(); if (!this.box) return;
        if (!this.ctx.piece()) return this.toggle(false);
        if (this.dragging) return;
        const focus = this.body.contains(document.activeElement) ? document.activeElement.dataset.at : null;
        const t = this.now, root = t.root || 0, amount = t.amount ?? 1, list = this.ctx.sounds(), first = this.sound();
        this.said.textContent = this.note || tuningText(this.ctx.studio().tuning); this.note = null;
        const pick = el("select", {ariaLabel: "A tuning to begin from", title: "A tuning to begin from; every key can then be moved"}); pick.dataset.at = "pick";
        pick.append(new Option(t.name && !TUNINGS.some((x) => x.name === t.name) ? t.name : this.ctx.studio().tuning ? "Its own" : "Plain: as a piano", ""), ...TUNINGS.map((x) => { const o = new Option(x.name, x.name); o.title = x.about; return o; }));
        const like = TUNINGS.find((x) => x.name === t.name); pick.value = like ? like.name : "";
        pick.addEventListener("change", () => { const x = TUNINGS.find((y) => y.name === pick.value); if (x) this.edit(`Tuning: ${x.name}`, {name: x.name, cents: fromRoot(x.cents, root), stretch: 0}); });
        const from = el("select", {ariaLabel: "Its root", title: "The key the tuning is made from: usually the note the track is in. Changing it turns the tuning round to that key"}, ...KEYS.map((k, i) => new Option(k, i))); from.dataset.at = "root"; from.value = root;
        from.addEventListener("change", () => { const to = +from.value; this.edit(`Tuning from ${KEYS[to]}`, {root: to, cents: Array.from({length: 12}, (_, i) => t.cents[(i - to + root + 24) % 12])}); });
        const btn = (text, title, run, off = false) => { const b = el("button", {type: "button", className: "small", textContent: text, title, disabled: off}); b.dataset.at = text; b.addEventListener("click", run); return b; };
        const file = el("input", {type: "file", accept: ".scl", hidden: true}); file.addEventListener("change", async () => { const f = file.files[0]; if (!f) return; try { const x = readScala(await f.text()); this.edit(`Tuning: ${x.name}`, {name: x.name, cents: fromRoot(x.cents, root), stretch: x.stretch}); } catch (e) { this.said.textContent = e.message; } });
        const top = el("div", {className: "tn-top"}, el("label", {}, "From", pick), el("label", {}, "root", from),
            btn("By chance", "Every key but the root a little off, by chance. Press again for another", () => this.edit("Tuning by chance", {name: "By chance", cents: byChance(root, 40)})),
            btn("Open .scl…", "Open a tuning made for Scala, of which there are thousands", () => file.click()), file,
            btn("Plain", "No tuning: the track as it was", () => { this.ctx.begin(); delete this.ctx.studio().tuning; this.ctx.commit("Tuning taken off"); }, !this.ctx.studio().tuning));
        const keys = el("div", {className: "tn-keys"}, ...KEYS.map((k, i) => this.key(k, i, t, root, amount, first)));
        const slide = (at, text, title, min, max, step, value, words, change) => {
            const i = el("input", {type: "range", min, max, step, value, ariaLabel: text, title}), out = el("output", {textContent: words(value)}); i.dataset.at = at;
            i.addEventListener("input", () => { this.dragging = true; out.textContent = words(+i.value); this.live(change(+i.value)); });
            i.addEventListener("change", () => { this.dragging = false; this.ctx.commit(text); });
            i.addEventListener("dblclick", () => this.edit(text, change(at === "amount" ? 1 : 0)));
            return el("label", {}, text, i, out);
        };
        const low = el("div", {className: "tn-top"}, slide("amount", "How much", "How much of the tuning is done: down for a hint of it. Double click for all of it", 0, 1, 0.01, amount, (v) => `${Math.round(v * 100)}%`, (v) => ({amount: v})),
            slide("stretch", "Octaves", "Each octave wider or narrower than it should be, counted from middle C: high notes and low ones pull apart. Double click for true octaves", -MOST_STRETCH, MOST_STRETCH, 1, t.stretch || 0, (v) => Math.round(v) ? `${say(v)} cents` : "true", (v) => ({stretch: v})),
            btn("−", "Hear the keys an octave lower", () => this.shift(-1), this.octave < -2), el("span", {className: "tn-oct", textContent: `C${4 + this.octave}`, title: "Where the keys are heard"}), btn("+", "Hear the keys an octave higher", () => this.shift(1), this.octave > 1));
        const stems = new Map(); for (const s of [...list].sort((a, b) => a.at - b.at)) if (!stems.has(s.stem)) stems.set(s.stem, s);
        const chans = el("div", {className: "tn-chans"}, el("span", {textContent: "Tuned:"}), ...[...stems.values()].map((s) => {
            const own = ownScale(s.def), can = s.on, plain = (t.plain || []).includes(s.stem), on = can && !own && !plain, b = el("button", {type: "button", className: `small${on ? " on" : ""}`, textContent: s.called, disabled: own || !can,
                title: own ? `${s.called} has a scale of its own and keeps it` : !can ? `${s.called} has its pitch built in, so it cannot follow` : on ? "Follows the tuning. Press to leave it as it was" : "Left as it was. Press to tune it"});
            b.dataset.at = `ch ${s.stem}`; b.setAttribute("aria-pressed", String(on));
            b.addEventListener("click", () => this.edit(`${s.called} ${on ? "left out of" : "in"} the tuning`, {plain: on ? [...(t.plain || []), s.stem] : t.plain.filter((x) => x !== s.stem)}));
            return b;
        }));
        this.body.replaceChildren(top, keys, low, chans, el("p", {textContent: first ? `Drag a key up or down. Press its name to hold it, on ${first.called}: hold two, and move one until they sit as you like.` : "No channel here has notes that can be tuned."}));
        const again = focus && this.body.querySelector(`[data-at="${CSS.escape(focus)}"]`); if (again) again.focus({preventScroll: true});
    }
    shift(by) { const on = [...this.held.keys()]; this.quiet(); this.octave += by; for (const i of on) this.hold(i, true); this.refresh(); }
    key(k, i, t, root, amount, first) {
        const line = el("span", {className: "tn-mark"}), words = el("span", {className: "tn-cents"}), done = el("span", {className: "tn-done"});
        const track = el("div", {className: "tn-track", role: "slider", tabIndex: 0, title: `${k}: how many cents from its usual pitch. Drag, or the arrow keys; Shift for tenths of the way. Double click for its usual pitch`}, el("i"), done, line);
        track.dataset.at = `key ${i}`; track.setAttribute("aria-label", k); track.setAttribute("aria-valuemin", -MOST_CENTS); track.setAttribute("aria-valuemax", MOST_CENTS);
        const show = (v) => { const y = (x) => `${(0.5 - x / MOST_CENTS / 2) * TALL}px`; line.style.top = y(v); done.style.top = y(v * (this.now.amount ?? 1)); words.textContent = Math.round(v) ? say(v) : "0"; words.classList.toggle("off", !Math.round(v)); track.setAttribute("aria-valuenow", Math.round(v)); track.setAttribute("aria-valuetext", `${Math.round(v)} cents`); };
        const set = (v) => { const cents = [...this.now.cents]; cents[i] = +Math.max(-MOST_CENTS, Math.min(MOST_CENTS, v)).toFixed(2); show(cents[i]); this.live({cents, name: ""}); };
        const words2 = () => `Tuning of ${k}: ${say(this.now.cents[i])} cents`;
        show(t.cents[i]);
        track.addEventListener("pointerdown", (e) => {
            if (e.button) return; e.preventDefault(); track.focus({preventScroll: true}); track.setPointerCapture(e.pointerId);
            const from = this.now.cents[i], y0 = e.clientY, mine = !this.held.has(i) && this.hold(i, true); this.dragging = true;
            const move = (ev) => set(Math.round(from + (y0 - ev.clientY) / TALL * 2 * MOST_CENTS * (ev.shiftKey ? 0.1 : 1)));
            const up = () => { track.removeEventListener("pointermove", move); for (const x of ["pointerup", "pointercancel"]) track.removeEventListener(x, up); if (mine) this.hold(i, false); this.dragging = false; this.ctx.commit(words2()); };
            track.addEventListener("pointermove", move); for (const x of ["pointerup", "pointercancel"]) track.addEventListener(x, up);
        });
        track.addEventListener("dblclick", () => { set(0); this.ctx.commit(words2()); });
        track.addEventListener("keydown", (e) => { const by = {ArrowUp: 1, ArrowDown: -1, PageUp: 10, PageDown: -10}[e.key]; if (!by) return; e.preventDefault(); e.stopPropagation(); set(Math.round(this.now.cents[i]) + by); this.ctx.commit(words2()); });
        const name = el("button", {type: "button", className: `tn-name${this.held.has(i) ? " on" : ""}`, textContent: k, disabled: !first, title: `Hold ${k}, or let it go`}); name.dataset.at = `name ${i}`;
        name.setAttribute("aria-pressed", String(this.held.has(i)));
        name.addEventListener("click", () => { const on = this.hold(i); name.classList.toggle("on", on); name.setAttribute("aria-pressed", String(on)); });
        return el("div", {className: `tn-key${BLACK.has(i) ? " black" : ""}${i === root ? " root" : ""}`}, words, track, name);
    }
}
