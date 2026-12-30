// keys.js — a keyboard in a window of its own, for playing the sound of whatever channel is being looked at, with
// the mouse (sliding across the keys plays on) or, while "Type notes" in the header is on, with the computer's keys as in a tracker, whether the window is open or not. It has two
// ranges, a single octave, and just the keys the computer's reach.
import {movable, placeAt, resizing} from "./float.js";
import {el} from "./face.js";
import {NAMES, SCALES, pitchClass, scaleGroups} from "./scales.js";
import {chord, chordKeys, chordName, onChord, pickChord, showChords, showPicked, tellChord} from "./chords.js";

const named = (n) => NAMES[n % 12] + (Math.floor(n / 12) - 1), black = (n) => [1, 3, 6, 8, 10].includes(n % 12);
// [id, name, lowest key, highest key, width of a white key, and how far down and up it goes]; both ends are white keys.
// The computer's keys start where a tracker's do, Z on MIDI note 36 (its C-3, C2 here), and have its octaves, 0 to 8.
const SIZES = [["wide", "Five octaves", 36, 96, 27], ["short", "Three octaves and a half", 29, 72, 29], ["octave", "One octave", 48, 60, 34], ["typed", "Computer's keys", 36, 67, 30, 0, 127]];
const LOW = 12, HIGH = 119;
// The computer's keys as a tracker has them : the row of Z an octave, the row of Q the
// next, black keys on the row above each. By where a key is, whatever the layout prints on it; semitones above the C that Z plays.
const TYPED = new Map(["KeyZ KeyS KeyX KeyD KeyC KeyV KeyG KeyB KeyH KeyN KeyJ KeyM Comma KeyL Period Semicolon Slash",
    "KeyQ Digit2 KeyW Digit3 KeyE KeyR Digit5 KeyT Digit6 KeyY Digit7 KeyU KeyI Digit9 KeyO Digit0 KeyP BracketLeft Equal BracketRight"].flatMap((row, i) => row.split(" ").map((c, n) => [c, 12 * i + n])));
const SAYS = {Comma: ",", Period: ".", Semicolon: ";", Slash: "/", BracketLeft: "[", BracketRight: "]", Equal: "="};
const text = (code) => SAYS[code] || code.slice(-1);
const typing = (t) => !!t.closest && !!t.closest("textarea, [contenteditable=true], .cm-editor, input:not([type=range]):not([type=checkbox]):not([type=radio]):not([type=button])");

// `ctx`: {chordScale(): the scale chords are kept to (chords.js), or null; playing(): is the track; look(): {def, stem, exact} or null, what is being looked at (`exact`: that very sound, not only its channel);
//   and with `drums` a drum machine, each sound on a key of its own: Map(0 to 11 from C: {def, stem, code, title}), with its `title`;
//   sounds(stem): [{def, title}]; voice(def, stem): {args, place, chord, notes(key) or null} (chord: its own note is several; notes: the arguments that make it
//   that key, null where the sound has no pitch of its own); press(def, stem, args, place), lift(node), busy(): is a
//   question or a menu open; carry(event, keys): notes pulled off the keys are over something, which shows them if it can
//   take them (null: no longer), drop(event, keys): let go there; lit(keys): those sounding now, for the piano roll to show; button: the one that opens it; typed: "Type notes" in the header, with a place in it for the octave}.
export class Keys {
    constructor(ctx) {
        this.ctx = ctx; this.box = null; this.look = null; this.def = null; this.drums = null;
        this.held = new Map(); // What sounds: the mouse's or a computer key's name to {n, all (its keys, a chord's too), nodes}.
        // `scale` is "all", one of SCALES from `root`, or "own", with `own` the keys that are on, 0 to 11 from C.
        this.set = {size: "wide", up: {}, on: false, typed: true, scale: "all", root: 0, own: []};
        try { Object.assign(this.set, JSON.parse(localStorage.getItem("studio.keys") || "{}")); } catch (e) { /* as it comes */ }
        for (const k of ["chord", "spread", "turn", "fit"]) delete this.set[k]; // (chords.js has them now)
        if (!SIZES.some(([id]) => id === this.set.size)) this.set.size = "wide";
        if (!SCALES.some(([id]) => id === this.set.scale) && !(this.set.scale === "own" && this.set.own.length)) this.set.scale = "all";
        this.build(); this.draw();
        onChord(() => { this.label(); if (this.list) this.describe(); });
        ctx.button.addEventListener("click", () => this.toggle());
        ctx.typed.addEventListener("click", () => { this.set.typed = !this.set.typed; this.keep(); ctx.typed.blur(); this.draw(); });
        window.addEventListener("resize", () => { if (this.box) { this.put(); this.aside(); } });
        window.addEventListener("pointermove", () => { if (this.box && this.box.classList.contains("dragging")) this.aside(); });
        // Escape puts the settings away first, wherever the focus is but where text is typed.
        window.addEventListener("keydown", (e) => { if (e.key === "Escape" && this.box && !this.panel.hidden && !this.stop && !resizing() && !typing(e.target) && !this.ctx.busy()) { e.preventDefault(); e.stopImmediatePropagation(); this.settings(false); } }, true);
        // Before anything else has them: L is a note here, and not Loop.
        window.addEventListener("keydown", (e) => this.key(e), true);
        window.addEventListener("keyup", (e) => { if (this.held.has(e.code)) { e.preventDefault(); e.stopPropagation(); this.release(e.code); } }, true);
        window.addEventListener("blur", () => this.quiet());
    }
    keep() { try { localStorage.setItem("studio.keys", JSON.stringify(this.set)); } catch (e) { /* not kept */ } }
    toggle(on = !this.box) {
        this.set.on = on; this.keep();
        if (on) this.open(); else this.close();
    }
    // The track is open: shown again if it was on when the page was left.
    start() { if (this.set.on && !this.box) this.open(); }
    close() {
        this.quiet();
        if (this.box) { this.box.remove(); this.box = null; this.build(); this.draw(); }
        this.look = null;
        this.ctx.button.classList.remove("on");
        this.ctx.button.setAttribute("aria-pressed", "false");
    }
    // The window, new and not shown: typing plays by what is set in it, open or not (`box` is it while it is open).
    build() {
        const box = this.win = el("div", {className: "key-window", role: "dialog", ariaLabel: "Keyboard"});
        const shut = el("button", {type: "button", className: "small", textContent: "✕", title: "Close the keyboard", ariaLabel: "Close the keyboard"});
        shut.addEventListener("click", () => this.toggle(false));
        this.title = el("span", {className: "kw-for"}); this.note = el("span", {className: "kw-note"});
        this.which = el("select", {title: "Which of this channel's sounds the keys play", ariaLabel: "Which of this channel's sounds the keys play"});
        this.which.addEventListener("change", () => { this.def = this.which.value; this.which.blur(); this.describe(); });
        const size = el("select", {title: "How many keys, and which"}, ...SIZES.map(([id, name]) => new Option(name, id)));
        size.value = this.set.size;
        size.addEventListener("change", () => { this.set.size = size.value; if (size.value === "typed") this.set.typed = true; this.keep(); size.blur(); this.draw(); this.within(); });
        const step = (sign, by, word, pad) => { const b = el("button", {type: "button", className: "small", textContent: sign, title: `The keys an octave ${word}${pad}`, ariaLabel: `The keys an octave ${word}`}); b.addEventListener("click", () => this.shift(by)); return b; };
        this.down = step("−", -1, "lower", " (/ on the number pad or Ctrl+[, while the computer's keys play)"); this.up = step("+", 1, "higher", " (* on the number pad or Ctrl+], while the computer's keys play)"); this.range = el("span", {className: "kw-range"});
        const head = el("div", {className: "kw-head"}, el("span", {className: "title", textContent: "Keyboard"}), this.title, this.note, shut);
        this.keys = el("div", {className: "ju-keys", title: "Press for a note; it sounds until the button is let go. Slide across for more, or pull a key into the piano roll to put its note or chord in there. Shift+click turns a key off, or on again, in every octave"});
        this.about = el("div", {className: "kw-about dim"});
        const pick = (name, title, ...options) => {
            const s = el("select", {title, ariaLabel: title}, ...options);
            s.addEventListener("change", () => { this.set[name] = name === "root" ? +s.value : s.value; this.keep(); s.blur(); this.draw(); this.within(); });
            return s;
        };
        this.chord = el("button", {type: "button", className: "small kw-chord", title: "Pick a chord, and each key plays it. The piano roll has the same one"}); this.chord.setAttribute("aria-haspopup", "dialog");
        this.chord.addEventListener("click", () => { this.chord.blur(); showChords(this.chord, {now: () => ({scale: this.ctx.chordScale()?.name || null, selected: 0}), set: (c) => { pickChord(c); this.tryChord(); }, above: true}); });
        this.scale = pick("scale", "Which keys play; the others are off", new Option("Every key", "all"), new Option("My own keys", "own"), ...scaleGroups());
        this.root = pick("root", "The note the scale starts from", ...NAMES.map((n, i) => new Option(n, i)));
        // Everything but the octave and the chord is in a panel beside the window, opened by a small button; beside that, in words, what is set there.
        this.gear = el("button", {type: "button", className: "small kw-gear", textContent: "⚙", title: "Settings: the size of the keyboard, and scales", ariaLabel: "The keyboard's settings"}); this.gear.setAttribute("aria-expanded", "false");
        this.says = el("span", {className: "kw-says"});
        this.gear.addEventListener("click", () => { this.gear.blur(); this.settings(this.panel.hidden); });
        const group = (name, ...rows) => el("div", {className: "kw-group"}, el("b", {textContent: name}), el("div", {}, ...rows.map((r) => el("div", {className: "kw-row"}, ...r))));
        this.tuned = [group("Scale", [this.scale, this.root])];
        this.panel = el("div", {className: "kw-panel", role: "group", ariaLabel: "The keyboard's settings", hidden: true}, group("Keys", [size, this.which]), ...this.tuned);
        box.append(head, el("div", {className: "kw-row"}, this.down, this.range, this.up, this.chord, this.says, this.gear), this.about, this.keys, this.panel);
        for (const t of ["pointerdown", "wheel", "contextmenu"]) box.addEventListener(t, (e) => e.stopPropagation());
        box.addEventListener("dblclick", () => requestAnimationFrame(() => this.aside())); // It may have gone home.
        box.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); this.toggle(false); } });
        this.keys.addEventListener("pointerdown", (e) => this.play(e));
        // The computer's keys stay with what had them: a finder's Up and Down go on trying sounds.
        this.keys.addEventListener("mousedown", (e) => e.preventDefault());
    }
    open() {
        if (this.box) return;
        const box = this.box = this.win;
        document.body.append(box);
        this.look = null;
        this.refresh();
        // By itself it opens low in the middle, over the panel's foot, clear of the arrangement.
        this.put = movable(box, box, "keyboard", () => placeAt(box, (innerWidth - box.offsetWidth) / 2, innerHeight - box.offsetHeight - 14));
        this.ctx.button.classList.add("on");
        this.ctx.button.setAttribute("aria-pressed", "true");
    }
    // Another width, or another line: still all inside the window.
    within() { if (this.box) { placeAt(this.box, this.box.offsetLeft, this.box.offsetTop); this.aside(); } }
    settings(on) { this.panel.hidden = !on; this.gear.setAttribute("aria-expanded", String(on)); this.gear.classList.toggle("on", on); this.aside(); }
    // The settings go above the window, or below it, or at a side of it: where there is room, and never over the keys if it can be helped.
    aside() {
        if (!this.box || this.panel.hidden) return;
        const r = this.box.getBoundingClientRect(), w = this.panel.offsetWidth, h = this.panel.offsetHeight, gap = 5, edge = 4;
        const clamp = (v, size, room) => Math.max(edge, Math.min(v, room - size - edge));
        let x = clamp(r.left, w, innerWidth), y = clamp(r.top, h, innerHeight);
        if (r.top - gap - h >= edge) y = r.top - gap - h;
        else if (r.bottom + gap + h <= innerHeight - edge) y = r.bottom + gap;
        else if (r.right + gap + w <= innerWidth - edge) x = r.right + gap;
        else if (r.left - gap - w >= edge) x = r.left - gap - w;
        // (Measured from inside the window's border.)
        this.panel.style.left = x - r.left - this.box.clientLeft + "px"; this.panel.style.top = y - r.top - this.box.clientTop + "px";
    }
    // What is set, in words; nothing when the keys are simply one note each, all of them on.
    label() {
        const s = !this.drums && SCALES.find(([id]) => id === this.set.scale), own = !this.drums && this.set.scale === "own";
        this.says.textContent = s ? `${NAMES[this.set.root]} ${s[1]}` : own ? "My own keys" : "";
        this.says.title = this.says.textContent;
        showPicked(this.chord); this.chord.hidden = !!this.drums;
        for (const g of this.tuned) g.hidden = !!this.drums;
    }
    // The scale the keys are kept to, as chords.js has them, or null for every key; `name` for the panel of chords.
    scaled() {
        const s = SCALES.find(([id]) => id === this.set.scale);
        return s ? {root: this.set.root, steps: s[2], name: `${NAMES[this.set.root]} ${s[1].toLowerCase()}`} : this.set.scale === "own" ? {root: 0, steps: this.set.own, name: "the keys that are on"} : null;
    }
    // (On a drum machine there are no chords or scales: a key plays if it has a drum.)
    plays(n) { if (this.drums) return this.drums.has(pitchClass(n)); const s = this.scaled(); return !s || s.steps.includes(pitchClass(n - s.root)); }
    // A key off, or on again, in every octave: the keys become his own, starting from the scale there was. One always stays on.
    turn(n) {
        const on = new Set(NAMES.map((_, i) => i).filter((i) => this.plays(i))), c = pitchClass(n);
        if (!on.delete(c)) on.add(c);
        if (!on.size) return;
        this.set.own = [...on].sort((a, b) => a - b); this.set.scale = on.size === 12 ? "all" : "own";
        this.keep(); this.draw(); this.within();
    }
    octaves() { return Math.round(this.set.up[this.set.size] || 0); }
    draw() {
        this.quiet();
        const [, , a, b, wide, low = LOW, high = HIGH] = SIZES.find(([id]) => id === this.set.size);
        let up = this.octaves();
        while (a + 12 * up < low) up++;
        while (b + 12 * up > high) up--;
        this.set.up[this.set.size] = up;
        const from = a + 12 * up, to = b + 12 * up, all = [];
        let white = 0;
        this.keys.replaceChildren();
        for (let n = from; n <= to; n++) {
            const k = el("div", {className: (black(n) ? "black" : "white") + (this.plays(n) ? "" : " out")});
            k.dataset.note = n; all.push([k, black(n) ? white - 0.3 : white]);
            const drum = this.drums && this.drums.get(pitchClass(n));
            if (drum) { k.title = drum.title; k.append(el("i", {textContent: drum.code})); }
            if (!black(n)) { white++; if (n % 12 === 0 && !drum) k.append(el("span", {textContent: named(n)})); }
            this.keys.append(k);
        }
        // What to press for each, printed on them: a key two of the computer's play has the row of Q's, and both where these are all the keys.
        this.base = from + (12 - from % 12) % 12;
        const typed = this.ctx.typed;
        typed.classList.toggle("on", this.set.typed); typed.setAttribute("aria-pressed", String(this.set.typed));
        typed.querySelector(".oct").textContent = `Oct ${this.base / 12}`;
        if (this.set.typed) for (const [k] of all) {
            const codes = [...TYPED].filter(([, up]) => this.base + up === +k.dataset.note).map(([c]) => text(c));
            if (codes.length) k.append(el("b", {textContent: (this.set.size === "typed" ? codes : codes.slice(-1)).join("\n")}));
        }
        for (const [k, x] of all) k.style.left = `${x / white * 100}%`;
        this.scale.querySelector("[value=own]").disabled = !this.set.own.length; // Made by a Shift+click.
        for (const x of ["scale", "root"]) this[x].value = this.set[x];
        // (Greyed and not taken away, so that nothing in the panel moves.)
        this.root.disabled = ["all", "own"].includes(this.set.scale);
        this.label();
        tellChord(); // Its panel says which scale they are kept to.
        this.keys.style.setProperty("--whites", white);
        this.win.style.width = white * wide + 16 + "px";
        // A tracker counts octaves from MIDI note 0, so that its C-4 is C3 here.
        this.range.textContent = `${named(from)}–${named(to)}${this.set.typed ? ` · Oct ${this.base / 12}` : ""}`;
        this.range.title = this.set.typed ? `Z plays ${named(this.base)}, octave ${this.base / 12} as a tracker counts it` : "";
        this.down.disabled = from - 12 < low; this.up.disabled = to + 12 > high;
    }
    // What it plays, looked up again whenever the page has changed. A sound picked here stays until something else is looked at.
    refresh() {
        if (!this.box && !this.set.typed) return;
        const at = this.ctx.look(), drums = (at && at.drums) || null, codes = (d) => d ? [...d].map(([i, x]) => i + x.code + x.stem).join() : "";
        if (codes(drums) !== codes(this.drums)) { // Another machine, or another kit's names on the keys.
            const other = !drums !== !this.drums;
            this.drums = drums;
            this.keys.classList.toggle("drums", !!drums);
            this.draw();
            if (other) this.within();
        }
        const list = at && !drums ? this.ctx.sounds(at.stem) : [], look = drums ? `drums|${at.title}` : at ? `${at.stem}|${at.exact ? at.def : ""}` : "";
        if (look !== this.look || !list.some((s) => s.def === this.def)) {
            this.quiet();
            this.look = look;
            this.def = list.some((s) => s.def === (at || {}).def) ? at.def : (list.find((s) => s.pitched) || list[0] || {}).def || null;
        }
        this.stem = at ? at.stem : null; this.machine = drums ? at.title : "";
        this.which.replaceChildren(...list.map((s) => new Option(s.title, s.def)));
        this.which.value = this.def || "";
        this.which.disabled = list.length < 2; this.which.hidden = !list.length;
        this.list = list;
        this.describe();
    }
    describe() {
        const s = this.machine || this.list.find((x) => x.def === this.def);
        this.title.textContent = this.machine ? this.machine : !s ? "" : s.title === this.ctx.called(this.stem) ? s.title : s.title === this.stem ? this.ctx.called(this.stem) : `${s.title} → ${this.ctx.called(this.stem)}`;
        this.title.title = this.title.textContent;
        this.about.textContent = !s ? "Choose a channel to play its sound." : this.machine || s.pitched ? "" : "This sound has no pitch to set: every key plays it as it is." + (chord.id ? " Chords need one." : "");
        this.about.hidden = !this.about.textContent;
        this.keys.classList.toggle("off", !s);
    }
    shift(by) { if (by < 0 ? this.down.disabled : this.up.disabled) return; this.set.up[this.set.size] = this.octaves() + by; this.keep(); this.draw(); }
    // The chord just picked, heard from a key in the middle, as in the piano roll.
    tryChord() {
        clearTimeout(this.trying); this.release("try");
        if (!chord.id || this.drums || !this.def || this.held.size || this.ctx.playing() || !(this.ctx.voice(this.def, this.stem).notes)) return;
        const n = [...this.keys.children].map((k) => +k.dataset.note).filter((k) => this.plays(k)).sort((a, b) => Math.abs(a - 60) - Math.abs(b - 60))[0];
        this.press("try", n); this.trying = setTimeout(() => this.release("try"), 500);
    }
    // ---- sounding ----
    press(id, n) {
        if ((!this.def && !this.drums) || n > 127 || !this.plays(n)) return;
        if (this.drums) {
            const d = this.drums.get(pitchClass(n));
            this.held.set(id, {n, all: [n], nodes: [this.ctx.press(d.def, d.stem, {amp: 1}, null)]});
            this.note.textContent = d.title; this.note.title = "";
            this.lit();
            return;
        }
        // A sound whose own note is a chord plays that, and not a chord of chords.
        const voice = this.ctx.voice(this.def, this.stem), all = voice.notes && !voice.chord ? chordKeys(chord.id, n, chord.spread, chord.fit ? this.ctx.chordScale() : null, chord.turn) : [n];
        this.held.set(id, {n, all, nodes: all.map((k) => this.ctx.press(this.def, this.stem, voice.notes ? voice.notes(k) : {...voice.args}, voice.place))});
        this.note.textContent = (all.length > 1 && chordName(all)) || named(n);
        this.note.title = chord.id && voice.chord ? "This sound's own note is a chord already, so each key plays that" : "";
        this.lit();
    }
    release(id) { const h = this.held.get(id); if (!h) return; this.held.delete(id); for (const node of h.nodes) if (node !== null) this.ctx.lift(node); this.lit(); }
    quiet() { if (this.stop) this.stop(); for (const id of [...this.held.keys()]) this.release(id); }
    lit() { const on = new Set([...this.held.values()].flatMap((h) => h.all)); for (const k of this.keys.children) k.classList.toggle("down", on.has(+k.dataset.note)); this.ctx.lit(this.drums ? [] : [...on]); }
    // A key of the computer. With Ctrl, Alt or Cmd it is still the page's (but for a tracker's Ctrl+[ and Ctrl+], an octave
    // down and up), and all of them are where text is typed.
    key(e) {
        if (!this.set.typed || e.altKey || e.metaKey || typing(e.target) || this.ctx.busy()) return;
        const by = (e.ctrlKey ? {BracketLeft: -1, BracketRight: 1} : {NumpadDivide: -1, NumpadMultiply: 1})[e.code], up = e.ctrlKey ? undefined : TYPED.get(e.code);
        if (by === undefined && up === undefined) return;
        e.preventDefault(); e.stopPropagation();
        if (e.repeat || this.held.has(e.code)) return;
        if (by) this.shift(by); else { if (!this.box) this.refresh(); this.press(e.code, this.base + up); }
    }
    // The mouse: sliding on to the next key presses it before the last is let go, as fingers do. Off the window, what
    // the key first pressed plays is carried along, and the piano roll takes it where it is let go. (That key and not the
    // last one slid over: on the way up from a white key there is often a black one.) Escape drops nothing.
    play(e) {
        const key = (t) => t && this.keys.contains(t) && t.dataset.note ? t : null;
        if (e.button !== 0 || !key(e.target)) return;
        if (this.stop) this.stop();
        if (e.shiftKey && !this.drums) { this.turn(+e.target.dataset.note); return; }
        this.refresh();
        if (!this.def && !this.drums) return;
        let at = null, count = 0;
        const go = (k) => {
            if (k === at) return;
            const was = `mouse${count}`;
            at = k;
            if (k) this.press(`mouse${++count}`, +k.dataset.note);
            this.release(was);
        };
        let pulled = null;
        const off = (ev) => pulled && !this.box.contains(document.elementFromPoint(ev.clientX, ev.clientY));
        const move = (ev) => { go(key(document.elementFromPoint(ev.clientX, ev.clientY))); if (pulled) this.ctx.carry(off(ev) ? ev : null, pulled); };
        const up = (ev) => { const put = ev.type === "pointerup" && off(ev); if (put) this.ctx.drop(ev, pulled); if (this.stop) this.stop(); };
        const esc = (ev) => { if (ev.key !== "Escape") return; ev.preventDefault(); ev.stopPropagation(); if (this.stop) this.stop(); };
        this.stop = () => { this.stop = null; window.removeEventListener("pointermove", move, true); window.removeEventListener("keydown", esc, true); if (pulled) this.ctx.carry(null); for (const t of ["pointerup", "pointercancel"]) window.removeEventListener(t, up, true); if (at) this.release(`mouse${count}`); };
        window.addEventListener("pointermove", move, true);
        for (const t of ["pointerup", "pointercancel"]) window.addEventListener(t, up, true);
        window.addEventListener("keydown", esc, true);
        go(e.target);
        if (!this.drums && this.held.has("mouse1")) pulled = this.held.get("mouse1").all;
    }
}
