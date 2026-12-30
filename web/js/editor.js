// editor.js — the notes of the clips chosen in the timeline, or of a whole section, in one of two views: the pattern
// (a row of steps for each sound) or the piano roll (one sound on a full keyboard). A press on an empty place puts
// in a copy of the nearest note of that sound; a press on a note selects it (shift adds); a drag moves the selection
// (whole sixteenths and, in the piano roll, semitones, keeping each note's own tuning); the right button or Delete
// takes notes out; the right edge of a note with a length drags its length.
// A clip that repeats (clips.js) is shown once, and an edit to it is made in every repeat: a note stands for its
// `group`, itself and the same note in the other repeats. In the whole section every note stands for itself.
// The first change to a section of the base writes its notes out into studio.json (track.js).
import {entryInfo, entryNotes, pitchControl, allNotesOf, removedOf, toMidi, toHz, autoValue} from "./track.js";
import {chanceOf, plays} from "./chance.js";
import {hitsOf, lastOf, spanOf, MOST_HITS} from "./ratchet.js";
import {TEMPO} from "./tempo.js";
import {q, pitchOf, lengthOf, repeats, against, loopName, withClip} from "./clips.js";
import {NAMES, SCALES, scaleGroups, shownKeys, octaveOf, pitchClass} from "./scales.js";
import {pitchOf as pitchIn, shiftNote} from "./parts.js";
import {chord, chordKeys, chordName, onChord, pickChord, showChords, showPicked} from "./chords.js";
import {showVary} from "./vary.js";
import {WORD, speaks, isWord, endOf, joins, spoken} from "./words.js";
import {showMenu} from "./menu.js";
import {returnDials, returnValue} from "./returns.js";
import {SHARED, isShared, nameOf, Name, returnName, chainOf, curveKey, curveOf} from "./fx.js";
import {showAutoPicker} from "./automation.js";
import {escapable} from "./float.js";


const DRUM_H = 22;
const ROW_H = 11, ROW_MIN = 6, ROW_MAX = 22; // a semitone of the piano roll
const LOW = 12, HIGH = 119;                  // its keyboard, C0 to B8, wider if a note is outside it
const STEP_MAX = 240, MAX_W = 16000;         // the widest a sixteenth and the whole view are zoomed to
const LANE_BAR = 7, LANE_W = 282, LANE_MIN = 200; // the names at the left: the bar that resizes them (as in studio.css), their usual width with it, the least
const AUTO_LEAST = 28, AUTO_MOST = 400, AUTO_EDGE = 4; // how low and how high a lane is dragged, and how much of its top is the edge to drag it by
const AUTO_H = 52;                           // an automation lane, under the row that folds them all
const NOTES_LEAST = 66;                      // what the lanes leave of the notes: past that they scroll
const AUTO_FOLDED = 22;
const WORDS_H = 28;

export class NoteEditor {
    constructor(el, ctx) {
        this.el = el;
        this.ctx = ctx; // {piece(), studio(), entry(), editEntry(), index(), clips(), order(), named(stems), whole(), setLoop(clip, bars), track(), findSound(anchor, key), again(), begin(), commit(label), cancel(), colour(stem)}
        this.selected = new Set();
        this.mode = "steps"; // or "roll"
        this.sound = null;   // the sound in the piano roll
        this.rowH = ROW_H;
        this.keyH = ROW_H;   // the height drawn: a few keys alone are drawn taller, until it is set by hand (rowSet)
        this.zoom = null;    // pixels a sixteenth; null for the usual width
        el.innerHTML = `<div class="ed-tools">
              <span class="title">Section</span><span class="ed-name"></span>
              <button class="ed-whole small" type="button" title="Show the notes of every clip in this section" hidden>Show all</button>
              <span class="ed-modes"><button class="small" type="button" data-mode="steps" title="A row of steps for each sound">Pattern</button><button class="small" type="button" data-mode="roll">Piano roll</button></span>
              <select class="ed-sound" title="The sound drawn in the piano roll; the others are shown faintly"></select>
              <button class="ed-change small" type="button" title="Try other sounds for these notes: an instrument's or this track's">Change sound…</button>
              <span class="ed-view"><select class="ed-oct" title="The octaves shown"></select><select class="ed-keyset" title="The keys shown. Notes off a scale keep their keys, marked, so that none is hidden by it."></select><select class="ed-root" title="The scale's root"></select><span class="ed-out dim"></span></span>
              <span class="octaves ed-octave"><span class="dim">Shift octave</span><button class="small" type="button" data-by="-1" title="The selected notes, or all of this sound's shown here, an octave down">−</button><button class="small" type="button" data-by="1" title="The selected notes, or all of this sound's shown here, an octave up">+</button></span>
              <button class="ed-chord small" type="button" title="Pick a chord, then press in the piano roll to put it in">Chord…</button>
              <button class="ed-vary small" type="button" title="New lines made from this one: its notes shuffled, a scale, a ladder, hits moved">Vary…</button>
              <label class="dim ed-bars-label">Bars <input type="number" class="ed-bars" min="1" max="64" step="1"></label>
              <label class="dim ed-loop-label" title="An edit here is made in every repeat. Choose a longer stretch to change its repeats apart; a shorter one repeats its first bars over the rest. A number of steps goes round against the bar.">Repeats every <select class="ed-loop"></select></label>
              <span class="ed-status dim"></span>
              <span class="dim ed-hint" title="Press: a note (it sounds). Drag: move. Right button or Delete: take out. Shift: add to the selection, or drag a box. Ctrl+C, V, D: copy, paste, duplicate. Arrows: nudge (shift: a bar or an octave; Ctrl with left or right: a twelfth of a step, off the grid). The wheel zooms, or scrolls where there is more above or below (Ctrl and the wheel then zooms); Shift and the wheel, or a drag with the middle button, moves along; Ctrl+Shift and the wheel in the piano roll makes its keys taller or shorter.">Press: a note · drag: move · right button: take out · Shift+drag: a box</span>
            </div>
            <div class="ed-body"><div class="ed-lanes"></div><div class="ed-grid"><canvas class="ed-notes"></canvas><div class="ed-line" hidden></div><div class="ed-box" hidden></div></div>
              <div class="ed-splitter" role="separator" aria-orientation="vertical" aria-label="Width of the names" tabindex="0" title="Drag to resize the names. Double click for the usual width."></div>
              <div class="ed-words-name" hidden><input class="words-line" type="text" spellcheck="false" placeholder="Words, then Enter" aria-label="Words to lay on the lane" title="Type a line and press Enter: a block for each syllable is laid on the lane, where the notes start or else evenly, after the last word there or over the one selected. Cut a word yourself with hyphens (ro-bots); [R OW] is written in sounds. Every note above a word says it."><label title="On: a word of several syllables takes a note for each. Off: a whole word to a note."><input class="words-split" type="checkbox" checked> syllables</label></div><div class="ed-words" hidden></div>
              <div class="ed-auto-side"><div class="auto-head"><button class="auto-fold" type="button"><span class="auto-arrow"></span> Automation <span class="auto-count dim"></span></button><button class="auto-all small" type="button">All curves</button><button class="auto-add small" type="button" title="Add lanes for other controls">+ Lane</button></div><div class="ed-auto-names"></div></div>
              <div class="ed-auto-main"><canvas class="ed-auto-bars"></canvas><div class="ed-autos"></div></div></div>
            <div class="inspector"></div>`;
        el.querySelector(".ed-whole").addEventListener("click", () => this.ctx.whole());
        this.canvas = el.querySelector(".ed-notes");
        this.line = el.querySelector(".ed-line");
        this.boxEl = el.querySelector(".ed-box");
        this.body = el.querySelector(".ed-body");
        this.soundSelect = el.querySelector(".ed-sound");
        this.soundSelect.addEventListener("change", () => this.openRoll(this.soundSelect.value));
        el.querySelector(".ed-chord").addEventListener("click", (e) => showChords(e.currentTarget, {
            now: () => ({scale: this.ctx.chordScale()?.name || null, selected: this.rootsSelected().length}), set: (c) => this.setChord(c)}));
        onChord(() => showPicked(el.querySelector(".ed-chord")));
        this.canvas.addEventListener("pointerleave", () => this.ghost(null));
        el.querySelector(".ed-vary").addEventListener("click", (e) => { const lane = this.all.find((l) => l.key === this.sound); if (lane) this.varyLine(e.currentTarget, lane); });
        el.querySelector(".ed-change").addEventListener("click", (e) => this.ctx.findSound(e.currentTarget, this.sound));
        el.querySelectorAll(".ed-octave [data-by]").forEach((b) => b.addEventListener("click", () => this.shiftShown(+b.dataset.by, true)));
        this.octSelect = el.querySelector(".ed-oct"); this.keySelect = el.querySelector(".ed-keyset"); this.rootSelect = el.querySelector(".ed-root");
        this.keySelect.add(new Option("All keys", "all")); this.keySelect.add(new Option("Notes used", "used"));
        this.keySelect.append(...scaleGroups());
        NAMES.forEach((n, i) => this.rootSelect.add(new Option(n, i)));
        this.octSelect.addEventListener("change", () => { const v = this.octSelect.value; this.setView({octaves: v === "all" || v === "used" ? v : parseInt(v, 10)}); });
        this.keySelect.addEventListener("change", () => this.setView({keys: this.keySelect.value}));
        this.rootSelect.addEventListener("change", () => this.setView({root: parseInt(this.rootSelect.value, 10)}));
        this.loopSelect = el.querySelector(".ed-loop");
        this.loopSelect.addEventListener("change", () => this.setLoop(parseFloat(this.loopSelect.value)));
        el.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => { this.mode = b.dataset.mode; this.centre = true; this.refresh(); }));
        this.body.addEventListener("wheel", (e) => this.wheel(e), {passive: false});
        this.body.addEventListener("mousedown", (e) => { if (e.button === 1) e.preventDefault(); }); // Else the browser scrolls by itself.
        this.body.addEventListener("pointerdown", (e) => { if (e.button === 1) this.pan(e); });
        this.lanesEl = el.querySelector(".ed-lanes");
        this.laneSet = null; // The width asked for; null for the usual.
        try { this.laneSet = parseFloat(localStorage.getItem("studio.lanes")) || null; } catch (e) { /* the usual width */ }
        this.fitLanes();
        this.laneBar(el.querySelector(".ed-splitter"));
        this.inspector = el.querySelector(".inspector");
        this.barsInput = el.querySelector(".ed-bars");
        this.barsInput.addEventListener("change", () => this.setBars(parseInt(this.barsInput.value, 10)));
        this.canvas.addEventListener("pointerdown", (e) => this.down(e));
        this.canvas.addEventListener("contextmenu", (e) => e.preventDefault());
        this.canvas.addEventListener("pointermove", (e) => this.hover(e));
        // The words of a voice that speaks, pinned above the automation.
        this.wordsEl = el.querySelector(".ed-words");
        const line = el.querySelector(".words-line");
        line.addEventListener("keydown", async (e) => {
            if (e.key === "Escape") line.blur();
            if (e.key !== "Enter" || !line.value.trim()) return;
            const lane = this.wordy(), sel = lane ? [...this.selected].filter((n) => this.shows(n) || this.wordShown(n)).map((n) => q(n[0])) : [];
            // From the first one selected, over what is there; or else on after the last word.
            const last = lane && this.words().pop(), from = sel.length ? Math.min(...sel) : last ? endOf(last) : this.from * 4;
            if (lane && from >= (this.from + this.viewBars) * 4 - 1e-6) return this.say("No room after the last word: select the word to write over from.");
            if (lane && await this.layWords(line.value.trim(), from)) line.value = "";
        });
        this.wordsEl.addEventListener("pointerdown", (e) => this.wordDown(e));
        this.wordsEl.addEventListener("contextmenu", (e) => { if (e.target.tagName === "INPUT") return; e.preventDefault(); const {n} = this.wordAt(e); if (n) this.wordMenu(e, n); });
        this.wordsEl.addEventListener("pointermove", (e) => {
            if (this.drag || e.target.tagName === "INPUT") return;
            const h = this.wordAt(e), c = !h.n ? "text" : h.edge ? "ew-resize" : "grab";
            this.wordsEl.style.cursor = c; if (e.target.classList.contains("w")) e.target.style.cursor = c;
        });
        // The automation lane, pinned under the notes.
        this.autoNames = el.querySelector(".ed-auto-names");
        this.autosEl = el.querySelector(".ed-autos");
        this.autoNames.addEventListener("scroll", () => { this.autosEl.scrollTop = this.autoNames.scrollTop; });
        this.autoBars = el.querySelector(".ed-auto-bars");
        this.autoBars.addEventListener("click", () => { if (this.autoFolded) this.foldAuto(false); });
        el.querySelector(".auto-fold").addEventListener("click", () => this.foldAuto(!this.autoFolded));
        el.querySelector(".auto-add").addEventListener("click", () => this.pickAuto(null));
        el.querySelector(".auto-all").addEventListener("click", () => this.setAutoLanes([...this.autoKeys.filter((k) => this.autoPoints(k).length), ...this.curvesHere().filter((k) => !this.autoKeys.includes(k))]));
        // The room for them goes with the panel's height.
        new ResizeObserver(() => { if (!this.w || !this.targets || this.autoH() === this.autoIs) return; this.sizeAuto(); this.drawWords(); this.drawAuto(); }).observe(this.body);
        this.autoRows = [];  // The lanes drawn: [{name, canvas}], one to each of autoKeys, and one that is empty where there are none.
        this.autoKeys = [];  // What they draw.
        this.autoKept = [];  // Those and the lanes of other channels, which come back when their clips are chosen.
        this.autoFolded = false;
        try { this.autoFolded = localStorage.getItem("studio.autoFolded") === "1"; } catch (e) { /* open */ }
    }

    // ---- which keys the piano roll shows (scales.js) ----
    // Kept in this browser for each track; a single octave for each sound, since a bass and a lead have different ones.
    rollView() {
        if (!this.views) { this.views = {}; try { this.views = JSON.parse(localStorage.getItem("studio.roll")) || {}; } catch (e) { /* every key */ } }
        const v = this.views[this.ctx.track()] || {};
        return {octaves: (v.one || {})[this.sound] ?? v.octaves ?? "all", keys: v.keys || "all", root: v.root ?? null};
    }
    setView(change, centre = true, draw = true) {
        const now = this.rollView(), v = this.views[this.ctx.track()] ||= {};
        if (change.octaves !== undefined) {
            const {[this.sound]: was, ...one} = v.one || {};
            if (typeof change.octaves === "number") one[this.sound] = change.octaves; else v.octaves = change.octaves;
            v.one = one;
        }
        if (change.keys !== undefined) v.keys = change.keys;
        if (change.root !== undefined) v.root = change.root;
        // A scale chosen for the first time starts from the note the sound plays most.
        if ((v.root ?? null) === null && SCALES.some(([k]) => k === (change.keys ?? now.keys))) v.root = this.commonest();
        try { localStorage.setItem("studio.roll", JSON.stringify(this.views)); } catch (e) { /* not kept */ }
        if (!draw) return;
        this.rowSet = false;
        this.centre = centre;
        this.refresh();
    }
    commonest() {
        const count = new Map();
        for (const m of this.keysPlayed(this.lanes[0])) count.set(pitchClass(m), (count.get(pitchClass(m)) || 0) + 1);
        return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
    }
    // The key of each of a sound's notes in what is shown, or anywhere in the song if there are none here.
    keysPlayed(lane) {
        const of = (list) => list.map((n) => Math.round(pitchOf(n, lane.pitch))).filter((m) => isFinite(m));
        const here = of(this.notes.filter((n) => n[1] + "|" + n[2] === lane.key && this.inView(n)));
        return here.length ? here : of(lane.all);
    }
    inView(n) { return this.items.has(n) && q(n[0]) < (this.from + this.viewBars) * 4 - 1e-6; }
    keyShown(n, lane = this.laneOf(n)) { if (this.mode !== "roll" || !lane) return true; const m = Math.round(pitchOf(n, lane.pitch)); return !isFinite(m) || this.lanes[0].row.has(m); }
    seen(n) { return !!this.laneOf(n) && this.items.has(n) && this.keyShown(n); }
    fillView(lane) {
        const v = this.rollView(), used = new Set(this.keysPlayed(lane).map(octaveOf)), box = this.el.querySelector(".ed-view");
        box.hidden = !lane;
        this.octSelect.replaceChildren(new Option("All octaves", "all"), new Option("Octaves with notes", "used"));
        for (let o = octaveOf(lane.lo); o <= octaveOf(lane.hi); o++) this.octSelect.add(new Option(`Octave ${o}${used.has(o) ? " ●" : ""}`, o));
        this.octSelect.value = v.octaves;
        this.keySelect.value = v.keys;
        this.rootSelect.hidden = !lane.scale;
        this.rootSelect.value = v.root ?? 0;
        const mine = this.notes.filter((n) => n[1] + "|" + n[2] === lane.key && this.inView(n) && !this.items.get(n).pass);
        const out = mine.filter((n) => !this.keyShown(n, lane)).length, off = mine.filter((n) => lane.off.has(Math.round(pitchOf(n, lane.pitch)))).length;
        this.el.querySelector(".ed-out").textContent = [out && `${out} note${out > 1 ? "s" : ""} in other octaves`, off && `${off} off the scale`].filter(Boolean).join(", ");
    }

    // ---- the width of the names at the left: dragged, and kept in this browser ----
    // The notes always keep some room; a narrower window takes from the names only while it is narrow.
    fitLanes() {
        const room = this.body.clientWidth, most = room ? Math.max(LANE_MIN, room - 300) : Infinity;
        this.laneW = Math.round(Math.max(LANE_MIN, Math.min(most, this.laneSet ?? LANE_W)));
        this.body.style.setProperty("--lane-w", this.laneW + "px");
    }
    setLanes(w) {
        this.laneSet = w;
        this.fitLanes();
        if (w !== null) this.laneSet = this.laneW;
        try { if (w === null) localStorage.removeItem("studio.lanes"); else localStorage.setItem("studio.lanes", this.laneSet); } catch (e) { /* not kept */ }
        if (!this.w) return;
        if (this.mode === "roll" && this.lanes[0]) this.lanesEl.replaceChildren(this.keyboard(this.lanes[0]));
        this.layout();
        this.sizeAuto();
        this.draw();
        this.drawAuto();
    }
    laneBar(bar) {
        bar.addEventListener("pointerdown", (e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            const x = e.clientX, w = this.laneW, was = this.laneSet;
            bar.setPointerCapture(e.pointerId);
            bar.classList.add("dragging");
            const move = (ev) => { if (ev.clientX !== x) this.setLanes(w + ev.clientX - x); };
            const up = () => { bar.classList.remove("dragging"); bar.removeEventListener("pointermove", move); bar.removeEventListener("lostpointercapture", up); };
            bar.addEventListener("pointermove", move); bar.addEventListener("lostpointercapture", up);
            escapable(() => { up(); this.setLanes(was); });
        });
        bar.addEventListener("dblclick", () => this.setLanes(null));
        bar.addEventListener("keydown", (e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault(); e.stopPropagation(); // Else the arrows nudge the notes.
            this.setLanes(this.laneW + (e.key === "ArrowRight" ? 24 : -24));
        });
    }

    // ---- zoom, as in the arrangement (timeline.js) ----
    wheel(e) {
        const body = this.body, ctrl = e.ctrlKey || e.metaKey, d = e.deltaY || e.deltaX;
        // Over the automation lanes, where there are more than fit: those scroll.
        if (!ctrl && !e.shiftKey && e.deltaY && e.target.closest(".ed-auto-main, .ed-auto-side") && this.autoNames.scrollHeight > this.autoNames.clientHeight + 1) {
            e.preventDefault();
            this.autoNames.scrollTop += e.deltaMode ? Math.sign(e.deltaY) * AUTO_H : e.deltaY;
            return;
        }
        if (ctrl && e.shiftKey) {
            e.preventDefault();
            if (this.mode !== "roll" || e.buttons || !d) return;
            const y = e.clientY - body.getBoundingClientRect().top, row = (body.scrollTop + y) / this.keyH;
            this.rowH = Math.max(ROW_MIN, Math.min(ROW_MAX, this.keyH + (d < 0 ? 1 : -1)));
            this.rowSet = true;
            this.refresh();
            body.scrollTop = row * this.keyH - y;
            return;
        }
        if (!ctrl && (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))) return; // Along the notes.
        // More above or below: the wheel scrolls. The room a sideways scroll bar takes is not counted, or zooming
        // in could stop the wheel from zooming back out.
        if (!ctrl && body.scrollHeight > body.offsetHeight + 1) return;
        e.preventDefault();
        if (e.buttons || !this.w) return; // Not under a note being dragged.
        const notches = e.deltaMode ? Math.sign(e.deltaY) : Math.max(-1, Math.min(1, e.deltaY / 100));
        this.zoomBy(Math.pow(1.25, -notches), e.clientX);
    }

    zoomBy(f, clientX) {
        const body = this.body, px = Math.max(0, clientX - body.getBoundingClientRect().left - this.laneW);
        const step = (body.scrollLeft + px) / this.stepW;
        const {least, usual, most} = this.widths(), next = Math.max(least, Math.min(most, this.stepW * f));
        this.zoom = next === usual ? null : next;
        this.layout();
        this.sizeAuto();
        body.scrollLeft = step * this.stepW - px;
        this.draw();
        this.drawAuto();
    }

    // The width of a sixteenth: at the least all of it fits; usually that too, but never too narrow to work on.
    widths() {
        const steps = this.viewBars * 16, fit = Math.max(300, this.body.clientWidth - this.laneW - 4) / steps;
        const least = Math.min(90, fit), usual = Math.max(10, least);
        return {least, usual, most: Math.max(usual, Math.min(STEP_MAX, MAX_W / steps))};
    }

    pan(e) {
        const body = this.body, x = e.clientX, y = e.clientY, left = body.scrollLeft, top = body.scrollTop;
        const move = (ev) => { body.scrollLeft = left - (ev.clientX - x); body.scrollTop = top - (ev.clientY - y); };
        const done = () => {
            body.classList.remove("panning");
            body.removeEventListener("pointermove", move);
            body.removeEventListener("lostpointercapture", done);
        };
        body.setPointerCapture(e.pointerId);
        body.classList.add("panning");
        body.addEventListener("pointermove", move);
        body.addEventListener("lostpointercapture", done); // Which follows the button coming up.
    }

    // ---- the model ----
    entry() { return this.ctx.entry(); }

    refresh() {
        queueMicrotask(() => this.ctx.shown());
        const piece = this.ctx.piece(), studio = this.ctx.studio(), entry = this.entry();
        if (!piece || !entry) { this.el.querySelector(".ed-name").textContent = "–"; return; }
        this.fitLanes();
        const info = entryInfo(piece, entry);
        const {notes, lost} = entryNotes(piece, entry);
        this.notes = notes;
        this.bars = info.bars;
        for (const n of [...this.selected]) if (!notes.includes(n)) this.selected.delete(n);
        // What is shown: the clips chosen in the timeline, or the whole section as one clip that does not repeat.
        const clips = this.ctx.clips();
        this.clips = clips;
        this.stems = clips ? new Set(clips.map((c) => c.stem)) : null;
        this.from = clips ? Math.min(...clips.map((c) => c.from)) : 0;
        this.viewBars = (clips ? Math.max(...clips.map((c) => c.from + c.loop)) : info.bars) - this.from;
        const view = this.ctx.index() + (clips ? clips.map((c) => `|${c.stem}@${c.from}`).sort().join("") : "");
        const turned = view !== this.view;
        this.view = view;
        if (turned) this.zoom = null;

        // The sounds: those that play here first. The order is set when what is shown changes and kept while it
        // is edited, so that putting a note into a sound's lane does not move the lanes under the pointer.
        const here = new Set(notes.filter((n) => this.clipOf(n[2], n[0])).map((n) => n[1] + "|" + n[2]));
        const rank = new Map(this.ctx.order().map((s, i) => [s, i])); // As the rows are in the arrangement.
        const removed = removedOf(studio);
        const shown = piece.sounds.filter((s) => !removed.has(s.stem) && (!this.stems || this.stems.has(s.stem))).sort((a, b) => (rank.get(a.stem) ?? 999) - (rank.get(b.stem) ?? 999));
        if (turned || this.orderPiece !== piece || this.order.length !== shown.length || shown.some((s) => !this.order.includes(s.key))) {
            this.order = [...shown.filter((s) => here.has(s.key)), ...shown.filter((s) => !here.has(s.key))].map((s) => s.key);
            this.orderPiece = piece; // the same track opened again may have other sounds (its machines changed)
        }
        this.all = this.order.map((k) => shown.find((s) => s.key === k)).filter(Boolean).map((sound) => {
            const all = allNotesOf(piece, studio, sound.key);
            const pitch = pitchControl(piece, sound.def, all.length ? all : notes.filter((n) => n[1] === sound.def));
            return {key: sound.key, def: sound.def, stem: sound.stem, name: sound.swap ? (piece.ui[sound.def] || {}).title || sound.def : sound.def, pitch, all, here: here.has(sound.key)};
        });
        // One clip played on a keyboard opens in the piano roll, anything else as a pattern.
        const tuned = this.all.filter((l) => l.pitch);
        if (turned) {
            const playing = this.all.filter((l) => l.here), of = playing.length ? playing : this.all;
            this.mode = clips && this.stems.size === 1 && of.length && of.every((l) => l.pitch) ? "roll" : "steps";
            this.centre = true;
        }
        if (!tuned.length) this.mode = "steps";
        if (!tuned.some((l) => l.key === this.sound)) this.sound = tuned.length ? (tuned.find((l) => l.here) || tuned[0]).key : null;
        const roll = this.mode === "roll";
        this.lanes = roll ? this.all.filter((l) => l.key === this.sound) : this.all;
        this.place();
        this.chooseAuto(piece, entry, notes, turned); // First, since how many lanes there are says how much room the notes have.
        let y = 0;
        for (const lane of this.lanes) {
            lane.y = y;
            lane.h = DRUM_H;
            if (roll) {
                const midis = lane.all.map((n) => pitchOf(n, lane.pitch)).filter((m) => isFinite(m));
                lane.lo = Math.min(LOW, ...midis.map(Math.floor)); lane.hi = Math.max(HIGH, ...midis.map(Math.ceil));
                lane.lo -= pitchClass(lane.lo); lane.hi += 11 - pitchClass(lane.hi); // Whole octaves.
                Object.assign(lane, shownKeys(this.rollView(), new Set(this.keysPlayed(lane)), lane.lo, lane.hi));
                if (this.carried) lane.keys = [...new Set([...lane.keys, ...this.carried])].sort((a, b) => b - a); // Shown while notes are carried over them.
                lane.row = new Map(lane.keys.map((m, i) => [m, i]));
                this.keyH = lane.keys.length === lane.hi - lane.lo + 1 || this.rowSet ? this.rowH : Math.max(this.rowH, Math.min(ROW_MAX, Math.floor((this.body.clientHeight - this.pinnedH() - 16) / lane.keys.length)));
                lane.h = lane.keys.length * this.keyH;
            }
            y += lane.h;
        }
        this.height = y;
        for (const n of [...this.selected]) if (!this.seen(n) && !this.wordShown(n)) this.selected.delete(n); // Nothing out of sight stays selected.
        this.showTools(piece, info, lost, tuned);

        // Rebuilding the lane names empties the panel for a moment, which would pull its scroll back up.
        const body = this.body, scroll = [body.scrollTop, body.scrollLeft];
        body.style.minHeight = body.clientHeight + "px";
        this.lanesEl.innerHTML = "";
        if (roll) this.lanesEl.appendChild(this.keyboard(this.lanes[0]));
        else for (const lane of this.lanes) this.lanesEl.appendChild(this.laneName(lane));
        this.showHeld();
        this.layout();
        this.showAuto();
        if (this.centre && body.clientHeight) {
            // Open where the notes are; an empty keyboard opens around the sound's own note.
            this.centre = false;
            scroll[0] = 0; scroll[1] = turned ? 0 : scroll[1];
            if (roll) {
                const lane = this.lanes[0], room = body.clientHeight - this.pinnedH();
                const own = (piece.defaults[lane.def] || {})[lane.pitch], range = piece.pitchRange && piece.pitchRange[lane.def];
                let ms = notes.filter((n) => this.shows(n)).map((n) => pitchOf(n, lane.pitch));
                if (!ms.length) ms = lane.all.map((n) => pitchOf(n, lane.pitch));
                ms = ms.filter((m) => isFinite(m));
                if (!ms.length) ms = range || [typeof own === "number" ? pitchOf([0, "", "", {[lane.pitch]: own}], lane.pitch) : 48];
                // The row of a key, or of the nearest shown below it.
                const row = (m) => { const i = lane.keys.findIndex((k) => k <= Math.round(m)); return i < 0 ? lane.keys.length - 1 : i; };
                scroll[0] = Math.max(0, (row(Math.min(...ms)) + row(Math.max(...ms)) + 1) / 2 * this.keyH - room / 2);
            }
        }
        [body.scrollTop, body.scrollLeft] = scroll;
        body.style.minHeight = "";
        this.draw();
        this.drawAuto();
        this.showInspector();
    }

    showTools(piece, info, lost, tuned) {
        const $ = (x) => this.el.querySelector(x), clips = this.clips, one = clips && clips.length === 1 ? clips[0] : null;
        const bars = (c) => c.bars === 1 ? `bar ${c.from + 1}` : `bars ${c.from + 1}–${c.from + c.bars}`;
        $(".ed-name").textContent = info.name + (info.edited ? " (edited)" : "")
            + (clips ? ` · ${this.ctx.named(this.stems) || this.ctx.order().filter((s) => this.stems.has(s)).map(this.ctx.shownAs).join(", ")}` : "") + (one && one.bars < info.bars ? ` · ${bars(one)}` : "");
        $(".ed-whole").hidden = !clips;
        this.el.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("on", b.dataset.mode === this.mode));
        const rollButton = $('[data-mode="roll"]');
        rollButton.disabled = !tuned.length;
        rollButton.title = tuned.length ? "One sound on a full keyboard" : "Nothing here is played at a pitch";
        this.soundSelect.hidden = this.mode !== "roll" || tuned.length < 2;
        $(".ed-change").hidden = this.mode !== "roll";
        $(".ed-view").hidden = $(".ed-octave").hidden = this.mode !== "roll";
        if (this.mode === "roll") this.fillView(this.lanes[0]);
        $(".ed-vary").hidden = $(".ed-chord").hidden = this.mode !== "roll";
        showPicked($(".ed-chord"));
        this.ghost(null);
        this.soundSelect.innerHTML = "";
        for (const l of tuned) this.soundSelect.add(new Option(this.laneTitle(l) + (l.here ? "" : " (nothing here)"), l.key));
        this.soundSelect.value = this.sound || "";
        $(".ed-bars-label").hidden = !!clips;
        this.barsInput.value = info.bars;
        $(".ed-loop-label").hidden = !one;
        if (one) {
            const lengths = new Set([one.loop, one.bars]);
            for (const b of [1, 2, 3, 4, 6, 8, 12, 16, 24, 32]) if (b < one.bars && one.bars % b === 0) lengths.add(b);
            this.loopSelect.innerHTML = "";
            const steps = new Set([...lengths].filter((b) => b < one.bars && against(b)));
            for (const b of steps) lengths.delete(b);
            for (let k = 1; k < Math.min(32, one.bars * 16); k++) if (k % 16) steps.add(k / 16);
            for (const [title, list] of [["In time with the bar", lengths], ["Against the bar", steps]]) {
                if (!list.size) continue;
                const some = document.createElement("optgroup");
                some.label = title;
                for (const b of [...list].sort((x, y) => x - y)) {
                    const times = Math.round(one.bars / b * 100) / 100;
                    some.append(new Option((list === steps ? loopName(b) : `${b} bar${b === 1 ? "" : "s"}`) + (times > 1 && list === lengths ? ` (×${times})` : ""), b));
                }
                this.loopSelect.append(some);
            }
            this.loopSelect.value = one.loop;
        }
        const status = $(".ed-status");
        status.textContent = lost ? `Editing this section drops ${lost} change${lost > 1 ? "s" : ""} made while notes sound (slides).` : "";
        status.className = "ed-status " + (lost ? "warn" : "dim");
    }

    laneName(lane) {
        const d = document.createElement("div");
        d.className = "ed-lane-name";
        d.style.height = lane.h + "px";
        d.innerHTML = `<span class="swatch"></span><span class="n"></span>`;
        d.querySelector(".swatch").style.background = this.ctx.colour(lane.stem);
        d.lastChild.textContent = this.laneTitle(lane);
        d.title = d.lastChild.textContent;
        if (lane.pitch) {
            const b = document.createElement("button");
            b.className = "small"; b.textContent = "Roll"; b.title = `Open ${lane.name} in the piano roll`;
            b.addEventListener("click", () => this.openRoll(lane.key));
            d.appendChild(b);
        }
        const v = document.createElement("button");
        v.className = "small"; v.textContent = "Vary"; v.title = `Make new lines out of what ${lane.name} plays here`;
        v.disabled = !this.spansOf(lane).some((c) => this.inSpan(lane, c).length);
        v.addEventListener("click", (e) => this.varyLine(e.currentTarget, lane));
        d.appendChild(v);
        const b = document.createElement("button");
        b.className = "small"; b.textContent = "Sound"; b.title = `Try other sounds for ${lane.name}: its notes stay and another instrument plays them`;
        b.addEventListener("click", (e) => this.ctx.findSound(e.currentTarget, lane.key));
        d.appendChild(b);
        return d;
    }
    laneTitle(lane) { const on = lane.stem && this.ctx.shownAs(lane.stem); return !on || on === lane.name ? lane.name : lane.stem === lane.name ? on : `${lane.name} → ${on}`; }
    // A sound's notes have been given to another (sounds.js): the views follow it.
    renamed(from, to) {
        if (this.sound === from) this.sound = to;
        this.order = (this.order || []).map((k) => k === from ? to : k);
        const one = this.views && (this.views[this.ctx.track()] || {}).one;
        if (one && one[from] !== undefined && from !== to) { one[to] = one[from]; delete one[from]; }
    }

    pitched(key) { return !!(this.all || []).find((l) => l.key === key)?.pitch || !!this.ctx.piece().pitch[key.split("|")[0]]; }
    // A sound's first note here, to hear what was chosen while nothing plays.
    hearFirst(key) { const lane = (this.all || []).find((l) => l.key === key), n = lane && (this.notes.find((x) => x[1] + "|" + x[2] === key && this.items.has(x)) || lane.all[0]); if (n) this.hear(n); }

    // ---- octaves ----
    // A piano roll that shows one octave goes along with a sound's notes.
    follow(key, by) {
        const one = this.sound === key && this.rollView().octaves;
        if (typeof one === "number") this.setView({octaves: one + by}, false, false);
    }
    canShift() { return (this.all || []).some((l) => l.pitch && this.notes.some((n) => n[1] + "|" + n[2] === l.key && this.inView(n))); }
    // Every pitched sound of what is shown (the one in the piano roll, from its buttons: its selected notes if there are any).
    shiftShown(by, roll = false) {
        const lanes = this.all.filter((l) => l.pitch && (!roll || l.key === this.sound));
        this.shiftOctave(lanes, by, roll && this.selected.size ? this.selected : null);
    }
    // In the clips chosen, with every repeat, or in the whole section.
    shiftOctave(lanes, by, only = null) {
        const keys = new Map(lanes.map((l) => [l.key, l])), list = this.notes.filter((n) => keys.has(n[1] + "|" + n[2]) && this.items.has(n) && (!only || only.has(n)));
        if (!list.length) return;
        const piece = this.ctx.piece();
        this.ctx.begin();
        this.ensureEdited();
        for (const l of lanes) {
            const mine = list.filter((n) => n[1] + "|" + n[2] === l.key), own = piece.defaults[l.def] || {}, pitch = pitchIn(mine, piece.pitch[l.def] || l.pitch, own);
            for (const n of mine) shiftNote(n, pitch, by, own);
            if (mine.length && mine.every((n) => !this.inView(n) || !only || only.has(n))) this.follow(l.key, by);
        }
        this.ctx.commit(`Octave ${by > 0 ? "up" : "down"}${lanes.length === 1 ? ": " + this.ctx.shownAs(lanes[0].stem) : ""}`);
        this.ctx.again();
        if (!this.ctx.playing()) this.hear(list[0]);
    }

    openRoll(key) { this.sound = key; this.mode = "roll"; this.centre = true; this.refresh(); }

    // ---- new lines from the one there (vary.js) ----
    spansOf(lane) { return this.clips ? this.clips.filter((c) => c.stem === lane.stem) : [{from: 0, bars: this.bars}]; }
    inSpan(lane, c) { return this.notes.filter((n) => n[1] === lane.def && n[2] === lane.stem && q(n[0]) >= c.from * 4 - 1e-6 && q(n[0]) < (c.from + c.bars) * 4 - 1e-6); }
    varyLine(anchor, lane) {
        const now = () => this.all.find((l) => l.key === lane.key), spans = this.spansOf(lane).map((c) => ({from: c.from, bars: c.bars})), where = () => this.ctx.index() + JSON.stringify(this.spansOf(lane).map((c) => [c.from, c.bars])), opened = where();
        const piece = this.ctx.piece(), own = piece.defaults[lane.def] || {}, copy = (v) => JSON.parse(JSON.stringify(v));
        const had = spans.map((c) => this.inSpan(lane, c)), chosen = new Set(had.flat().filter((n) => this.selected.has(n)));
        if (!had.flat().length) return;
        const pitch = lane.pitch ? pitchIn(had.flat(), piece.pitch[lane.def] || lane.pitch, own) : null;
        const keyOf = (n) => { if (!pitch) return null; const v = [n[3][pitch.control] ?? own[pitch.control]].flat(Infinity)[0]; return typeof v === "number" && v > 0 ? Math.round(pitch.midi ? v : toMidi(v)) : null; };
        // A span's notes as a line (vary.js): the place in sixteenths from its start.
        const read = (list, c) => list.map((n, src) => ({at: Math.round((q(n[0]) - c.from * 4) * 4 * 1000) / 1000, len: typeof n[4] === "number" ? n[4] * 4 : typeof n[3].len === "number" ? n[3].len / piece.beat * 4 : null, key: keyOf(n), src, may: !chosen.size || chosen.has(n)})).sort((a, b) => a.at - b.at || (a.key ?? 0) - (b.key ?? 0));
        const first = spans.map((c, i) => ({notes: had[i].map((n) => copy(n)), line: read(had[i], c), bars: c.bars}));
        const text = (l) => l.map((n) => n.at.toFixed(2) + ":" + n.key).join(" ");
        const cut = (line, a, b) => line.filter((n) => n.at >= a * 16 - 1e-3 && n.at < b * 16 - 1e-3).map((n) => ({...n, at: n.at - a * 16}));
        const round = this.clips && this.clips.find((c) => c.stem === lane.stem && c.loop < c.bars && against(c.loop)), turns = round && spans.length === 1 ? round.loop : null; // One that goes round against the bar.
        const goes = (f) => { const L = turns * 16; return f.line.every((n) => n.at < L - 1e-3 || f.line.some((m) => m.key === n.key && Math.abs(m.at - (n.at - L * Math.floor(n.at / L + 1e-6))) < 1e-2)) && f.line.filter((n) => n.at < L - 1e-3).every((n) => { for (let at = n.at + L; at < f.bars * 16 - 1e-3; at += L) if (!f.line.some((m) => m.key === n.key && Math.abs(m.at - at) < 1e-2)) return false; return true; }); };
        const loopOf = (f) => { if (turns && goes(f)) return turns; for (let p = 1; p <= f.bars / 2; p *= 2) { if (f.bars % p) continue; const one = text(cut(f.line, 0, p)); let same = true; for (let k = p; k < f.bars && same; k += p) same = text(cut(f.line, k, k + p)) === one; if (same) return p; } return f.bars; };
        const loop = Math.max(...first.map(loopOf)), most = Math.max(...spans.map((c) => c.bars)), bars = [...new Set([1, 2, 4, 8, 16, loop, most].filter((b) => b <= most))].sort((a, b) => a - b);
        const count = new Map(), view = this.rollView(), inScale = SCALES.some(([k]) => k === view.keys);
        for (const n of first.flatMap((f) => f.line)) if (n.key !== null) count.set(n.key, (count.get(n.key) || 0) + 1);
        const home = [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 0;
        showVary(anchor, {title: this.laneTitle(lane), pitched: count.size > 0, chosen: chosen.size, bars, length: loop, scale: inScale ? view.keys : "line", root: inScale && view.root !== null ? view.root : pitchClass(home),
            play: () => this.ctx.playPause(),
            read: () => where() === opened && now() ? JSON.stringify(spans.map((c) => this.inSpan(lane, c))) : null,
            loop: () => Math.max(...spans.map((c) => loopOf({line: read(this.inSpan(lane, c), c), bars: c.bars}))),
            // `made`: an answer to go on from, gone round for as long as is asked; "now": what is there, edited by hand.
            lines: (length, keep, made) => spans.map((c, i) => {
                const steps = Math.min(length, c.bars) * 16;
                let line;
                if (made === "now") { const list = this.inSpan(lane, c); const hand = copy(list); line = read(list, c).map((n) => ({...n, hand, may: true})); }
                else if (made) { line = []; const round = Math.min(made.bars, c.bars) * 16; for (let a = 0; a < steps; a += round) for (const n of made.lists[i]) line.push({...n, at: n.at + a}); }
                else line = first[i].line;
                line = line.filter((n) => n.at < steps - 1e-3);
                return {steps, notes: line.map((n, k) => ({...n, free: n.may && !(keep.first && k === 0) && !(keep.beats && Math.abs(n.at % 4) < 0.01) && !(keep.home && n.key === home)}))};
            }),
            write: (lists, length, label) => {
                this.ctx.begin();
                const list = this.ensureEdited();
                spans.forEach((c, i) => {
                    const old = new Set(this.inSpan(lane, c));
                    for (let k = list.length - 1; k >= 0; k--) if (old.has(list[k])) list.splice(k, 1);
                    list.push(...(lists ? this.variedNotes(lists[i], Math.min(length, c.bars), c, first[i], {pitch, own, keyOf, beat: piece.beat}) : copy(first[i].notes)));
                });
                list.sort((a, b) => a[0] - b[0]);
                this.selected.clear();
                this.ctx.commit(`Vary ${this.ctx.shownAs(lane.stem)}: ${label}`);
                this.ctx.again();
            }});
    }
    // An answer of the Vary panel as notes, gone round for the length of the clip. Each keeps the loudness, the settings
    // and the tuning of the note it comes from, or of that note's own repeat where there is one (a part that fades in).
    variedNotes(line, bars, c, first, {pitch, own, keyOf, beat}) {
        const out = [], round = bars * 4, near = (v) => Math.round(v * 1e6) / 1e6, gaps = first.notes.map((n) => n[3].gap).filter((g) => typeof g === "number"), byPlace = new Map(first.line.map((n) => [n.at.toFixed(2) + ":" + n.key, n.src]));
        for (let r = 0; r * round < c.bars * 4 - 1e-6; r++) for (const v of line) {
            const at = r * round + v.at / 4;
            if (at >= c.bars * 4 - 1e-6) continue;
            const pool = v.hand || first.notes, base = pool[v.src], place = v.hand ? null : first.line.find((n) => n.src === v.src);
            const n = JSON.parse(JSON.stringify(place && r ? pool[byPlace.get((place.at % (bars * 16) + r * bars * 16).toFixed(2) + ":" + place.key) ?? v.src] : base));
            n[0] = near(c.from * 4 + at);
            const len = v.len === null ? null : Math.min(v.len / 4, c.bars * 4 - at);
            if (typeof n[4] === "number") n[4] = near(Math.max(0.02, Math.min(len, n[4]))); else if (typeof n[3].len === "number") n[3].len = near(Math.min(n[3].len, len * beat));
            const key = keyOf(n);
            if (pitch && v.key !== null && key !== null && v.key !== key) shiftNote(n, pitch, (v.key - key) / 12, own);
            out.push(n);
        }
        out.sort((a, b) => a[0] - b[0]);
        // A glide comes from the note that is now before it; a hat's `gap` ends at the hit that is now next.
        out.forEach((n, i) => {
            if (n[3].slideFrom > 0 && pitch) { const b = [...out.slice(0, i)].reverse().find((m) => m[0] < n[0] - 1e-6) || out[out.length - 1], v = b[3][pitch.control] ?? own[pitch.control]; if (typeof v === "number") n[3].slideFrom = v; }
            if (gaps.length && typeof n[3].gap === "number") { const next = out.slice(i + 1).find((m) => m[0] > n[0] + 1e-6); n[3].gap = near(Math.min(gaps.reduce((a, b) => Math.max(a, b)), next ? (next[0] - n[0]) * beat : Infinity)); }
        });
        return out;
    }

    // The piano roll's keys, which play the sound when pressed.
    keyboard(lane) {
        const c = document.createElement("canvas"), dpr = window.devicePixelRatio || 1, W = this.laneW - LANE_BAR, H = this.keyH, folded = lane.keys.length < lane.hi - lane.lo + 1;
        c.className = "ed-keys";
        c.width = W * dpr; c.height = lane.h * dpr; c.style.width = W + "px"; c.style.height = lane.h + "px";
        const g = c.getContext("2d");
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.textBaseline = "middle";
        for (const [m, i] of lane.row) {
            const y = i * H, black = isBlack(m);
            g.fillStyle = "#d8d8dc"; g.fillRect(W - 58, y, 58, H - 1);
            if (black) { g.fillStyle = "#1a1a1c"; g.fillRect(W - 36, y, 36, H); }
            // Every key by name where some are left out, or else each C; one off the scale in the warning colour.
            if (folded ? H >= 9 : m % 12 === 0) { g.fillStyle = lane.off.has(m) ? "#ff8a65" : lane.scale && pitchClass(m) === this.rollView().root ? "#ffd080" : "#e6e6ea"; g.font = "10px system-ui, sans-serif"; g.textAlign = "right"; g.fillText(noteName(m), W - 64, y + H / 2); }
        }
        const at = (e) => lane.keys[Math.max(0, Math.min(lane.keys.length - 1, Math.floor((e.clientY - c.getBoundingClientRect().top) / H)))];
        c.addEventListener("pointermove", (e) => { c.title = noteName(at(e)); });
        c.addEventListener("pointerdown", (e) => {
            this.hearChord(lane, at(e));
        });
        return c;
    }

    // The keys that the keyboard's window or the computer's keys are sounding, lit on the roll's own keys.
    showHeld(keys = this.held || []) {
        this.held = keys;
        this.lanesEl.querySelectorAll(".ed-held").forEach((x) => x.remove());
        const lane = this.mode === "roll" && this.lanes && this.lanes[0];
        if (!lane || !lane.row) return;
        const W = this.laneW - LANE_BAR;
        for (const k of keys) {
            const row = lane.row.get(k), wide = isBlack(k) ? 36 : 58; // As keyboard() draws them.
            if (row === undefined) continue;
            const d = document.createElement("div");
            d.className = "ed-held";
            Object.assign(d.style, {left: W - wide + "px", top: lane.y + row * this.keyH + "px", width: wide + "px", height: this.keyH - 1 + "px", background: this.ctx.colour(lane.stem)});
            this.lanesEl.append(d);
        }
    }

    // ---- clips ----
    clipOf(stem, beat) {
        if (!this.clips) return {stem, from: 0, bars: this.bars, loop: this.bars, whole: true};
        const bar = q(beat) / 4;
        return this.clips.find((c) => c.stem === stem && bar >= c.from - 1e-6 && bar < c.from + c.bars - 1e-6) || null;
    }

    // Where each note stands: its clip, which repeat it is in, and the same note in every repeat.
    place() {
        this.items = new Map();
        const groups = new Map(), pitch = new Map(this.all.map((l) => [l.key, l.pitch])), talks = new Set(this.all.filter((l) => speaks(this.ctx.piece(), l.def)).map((l) => l.stem));
        for (const n of this.notes) {
            const key = n[1] + "|" + n[2], c = pitch.has(key) || (isWord(n) && talks.has(n[2])) ? this.clipOf(n[2], n[0]) : null;
            if (!c) continue;
            if (c.whole) { this.items.set(n, {clip: c, pass: 0, group: [n]}); continue; }
            const rel = q(n[0]) - c.from * 4, pass = Math.floor(rel / (c.loop * 4) + 1e-6), m = pitchOf(n, pitch.get(key));
            const name = [key, c.from, q(rel - pass * c.loop * 4).toFixed(3), isFinite(m) ? m.toFixed(1) : ""].join("|");
            // Two alike in one repeat stay two.
            let k = 0;
            while ((groups.get(name + "#" + k) || []).some((o) => this.items.get(o).pass === pass)) k++;
            const id = name + "#" + k;
            if (!groups.has(id)) groups.set(id, []);
            groups.get(id).push(n);
            this.items.set(n, {clip: c, pass, group: groups.get(id)});
        }
    }
    group(n) { const i = this.items.get(n); return i ? i.group : [n]; }
    // The span of the repeat a note is in, in beats, which a drag keeps it to.
    span(n) {
        const i = this.items.get(n);
        if (!i) return [0, this.bars * 4];
        const a = (i.clip.from + i.pass * i.clip.loop) * 4;
        return [a, Math.min(a + i.clip.loop * 4, (i.clip.from + i.clip.bars) * 4)];
    }
    shift(n, beat, to) { const [a, b] = this.span(n); n[0] = Math.max(Math.min(a, beat), Math.min(Math.max(b - 0.25, a), to)); }
    // Whether a note is drawn: in a lane that is shown, on a key that is, in a chosen clip, inside the stretch in view.
    shows(n) { return this.seen(n) && this.inView(n); }
    // Put a note in, and again in every repeat of its clip; each copy takes after the note nearest to it there.
    putIn(lane, beat, make) {
        const c = this.clipOf(lane.stem, beat);
        if (!c) return [];
        const L = c.loop * 4, a = c.from * 4, added = [];
        for (let at = a + (beat - a) % L; at < a + c.bars * 4 - 1e-6; at += L) added.push(make(at));
        this.ensureEdited().push(...added);
        this.place();
        return added;
    }

    setLoop(bars) {
        const c = this.clips && this.clips[0];
        if (!c || !(bars > 0)) return;
        const mine = this.notes.filter((n) => n[2] === c.stem);
        const pitches = new Map(this.all.map((l) => [l.key, l.pitch]));
        const steps = against(bars) && bars < c.bars, kept = steps || (against(c.loop) && c.loop < c.bars);
        const name = `Repeat every ${loopName(bars)}`;
        if (repeats(this.ctx.piece(), mine, c, bars, pitches)) {
            if (!kept) return this.ctx.setLoop(c, bars);
            // How it goes round against the bar cannot be told from its notes alone, so the clip is kept with it.
            this.ctx.begin();
            const entry = this.ctx.editEntry();
            c.loop = bars;
            entry.clips = withClip(entry.clips, c);
            this.ctx.commit(name);
        } else {
            // Shorter than the pattern: its first bars are played over the rest. A note longer than that is left as it is,
            // or against the bar is cut to it, since there the next time round has to start on time.
            this.ctx.begin();
            const list = this.ensureEdited(), a = c.from * 4, L = bars * 4, end = a + c.bars * 4, beat = this.ctx.piece().beat;
            const cut = (n, to) => { if (typeof n[4] === "number") n[4] = Math.min(n[4], to); else if (typeof n[3].len === "number") n[3].len = Math.min(n[3].len, to * beat); };
            const inside = list.filter((n) => n[2] === c.stem && q(n[0]) >= a && q(n[0]) < end);
            const first = inside.filter((n) => q(n[0]) < a + L), rest = new Set(inside.filter((n) => q(n[0]) >= a + L));
            const next = list.filter((n) => !rest.has(n));
            if (steps) for (const n of first) cut(n, L);
            for (let at = L; at < c.bars * 4 - 1e-6; at += L) for (const n of first) {
                if (lengthOf(this.ctx.piece(), n) > L || q(n[0]) + at >= end) continue;
                const m = JSON.parse(JSON.stringify(n)); m[0] += at; if (steps) cut(m, end - m[0]); next.push(m);
            }
            list.splice(0, list.length, ...next.sort((x, y) => x[0] - y[0]));
            c.loop = bars;
            if (kept) { const entry = this.ctx.editEntry(); entry.clips = withClip(entry.clips, c); }
            this.ctx.commit(name);
        }
    }

    // ---- chords (chords.js) ----
    keysFrom(key) { return chordKeys(chord.id, key, chord.spread, chord.fit ? this.ctx.chordScale() : null, chord.turn); }
    // The lowest selected note at each start, one repeat of a clip: what a chord picked is built on.
    rootsSelected() {
        const lane = this.mode === "roll" && this.lanes && this.lanes[0], low = new Map();
        if (lane) for (const n of this.selected) if (this.shows(n) && !this.items.get(n).pass && isFinite(pitchOf(n, lane.pitch))) { const b = q(n[0]), m = low.get(b); if (!m || pitchOf(n, lane.pitch) < pitchOf(m, lane.pitch)) low.set(b, n); }
        return [...low.values()];
    }
    setChord(change) {
        pickChord(change);
        const lane = this.lanes[0], roots = chord.id ? this.rootsSelected() : [];
        if (!roots.length) {
            this.refresh();
            if (chord.id && !this.ctx.playing()) this.hearChord(lane, Math.round(pitchOf(this.template(lane, this.from * 4), lane.pitch)));
            return;
        }
        // Each selected chord (or note) in the new shape, on the bottom note it has.
        this.ctx.begin();
        const notes = this.ensureEdited(), at = new Set(roots.map((n) => q(n[0]))), keep = new Set(roots.flatMap((n) => this.group(n)));
        const gone = new Set([...this.selected].filter((n) => this.shows(n) && !this.items.get(n).pass && at.has(q(n[0]))).flatMap((n) => this.group(n)).filter((n) => !keep.has(n)));
        for (let i = notes.length - 1; i >= 0; i--) if (gone.has(notes[i])) notes.splice(i, 1);
        const chosen = new Set(keep);
        for (const root of roots) for (const n of this.group(root)) {
            const key = Math.round(pitchOf(n, lane.pitch));
            for (const k of this.keysFrom(key)) {
                if (k === key || this.noteOn(notes, lane, n[0], k)) continue;
                const m = JSON.parse(JSON.stringify(n));
                delete m[3].slideFrom;
                this.tune(m, lane, k);
                notes.push(m); chosen.add(m);
            }
        }
        notes.sort((a, b) => a[0] - b[0]);
        this.selected = chosen;
        this.ctx.commit(roots.length > 1 ? "Change chords" : "Change a chord");
        this.ctx.again();
        const first = q(Math.min(...roots.map((n) => n[0])));
        if (!this.ctx.playing()) for (const n of chosen) if (q(n[0]) === first) this.hear(n);
    }
    noteOn(notes, lane, beat, key) { return notes.some((n) => n[1] === lane.def && n[2] === lane.stem && q(n[0]) === q(beat) && Math.round(pitchOf(n, lane.pitch)) === key); }
    // The chord from a key, heard for a beat; a single note where none is picked.
    hearChord(lane, key) {
        if (!isFinite(key)) return;
        const t = this.template(lane, this.from * 4);
        for (const k of this.keysFrom(key)) {
            const n = [0, lane.def, lane.stem, {...t[3]}, chord.id && t[4] != null ? Math.max(1, t[4]) : t[4], t[5]];
            if (chord.id) delete n[3].slideFrom;
            this.tune(n, lane, k);
            this.ctx.audition(n);
        }
    }
    // Where a press would put a chord, or carried notes (`at.keys`) would go, drawn faintly with the name; null takes it away.
    ghost(at) {
        const lane = this.lanes && this.lanes[0], mark = at ? `${at.beat}|${at.keys || at.key}|${chord.id}|${this.keyH}` : null;
        if (mark === this.ghostAt) return;
        this.ghostAt = mark;
        this.canvas.parentElement.querySelectorAll(".ed-ghost").forEach((x) => x.remove());
        if (!at) return;
        const keys = at.keys || this.keysFrom(at.key), len = lengthOf(this.ctx.piece(), this.template(lane, at.beat)) * 4 || 0.75;
        for (const k of keys) {
            const row = lane.row.get(k);
            if (row === undefined) continue;
            const d = document.createElement("div");
            d.className = at.keys ? "ed-ghost carried" : "ed-ghost";
            Object.assign(d.style, {left: (at.beat - this.from * 4) * 4 * this.stepW + "px", top: lane.y + row * this.keyH + "px", width: Math.max(4, len * this.stepW) + "px", height: this.keyH - 1 + "px", background: this.ctx.colour(lane.stem)});
            if (k === keys[0]) { const t = document.createElement("span"); t.textContent = (keys.length > 1 && chordName(keys)) || (at.keys ? noteName(k) : ""); d.append(t); }
            this.canvas.parentElement.append(d);
        }
    }

    // ---- the words of a voice that speaks (words.js): a lane of blocks under its piano roll ----
    // A block is pressed to select it (shift adds), dragged to move it, dragged by an edge to stretch it, pressed twice to
    // write in it; a press on an empty place writes from there. Its column shows up through the notes (draw).
    wordy() { const l = this.mode === "roll" && this.lanes && this.lanes[0]; return l && speaks(this.ctx.piece(), l.def) ? l : null; }
    pinnedH() { return this.autoH() + (this.wordy() ? WORDS_H : 0); }
    wordShown(n) { const l = isWord(n) && this.wordy(); return !!l && n[2] === l.stem && this.items.has(n) && this.inView(n); }
    words() { return (this.notes || []).filter((n) => this.wordShown(n) && !this.items.get(n).pass).sort((a, b) => a[0] - b[0]); }
    wordX(beat) { return (beat - this.from * 4) * 4 * this.stepW; }
    // The voice's notes, and the words and notes joined.
    voiced() { const l = this.wordy(); return this.notes.filter((n) => n[1] + "|" + n[2] === l.key && this.items.has(n)); }
    drawWords() {
        const lane = this.wordy(), box = this.wordsEl, name = this.el.querySelector(".ed-words-name");
        box.hidden = name.hidden = !lane;
        box.querySelectorAll(".w").forEach((x) => x.remove());
        if (!lane) return;
        box.style.bottom = name.style.bottom = this.autoH() + "px";
        box.style.width = this.w + "px";
        const words = this.words(), ghosts = new Set(joins(words, this.voiced()).filter((j) => j.ghost).map((j) => j.word));
        for (const n of words) {
            const b = document.createElement("button"), say = n[6];
            b.type = "button";
            b.className = "w" + (say.guess ? " guess" : "") + (ghosts.has(n) ? " hollow" : "") + (this.selected.has(n) ? " on" : "");
            b.textContent = say.w;
            b.title = `${say.p}${say.guess ? " (a guess: the word is not in the dictionary; its sounds can be mended below)" : ""}${ghosts.has(n) ? "\nNo note above it: said at the last pitch" : ""}\nDrag to move, an edge to stretch; press twice to write`;
            Object.assign(b.style, {left: this.wordX(n[0]) + "px", width: Math.max(6, n[4] * 4 * this.stepW - 1) + "px"});
            b.addEventListener("click", (e) => { if (e.detail === 0) this.writeWord(n[0], n); }); // Enter, on one tabbed to.
            box.append(b);
        }
    }
    wordAt(e) {
        const x = e.clientX - this.wordsEl.getBoundingClientRect().left, n = [...this.words()].reverse().find((n) => x >= this.wordX(n[0]) && x <= this.wordX(endOf(n)));
        if (!n) return {x};
        const a = this.wordX(n[0]), w = this.wordX(endOf(n)) - a, edge = Math.min(6, w / 4);
        return {x, n, edge: x < a + edge ? "start" : x > a + w - edge ? "end" : null};
    }
    // How far some words can go, in beats, before they meet a word that stays or the end of their clip's repeat.
    wordRoom(moving, edge) {
        const all = this.notes.filter((n) => isWord(n)), set = new Set(moving);
        let lo = -Infinity, hi = Infinity;
        for (const n of moving) {
            const [a, b] = this.span(n), others = all.filter((m) => m !== n && m[2] === n[2] && (edge || !set.has(m)));
            const before = Math.max(a, ...others.filter((m) => m[0] < n[0]).map(endOf).filter((x) => x <= n[0] + 1e-6)), after = Math.min(b, ...others.filter((m) => m[0] > n[0]).map((m) => m[0]));
            const least = Math.min(n[4], 0.25);
            lo = Math.max(lo, edge === "end" ? least - n[4] : before - n[0]);
            hi = Math.min(hi, edge === "start" ? n[4] - least : after - endOf(n));
        }
        return (d) => Math.max(Math.min(0, lo), Math.min(Math.max(0, hi), d));
    }
    wordDown(e) {
        if (e.target.tagName === "INPUT") return;
        const open = this.wordsEl.querySelector("input");
        if (open) { open.blur(); return; }
        const {x, n, edge} = this.wordAt(e);
        if (e.button !== 0) return;
        if (!n) {
            const beat = this.from * 4 + Math.floor(x / this.stepW) / 4, lane = this.wordy();
            const up = () => { if (this.clipOf(lane.stem, beat)) this.writeWord(beat, null); };
            window.addEventListener("pointerup", up, {once: true}); // Then, or the press takes the box's focus away.
            return;
        }
        const again = this.pressed && this.pressed.n === n && performance.now() - this.pressed.at < 400;
        this.pressed = {n, at: performance.now()};
        const had = this.selected.has(n);
        if (!had && !e.shiftKey) this.selected.clear();
        for (const m of this.group(n)) had && e.shiftKey ? this.selected.delete(m) : this.selected.add(m);
        if (!again && !e.shiftKey) this.hear(n);
        this.ctx.begin();
        const words = [...this.selected].filter(isWord), room = this.wordRoom(words, edge), start = [...this.selected].map((m) => ({n: m, beat: m[0], len: m[4]})), x0 = e.clientX;
        let changed = false;
        this.drag = true;
        const move = (ev) => {
            const d = room(Math.round((ev.clientX - x0) / this.stepW) / 4);
            if (d) { changed = true; this.ensureEdited(); }
            for (const s of start) {
                if (!edge) this.shift(s.n, s.beat, s.beat + d);
                else if (isWord(s.n)) { if (edge === "start") s.n[0] = s.beat + d; s.n[4] = edge === "start" ? s.len - d : s.len + d; }
            }
            this.draw();
        };
        const up = () => {
            window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
            this.drag = false;
            if (changed) { this.ctx.editEntry().notes.sort((a, b) => a[0] - b[0]); this.ctx.commit(edge ? "Stretch words" : "Move words"); this.ctx.again(); return; }
            this.ctx.cancel(); this.draw(); this.showInspector();
            if (again) this.writeWord(n[0], n);
        };
        window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
        this.draw();
    }
    wordMenu(e, n) {
        if (!this.selected.has(n)) { this.selected.clear(); for (const m of this.group(n)) this.selected.add(m); this.draw(); this.showInspector(); }
        const several = [...this.selected].filter((m) => this.wordShown(m) && !this.items.get(m).pass).length > 1;
        showMenu(e, [{label: "Write…", key: "Double click", off: several, run: () => this.writeWord(n[0], n)}, {label: "Split into syllables", off: several, run: () => this.writeInto(n, n[6].w, true)},
            {label: "Duplicate", key: "Ctrl+D", run: () => this.duplicate()}, null, {label: "Take out", key: "Delete", danger: true, run: () => this.deleteSelected()}]);
    }
    // A box to write in, over word `n` or from an empty beat. Enter writes it, Tab goes on to the next, Escape leaves it.
    writeWord(beat, n) {
        const input = document.createElement("input"), was = n ? n[6].w.replace("·", "") : "", view = this.view;
        let done = false;
        input.value = was; input.spellcheck = false;
        input.setAttribute("aria-label", n ? "This word" : "Words from here on");
        input.style.left = Math.max(0, Math.min(this.w - 130, this.wordX(beat))) + "px";
        const finish = async (write, next = 0) => {
            if (done) return;
            done = true;
            const text = input.value.trim();
            input.remove();
            let last = n || null;
            if (write && n && !text) { this.selected = new Set(this.group(n)); this.deleteSelected(); last = null; }
            else if (write && text !== was) {
                last = n ? await this.writeInto(n, text) : await this.layWords(text, beat, (this.words().find((w) => w[0] > beat) || [Infinity])[0], false);
                if (!last) return;
            }
            if (!next || this.view !== view || !this.wordy()) return;
            const all = this.words(), from = last ? last[0] : beat, to = next > 0 ? all.find((w) => w[0] > from + 1e-6) : (n ? all.filter((w) => w[0] < n[0]).pop() : all.filter((w) => w[0] < beat).pop());
            if (to) this.writeWord(to[0], to); else if (next > 0 && last && endOf(last) < (this.from + this.viewBars) * 4 - 1e-6) this.writeWord(endOf(last), null);
        };
        input.addEventListener("keydown", (e) => {
            e.stopPropagation();
            if (e.key === "Enter") finish(true); else if (e.key === "Escape") finish(false);
            else if (e.key === "Tab") { e.preventDefault(); finish(true, e.shiftKey ? -1 : 1); }
        });
        input.addEventListener("blur", () => finish(true));
        this.wordsEl.append(input);
        input.focus(); input.select();
    }
    // Written words as syllables, or null with the reason said; nothing either if something else was opened meanwhile.
    async syllables(text, split = this.el.querySelector(".words-split").checked) {
        const view = this.view, key = this.sound;
        let list;
        try { list = await this.ctx.words(text, !split); } catch (e) { this.say(e.message); return null; }
        list = list.filter((s) => s.w !== "-"); // (Held on by stretching the block.)
        if (!list.length) { this.say("There are no words in that."); return null; }
        return this.wordy() && this.view === view && this.sound === key ? list : null;
    }
    // New text for one word. More than one syllable shares out the time it had, or takes some of the room after it where
    // that is too little; no other word is touched. Answers the last block.
    async writeInto(n, text, split) {
        const list = await this.syllables(text, split), k = list && list.length;
        if (!k || !this.notes.includes(n)) return null;
        if (split && k < 2) { this.say("That is one syllable already."); return null; }
        const next = this.words().find((w) => w[0] > n[0] + 1e-6), room = Math.min((this.from + this.viewBars) * 4, next ? next[0] : Infinity) - n[0];
        const span = n[4] / k >= 0.25 - 1e-6 ? n[4] : Math.max(n[4], Math.min(room, k * 0.5)), whole = span * 4 >= k;
        const at = (i) => i === k ? span : whole ? Math.round(i * span * 4 / k) / 4 : i * span / k;
        this.ctx.begin();
        const notes = this.ensureEdited();
        let last = n;
        for (const m of [...this.group(n)]) {
            const start = m[0];
            list.forEach((s, i) => {
                const w = i ? [start + at(i), WORD, m[2], {}, 0, null, null] : m;
                w[4] = at(i + 1) - at(i); w[6] = {...s};
                if (i) notes.push(w);
                if (m === n) last = w;
            });
        }
        notes.sort((a, b) => a[0] - b[0]);
        this.ctx.commit(split ? "Split a word" : `Words: ${text.length > 40 ? text.slice(0, 40) + "…" : text}`);
        this.ctx.again();
        if (!this.ctx.playing()) this.hear(n);
        return last;
    }
    // A line laid from `from` on, a block to each syllable: where notes start if there are any, or else (and after the last
    // of them) evenly. `over`: words already there are written over. Answers the last block.
    async layWords(text, from, to = Infinity, over = true) {
        const list = await this.syllables(text);
        if (!list) return null;
        const lane = this.wordy(), notes = this.voiced().filter((n) => this.inView(n) && !this.items.get(n).pass);
        to = Math.min(to, (this.from + this.viewBars) * 4);
        const on = [...new Set(notes.map((n) => q(n[0])))].filter((b) => b >= from - 1e-6 && b < to - 1e-6).sort((a, b) => a - b);
        const starts = over && on.length ? on.slice(0, list.length) : [from, ...on.filter((b) => b > from + 1e-6)].slice(0, list.length), more = list.length - starts.length, first = starts[starts.length - 1];
        let gap = on.length > 1 ? Math.max(0.25, Math.min(2, on[on.length - 1] - on[on.length - 2])) : 0.5;
        if (more) gap = Math.min(gap, Math.max(0.25, Math.floor((to - first) / (more + 1) * 4) / 4));
        for (let i = 1; i <= more && first + i * gap < to - 1e-6; i++) starts.push(first + i * gap);
        if (starts[0] >= to - 1e-6) { this.say("There is no room there."); return null; }
        // As long as the notes that start with it, up to the next word.
        const lasts = (b, i) => Math.min(starts[i + 1] ?? to, more && b >= first ? b + gap : Math.max(b + (on.includes(b) ? 0.0625 : gap), ...notes.filter((n) => q(n[0]) === b).map(endOf))) - b;
        this.ctx.begin();
        this.ensureEdited();
        const end = starts[starts.length - 1] + lasts(starts[starts.length - 1], starts.length - 1);
        if (over) this.clearWords(starts[0], end);
        // A word written into the notes themselves (a version played into another) gives way to these.
        for (const n of this.voiced()) if (n[3].say) for (const k of ["say", "noteLen", "wordAt", "noteAt", "chance", "ratchet", "ratchetTo"]) delete n[3][k];
        const made = starts.map((b, i) => this.putIn(lane, b, (at) => [at, WORD, lane.stem, {}, lasts(b, i), null, {...list[i]}])[0]).filter(Boolean);
        this.ctx.editEntry().notes.sort((a, b) => a[0] - b[0]);
        this.selected.clear();
        this.ctx.commit(`Words: ${text.length > 40 ? text.slice(0, 40) + "…" : text}`);
        this.ctx.again();
        if (made.length && !this.ctx.playing()) this.hear(made[0]);
        const left = list.length - made.length;
        if (left) this.say(`${left} syllable${left > 1 ? "s" : ""} did not fit in what is shown.`);
        return made[made.length - 1] || null;
    }
    // Takes out the words that start from beat a to beat b, in every repeat, but not those in `keep`.
    clearWords(a, b, keep = new Set()) {
        const gone = new Set(this.words().filter((w) => w[0] >= a - 1e-6 && w[0] < b - 1e-6 && !keep.has(w)).flatMap((w) => this.group(w))), notes = this.ensureEdited();
        for (let i = notes.length - 1; i >= 0; i--) if (gone.has(notes[i])) notes.splice(i, 1);
        if (gone.size) this.place();
    }
    // A note as it will be heard: a word at the notes above it, a note saying the word it starts in ("ah" with none).
    hear(n) {
        const piece = this.ctx.piece();
        if (!isWord(n) && !speaks(piece, n[1])) return this.ctx.audition(n);
        const notes = this.notes.filter((x) => x[2] === n[2] && !isWord(x) && speaks(piece, x[1])), of = isWord(n) ? joins([n], notes) : joins(this.notes.filter((w) => isWord(w) && w[2] === n[2]), [n]).filter((j) => !j.ghost).slice(0, 1);
        const list = of.filter((j) => j.word[3].say && (j.note || j.word[3].by));
        if (!list.length) return isWord(n) ? undefined : this.ctx.audition(n);
        for (const j of list) this.ctx.audition(spoken(j, piece.beat, piece), (j.from - list[0].from) * piece.beat);
    }

    // ---- the automation lane ----
    // Everything a curve can be drawn for: [{key, title, lo, hi, log, at: the channels it is on (or "(mix)" and the like), part and label:
    // what it is called in the picker, silent: whether its sound plays no notes in this section}].
    autoTargets(piece, entry, notes) {
        const out = [], studio = this.ctx.studio(), order = this.ctx.order(), plays = new Set(notes.map((n) => n[1]));
        // Every dial of every sound, whether or not it plays in this section.
        const on = new Map();
        for (const s of piece.sounds) if (order.includes(s.stem)) on.set(s.def, [...(on.get(s.def) || []), s.stem]);
        for (const def of plays) if (!on.has(def)) { const at = [...new Set(notes.filter((n) => n[1] === def).map((n) => n[2]))].filter((s) => order.includes(s)); if (at.length) on.set(def, at); }
        for (const [def, at] of on) {
            const about = this.ctx.about(def), part = about.title, all = this.ctx.dials(def).map(([c, lo, hi]) => ({c, lo, hi, ...about.dial(c)}));
            // (One that does nothing as the sound is set is left out, unless it has a curve; switches come last.)
            for (const d of [...all.filter((x) => !x.turns), ...all.filter((x) => x.turns)]) {
                const key = `${def}.${d.c}`;
                if (d.idle && !((entry.auto || {})[key] || []).length) continue;
                out.push({key, def, control: d.c, lo: d.lo, hi: d.hi, at, part, label: d.label, hint: d.hint, silent: !plays.has(def), title: `${part} · ${d.label}`});
            }
        }
        // The mixer's strips and, on a track, the desk.
        for (const stem of order) {
            for (const [c, label, hi] of [["level", "level", 2], ["echo", returnName(studio, "echo"), 1], ["verb", returnName(studio, "verb"), 1], ["duck", "duck", 1]]) {
                out.push({key: `mix.${stem}.${c}`, def: "mix", control: c, stem, lo: 0, hi, at: [stem], part: "Mixer", label, hint: c === "echo" || c === "verb" ? `How much of it goes to ${label}` : "", title: `${this.ctx.shownAs(stem)} · Mixer · ${label}`});
            }
        }
        // The effects' knobs: those of a channel, and those of the whole mix and the returns, which are everyone's.
        const spec = this.ctx.effects();
        for (const stem of spec ? [...order, ...Object.keys(studio.effects || {}).filter((k) => isShared(k) && !(k in SHARED)), ...Object.keys(SHARED)] : []) {
            const chain = chainOf(studio, stem), name = (d) => { const same = chain.filter((x) => x.type === d.type); return spec[d.type].title + (same.length > 1 ? ` ${same.indexOf(d) + 1}` : ""); };
            const place = isShared(stem) ? Name(nameOf(studio, stem)) : null;
            for (const d of chain) for (const [k, [label, lo, hi, log]] of Object.entries(spec[d.type].curves || {})) {
                out.push({key: curveKey(d, k), def: "fx", control: k, stem, lo, hi, log: !!log, shared: isShared(stem), at: [stem], place, part: name(d), label, title: `${place || this.ctx.shownAs(stem)} · ${name(d)} · ${label}`});
            }
        }
        for (const which of Object.keys(piece.returns)) for (const [c, d] of returnDials(piece, which, studio)) {
            const name = returnName(studio, which), label = d.label.toLowerCase();
            out.push({key: `${which}.${c}`, def: which, control: c, lo: d.lo, hi: d.hi, shared: true, at: [`(${which})`], place: name, part: name, label, title: `${name} · ${label}`});
        }
        // The tempo, half as fast to half as fast again: a section with no curve plays at the track's own.
        out.push({key: TEMPO, def: "tempo", control: "bpm", lo: Math.round(piece.bpm * 0.5), hi: Math.round(piece.bpm * 1.5), shared: true, at: ["tempo"], place: "Tempo", part: "Tempo", label: "BPM", hint: `The track's own is ${piece.bpm}`, title: "Tempo · BPM"});
        if (piece.masterNode !== null && (piece.defaults.master || {}).push !== undefined) {
            for (const [c, lo, hi] of [["push", 0.2, 12], ["makeup", 0.5, 2]]) out.push({key: `desk.${c}`, def: "desk", control: c, lo, hi, shared: true, at: ["desk"], place: "Desk", part: "Desk", label: c, title: `Desk · ${c}`});
        }
        for (const key of Object.keys(entry.auto || {})) {
            if (out.some((t) => t.key === key) || key.startsWith("fx.")) continue;
            const [def, c] = key.split(".");
            const vals = entry.auto[key].map((p) => p[1]);
            out.push({key, def, control: c, lo: Math.min(0, ...vals), hi: Math.max(1, ...vals), at: on.get(def) || ["other"], place: "Others", part: def, label: c, title: `${def} · ${c}`});
        }
        return out;
    }

    chooseAuto(piece, entry, notes, turned) {
        this.targets = this.autoTargets(piece, entry, notes);
        const track = this.ctx.track(), real = new Set(this.targets.map((t) => t.key));
        if (track !== this.autoTrack) { this.autoTrack = track; this.autoKept = this.lanesSaved()[track] || []; this.autoHigh = this.lanesSaved("studio.autoHeights")[track] || {}; this.autoKeys = []; turned = true; }
        // The lanes stay as they are from one section to the next. When other clips are chosen they are those of the clips' own channels
        // and of what is everyone's; where there are none, the first that has a curve.
        const near = (t) => !this.stems || t.shared || t.at.some((s) => this.stems.has(s)), had = this.autoKeys.length;
        this.autoKeys = turned ? this.autoKept.filter((k) => real.has(k) && near(this.autoTarget(k))) : this.autoKeys.filter((k) => real.has(k));
        if (!this.autoKeys.length && (turned || had)) { const t = this.targets.find((t) => this.autoPoints(t.key).length && near(t)); if (t) this.autoKeys = [t.key]; }
    }

    // Which lanes a track has open, kept in this browser.
    lanesSaved(name = "studio.autoLanes") { try { return JSON.parse(localStorage.getItem(name)) || {}; } catch (e) { return {}; } }
    // How high the lane of a control is: as it was dragged, or the usual.
    laneH(key) { return (this.autoHigh || {})[key] || AUTO_H; }
    // `h` null for the usual. The lanes under it stay where they are, and those over it move.
    setLaneH(key, h) {
        if (h === null) delete this.autoHigh[key]; else this.autoHigh[key] = Math.round(Math.max(AUTO_LEAST, Math.min(AUTO_MOST, h)));
        try { const all = this.lanesSaved("studio.autoHeights"); if (Object.keys(this.autoHigh).length) all[this.autoTrack] = this.autoHigh; else delete all[this.autoTrack]; localStorage.setItem("studio.autoHeights", JSON.stringify(all)); } catch (e) { /* not kept */ }
        const names = this.autoNames, under = names.scrollHeight - names.scrollTop - names.clientHeight;
        this.sizeAuto();
        names.scrollTop = this.autosEl.scrollTop = names.scrollHeight - names.clientHeight - under;
        this.drawWords();
        this.drawAuto();
    }
    // Its top edge, held: up makes it higher.
    dragLane(e, i) {
        const key = this.autoKeys[i];
        if (e.button !== 0 || !key) return;
        e.preventDefault();
        const y = e.clientY, h = this.laneH(key), was = this.autoHigh[key] ?? null, at = e.currentTarget;
        at.setPointerCapture(e.pointerId);
        const move = (ev) => { if (ev.clientY !== y || this.laneH(key) !== h) this.setLaneH(key, h + y - ev.clientY); };
        const up = () => { at.removeEventListener("pointermove", move); at.removeEventListener("lostpointercapture", up); };
        at.addEventListener("pointermove", move); at.addEventListener("lostpointercapture", up);
        escapable(() => { up(); this.setLaneH(key, was); });
    }
    // Whether the pointer is on a lane's top edge over its curve, and not on a point there.
    onEdge(e, i) {
        const key = this.autoKeys[i], t = this.autoTarget(key), r = this.autoRows[i].canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
        return !!t && y < AUTO_EDGE && !this.autoPoints(key).some((p) => { const [px, py] = this.autoXY(p, t, this.laneH(key)); return Math.hypot(px - x, py - y) < 7; });
    }
    // The lanes, as chosen: `keys` is what they draw from now on. Lanes that are out of sight are kept.
    setAutoLanes(keys) {
        const was = new Set([...this.autoKeys, ...keys]);
        this.autoKept = [...this.autoKept.filter((k) => !was.has(k)), ...keys];
        this.autoKeys = keys;
        try { const all = this.lanesSaved(); if (this.autoKept.length) all[this.autoTrack] = this.autoKept; else delete all[this.autoTrack]; localStorage.setItem("studio.autoLanes", JSON.stringify(all)); } catch (e) { /* not kept */ }
        this.showAuto();
        this.drawWords(); // They stand on the lanes.
        this.drawAuto();
    }
    // A lane more; one with no curve in it makes way where `instead`.
    addAutoLane(key, instead) {
        if (!this.autoKeys.includes(key)) {
            const i = instead ? this.autoKeys.findIndex((k) => !this.autoPoints(k).length) : -1;
            this.setAutoLanes(i < 0 ? [...this.autoKeys, key] : this.autoKeys.map((k, n) => n === i ? key : k));
        }
        const row = this.autoRows[this.autoKeys.indexOf(key)];
        if (row) this.autoNames.scrollTop = Math.max(row.name.offsetTop + row.name.offsetHeight - this.autoNames.clientHeight, Math.min(this.autoNames.scrollTop, row.name.offsetTop));
    }

    // One lane's name and its canvas.
    autoRow(i) {
        const name = document.createElement("div"), canvas = document.createElement("canvas"), on = (q, fn) => name.querySelector(q).addEventListener("click", fn);
        name.className = "ed-auto-name"; canvas.className = "ed-auto";
        name.innerHTML = `<div class="auto-grip" role="separator" aria-orientation="horizontal" aria-label="Height of this lane" tabindex="0" title="Drag to make this lane higher or lower. Double click for the usual height"></div><div class="auto-row"><button class="auto-target" type="button" aria-haspopup="dialog"><span class="n"></span><span class="arrow">▾</span></button><button class="auto-close" type="button" title="Take this lane away. Its curve stays" aria-label="Take this lane away">×</button></div><span class="auto-hint dim" title="Click in the lane: a point. Drag: move it. Right button: take it out. Double click here: clear the curve."></span>`;
        on(".auto-target", () => this.pickAuto(i));
        on(".auto-close", () => this.setAutoLanes(this.autoKeys.filter((k, n) => n !== i)));
        name.addEventListener("dblclick", (e) => { if (!this.justFolded() && !e.target.closest("button") && this.autoKeys[i]) this.clearAuto(this.autoKeys[i]); });
        const grip = name.querySelector(".auto-grip"), usual = () => { if (this.autoKeys[i]) this.setLaneH(this.autoKeys[i], null); };
        grip.addEventListener("pointerdown", (e) => this.dragLane(e, i));
        grip.addEventListener("dblclick", (e) => { e.stopPropagation(); usual(); }); // (Beside it, that clears the curve.)
        grip.addEventListener("keydown", (e) => {
            if (!this.autoKeys[i] || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
            e.preventDefault(); e.stopPropagation(); // Else the arrows nudge the notes.
            this.setLaneH(this.autoKeys[i], this.laneH(this.autoKeys[i]) + (e.key === "ArrowUp" ? 12 : -12));
        });
        canvas.addEventListener("pointerdown", (e) => { if (e.button === 0 && this.onEdge(e, i)) this.dragLane(e, i); else this.autoDown(e, i); });
        canvas.addEventListener("pointermove", (e) => { if (!e.buttons) canvas.style.cursor = this.onEdge(e, i) ? "ns-resize" : ""; });
        canvas.addEventListener("dblclick", (e) => { if (this.onEdge(e, i)) usual(); });
        canvas.addEventListener("contextmenu", (e) => e.preventDefault());
        return {name, canvas};
    }
    // The section's curves: with clips chosen, those of their channels and of what is everyone's.
    curvesHere() { return this.targets.filter((t) => this.autoPoints(t.key).length && (!this.stems || t.shared || t.at.some((s) => this.stems.has(s)))).map((t) => t.key); }

    // What each lane is on, and how many curves the section has.
    showAuto() {
        const n = Math.max(1, this.autoKeys.length);
        while (this.autoRows.length < n) { const row = this.autoRow(this.autoRows.length); this.autoRows.push(row); this.autoNames.append(row.name); this.autosEl.append(row.canvas); }
        while (this.autoRows.length > n) { const row = this.autoRows.pop(); row.name.remove(); row.canvas.remove(); }
        const curves = this.targets.filter((t) => this.autoPoints(t.key).length).length, here = this.curvesHere();
        this.autoRows.forEach(({name}, i) => {
            const t = this.autoTarget(this.autoKeys[i]), b = name.querySelector(".auto-target");
            b.querySelector(".n").textContent = t ? (this.autoPoints(t.key).length ? "● " : "") + t.title : this.targets.length ? "Pick what to automate…" : "Nothing here to automate";
            b.disabled = !this.targets.length;
            b.title = t ? `${t.title}. Press to pick another` : "Pick what this lane draws a curve for, through the section";
            name.querySelector(".auto-close").hidden = name.querySelector(".auto-grip").hidden = !t;
            name.querySelector(".auto-hint").textContent = t && t.silent ? "it plays no notes in this section" : t ? "right button: take out · double click here: clear" : "";
        });
        const head = this.el.querySelector(".auto-head"), all = head.querySelector(".auto-all");
        head.querySelector(".auto-count").textContent = curves ? `● ${curves}` : "";
        all.disabled = !here.length || (here.length === this.autoKeys.length && here.every((k) => this.autoKeys.includes(k)));
        all.title = `A lane for each curve of ${this.stems ? "the channels chosen" : "this section"}, and no others`;
        head.querySelector(".auto-add").disabled = !this.targets.length;
        this.sizeAuto();
    }

    // The picker: for lane `i`, or, with null, to add lanes.
    pickAuto(i) {
        const entry = this.entry(), piece = this.ctx.piece(), adds = i === null;
        if (!entry || !this.targets.length) return;
        let now = this.autoKeys[adds ? this.autoKeys.length - 1 : i];
        const pick = (key, add) => {
            const keys = this.autoKeys, has = keys.includes(key);
            if (adds && has) { this.setAutoLanes(keys.filter((k) => k !== key)); now = key; return; }
            if (add) { this.addAutoLane(key); if (adds) now = key; return; }
            // One that has a lane already changes places with this one.
            this.setAutoLanes(now === undefined || !keys.includes(now) ? [...keys.filter((k) => k !== key), key] : keys.map((k) => k === now ? key : k === key ? now : k));
            now = key;
        };
        showAutoPicker(this.el.querySelector(".ed-auto-side"), {section: entryInfo(piece, entry).name, adds, targets: this.targets, rows: this.ctx.rows(), stems: this.stems, beats: this.bars * 4,
            colour: (s) => this.ctx.colour(s), shown: (s) => this.ctx.shownAs(s), now: () => now, laned: (key) => this.autoKeys.includes(key), points: (key) => this.autoPoints(key),
            pick, clear: (key) => this.clearAuto(key)});
    }

    clearAuto(key) {
        if (!this.autoPoints(key).length) return;
        this.ctx.begin();
        const entry = this.ctx.editEntry();
        delete entry.auto[key]; if (!Object.keys(entry.auto).length) delete entry.auto;
        this.ctx.commit("Clear the curve");
    }

    // Folded, the lanes are one thin strip: its button, how many curves the section has, and the first lane's curve in small.
    // How high all of them stand: they leave some of the notes in sight, and scroll past that.
    autoH() {
        if (this.autoFolded) return AUTO_FOLDED;
        const all = AUTO_FOLDED + (this.autoKeys.length ? this.autoKeys.reduce((n, k) => n + this.laneH(k), 0) : AUTO_H), room = this.body.clientHeight;
        return room ? Math.min(all, Math.max(AUTO_FOLDED + AUTO_H, room - NOTES_LEAST - (this.wordy() ? WORDS_H : 0))) : all;
    }

    sizeAuto() {
        const dpr = window.devicePixelRatio || 1, scroll = this.autoNames.scrollTop;
        const size = (canvas, h) => {
            canvas.width = this.w * dpr; canvas.height = h * dpr;
            canvas.style.width = this.w + "px"; canvas.style.height = h + "px";
            canvas.getContext("2d").setTransform(dpr, 0, 0, dpr, 0, 0);
        };
        size(this.autoBars, AUTO_FOLDED);
        this.autoRows.forEach(({name, canvas}, i) => { const h = this.laneH(this.autoKeys[i]); if (!this.autoFolded) size(canvas, h); name.style.height = h + "px"; });
        this.autoIs = this.autoH();
        this.autoBars.title = this.autoFolded ? "Open the automation lanes" : "";
        this.autoBars.classList.toggle("folded", this.autoFolded);
        this.el.querySelector(".auto-head").classList.toggle("folded", this.autoFolded);
        this.autoNames.hidden = this.autosEl.hidden = this.autoFolded;
        this.autoNames.style.height = this.autosEl.style.height = this.autoIs - AUTO_FOLDED + "px";
        this.autosEl.style.width = this.w + "px";
        this.autoNames.scrollTop = scroll; this.autosEl.scrollTop = this.autoNames.scrollTop;
        const button = this.el.querySelector(".auto-fold");
        button.title = this.autoFolded ? "Open the automation lanes" : "Fold the automation lanes away";
        button.setAttribute("aria-expanded", String(!this.autoFolded));
        button.querySelector(".auto-arrow").textContent = this.autoFolded ? "▸" : "▾";
    }

    // The second press of a double click that opened the lanes lands on what has just appeared under the pointer:
    // it must not add a point or clear the curve.
    justFolded() { return performance.now() - (this.foldedAt || -1e9) < 600; }

    foldAuto(folded) {
        this.autoFolded = folded;
        this.foldedAt = performance.now();
        try { localStorage.setItem("studio.autoFolded", folded ? "1" : "0"); } catch (e) { /* not kept */ }
        if (!this.w) return;
        this.showAuto();
        this.drawWords();
        this.drawAuto();
    }

    // A lane for a control, from outside (a knob, the Effects tab).
    automate(key) {
        if (this.autoFolded) this.foldAuto(false);
        this.refresh();
        if (this.autoTarget(key)) this.addAutoLane(key, true);
    }

    autoTarget(key) { return (this.targets || []).find((t) => t.key === key); }

    autoPoints(key) { return ((this.entry() || {}).auto || {})[key] || []; }

    // The curve runs through the whole section, whatever stretch of it the notes above show.
    autoStep() { return this.w / (this.bars * 16); }
    autoXY(p, t, h) {
        const pad = this.autoFolded ? 3 : 6;
        return [p[0] * 4 * this.autoStep(), h - pad - (t.log ? Math.log(Math.max(p[1], t.lo) / t.lo) / Math.log(t.hi / t.lo) : (p[1] - t.lo) / Math.max(1e-9, t.hi - t.lo)) * (h - 2 * pad)];
    }

    drawAuto() {
        this.drawAutoLane(this.autoBars, this.autoFolded ? this.autoKeys[0] : null, AUTO_FOLDED);
        if (!this.autoFolded) this.autoRows.forEach((row, i) => this.drawAutoLane(row.canvas, this.autoKeys[i], this.laneH(this.autoKeys[i])));
        else return;
        // The row over them: the bars, which are the whole section's.
        const g = this.autoBars.getContext("2d"), bar = this.autoStep() * 16, every = [1, 2, 4, 8, 16].find((n) => n * bar >= 26) || 32;
        g.fillStyle = "#8a8a90"; g.font = "10px system-ui, sans-serif"; g.textBaseline = "middle"; g.textAlign = "left";
        for (let b = 0; b < this.bars; b += every) g.fillText(b + 1, b * bar + 4, AUTO_FOLDED / 2);
        if (this.viewBars < this.bars) {
            const text = `the whole section, ${this.bars} bars`, w = g.measureText(text).width + 12;
            g.fillStyle = "#1a1a1c"; g.fillRect(this.w - w, 0, w, AUTO_FOLDED);
            g.fillStyle = "#8a8a90"; g.textAlign = "right"; g.fillText(text, this.w - 6, AUTO_FOLDED / 2);
        }
    }
    drawAutoLane(canvas, key, h) {
        const g = canvas.getContext("2d");
        g.clearRect(0, 0, this.w, h);
        g.fillStyle = "#1a1a1c"; g.fillRect(0, 0, this.w, h);
        const step = this.autoStep();
        if (this.viewBars < this.bars) {
            g.fillStyle = "#ffffff12"; g.fillRect(this.from * 16 * step, 0, this.viewBars * 16 * step, h);
        }
        for (let s = 0; s <= this.bars * 16; s += step >= 3 ? 4 : 16) {
            g.fillStyle = s % 16 === 0 ? "#45454b" : "#2a2a2e";
            g.fillRect(Math.round(s * step), 0, 1, h);
        }
        const t = this.autoTarget(key);
        if (!t) return;
        const pts = [...this.autoPoints(key)].sort((a, b) => a[0] - b[0]);
        g.strokeStyle = "#ffad33"; g.lineWidth = this.autoFolded ? 1 : 2;
        if (!pts.length) {
            // No curve yet: the dial's value (or the synth's own), dashed.
            const studio = this.ctx.studio(), piece = this.ctx.piece();
            const own = t.def === "mix" ? ((studio.mix || {})[t.stem] || {})[t.control] ?? (piece.strips.find((x) => x && x.stem === t.stem) || {args: {}}).args[t.control] ?? t.lo
                : t.def === "fx" ? ((c) => c.own || (t.control === "highcut" ? t.hi : Math.max(t.lo, 0)))(curveOf(this.ctx.effects(), studio, t.key))
                : t.def === "tempo" ? piece.bpm
                : t.def === "desk" ? (studio.desk || {})[t.control] ?? (piece.defaults.master || {})[t.control] ?? t.lo
                : t.shared ? returnValue(piece, studio, t.def, t.control)
                : (studio.controls || {})[t.def]?.[t.control] ?? (piece.defaults[t.def] || {})[t.control] ?? t.lo;
            const [, y] = this.autoXY([0, own], t, h);
            g.setLineDash([4, 4]); g.beginPath(); g.moveTo(0, y); g.lineTo(this.w, y); g.stroke(); g.setLineDash([]);
            return;
        }
        g.beginPath();
        const end = this.bars * 4;
        [[0, autoValue(pts, 0)], ...pts, [end, autoValue(pts, end)]].forEach((p, i) => {
            const [x, y] = this.autoXY(p, t, h);
            i ? g.lineTo(x, y) : g.moveTo(x, y);
        });
        g.stroke();
        if (this.autoFolded) return;
        g.fillStyle = "#ffd080";
        for (const p of pts) { const [x, y] = this.autoXY(p, t, h); g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill(); }
    }

    autoDown(e, i) {
        if (this.justFolded() || (e.button !== 0 && e.button !== 2)) return;
        const key = this.autoKeys[i], t = this.autoTarget(key), h = this.laneH(key);
        if (!t) return;
        const r = this.autoRows[i].canvas.getBoundingClientRect();
        const x = e.clientX - r.left, y = e.clientY - r.top;
        const level = (py) => { const f = Math.max(0, Math.min(1, (h - 6 - py) / (h - 12))); return t.log ? t.lo * (t.hi / t.lo) ** f : t.lo + f * (t.hi - t.lo); };
        const toPoint = (px, py) => [
            Math.max(0, Math.min(this.bars * 4, Math.round(px / this.autoStep()) / 4)),
            Math.round(level(py) * 1000) / 1000];
        const pts = this.autoPoints(key);
        const near = pts.find((p) => { const [px, py] = this.autoXY(p, t, h); return Math.hypot(px - x, py - y) < 7; });
        if (e.button === 2 && !near) return;
        this.ctx.begin();
        const entry = this.ctx.editEntry();
        if (!entry.auto) entry.auto = {};
        if (!entry.auto[key]) entry.auto[key] = [];
        const list = entry.auto[key];
        if (e.button === 2) {
            list.splice(pts.indexOf(near), 1); if (!list.length) delete entry.auto[key]; if (!Object.keys(entry.auto).length) delete entry.auto;
            this.ctx.commit("Take out a point");
            return;
        }
        let point = near ? list[pts.indexOf(near)] || near : null;
        if (!point) { point = toPoint(x, y); list.push(point); }
        const move = (ev) => {
            const [px, py] = toPoint(ev.clientX - r.left, ev.clientY - r.top);
            point[0] = px; point[1] = py; this.drawAuto();
        };
        const up = () => {
            window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
            list.sort((a, b) => a[0] - b[0]);
            this.ctx.commit(near ? "Move a point" : "Add a point");
        };
        window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
        this.drawAuto();
    }

    layout() {
        const steps = this.viewBars * 16;
        const {least, usual, most} = this.widths();
        this.stepW = this.zoom === null ? usual : Math.max(least, Math.min(most, this.zoom));
        const w = Math.ceil(steps * this.stepW) + 1, h = Math.max(1, this.height);
        const c = this.canvas, scale = Math.min(window.devicePixelRatio || 1, 32000 / w, Math.sqrt(6e7 / (w * h)));
        c.width = Math.round(w * scale); c.height = Math.round(h * scale); c.style.width = w + "px"; c.style.height = h + "px";
        c.getContext("2d").setTransform(scale, 0, 0, scale, 0, 0);
        this.line.style.height = h + "px";
        this.w = w;
    }

    noteRect(n, lane) {
        const x = (n[0] - this.from * 4) * 4 * this.stepW;
        const len = lengthOf(this.ctx.piece(), n) * 4 || null;
        const w = len != null ? Math.max(3, len * this.stepW) : Math.max(4, this.stepW * 0.75);
        const m = this.mode === "roll" ? Math.round(pitchOf(n, lane.pitch)) : NaN;
        if (!isFinite(m)) return {x, y: lane.y + 2, w, h: Math.min(DRUM_H, lane.h) - 4, resizable: len != null};
        const own = this.lanes[0], row = own.row.get(m);
        if (row === undefined) return null; // Its key is not shown.
        return {x, y: own.y + row * this.keyH, w, h: this.keyH - 1, resizable: len != null};
    }

    laneOf(n) { return this.lanes.find((l) => l.key === n[1] + "|" + n[2]); }

    draw() {
        this.drawWords();
        const g = this.canvas.getContext("2d"), roll = this.mode === "roll", steps = this.viewBars * 16, v0 = this.from * 4;
        g.clearRect(0, 0, this.w, this.height);
        for (const lane of this.lanes) {
            if (roll) for (const [m, i] of lane.row) {
                const y = i * this.keyH, below = lane.keys[i + 1], root = lane.scale && pitchClass(m) === this.rollView().root;
                g.fillStyle = lane.off.has(m) ? "#3a2622" : root ? "#2f2d28" : isBlack(m) ? "#1b1b1d" : "#252528"; g.fillRect(0, y, this.w, this.keyH);
                g.fillStyle = below === undefined || octaveOf(below) !== octaveOf(m) ? "#4a4a52" : "#1f1f22"; g.fillRect(0, y + this.keyH - 1, this.w, 1);
            } else {
                g.fillStyle = "#212124"; g.fillRect(0, lane.y, this.w, lane.h);
                g.fillStyle = "#2f2f33"; g.fillRect(0, lane.y + lane.h - 1, this.w, 1);
            }
        }
        for (let s = 0; s <= steps; s += this.stepW >= 5 ? 1 : 4) {
            g.fillStyle = s % 16 === 0 ? "#55555c" : s % 4 === 0 ? "#38383d" : "#2a2a2e";
            g.fillRect(Math.round(s * this.stepW), 0, 1, this.height);
        }
        // The column of each word, for the notes in it to be seen against.
        const words = this.wordy() ? this.words() : [];
        for (const n of words) {
            const x = this.wordX(n[0]), w = n[4] * 4 * this.stepW;
            g.fillStyle = this.selected.has(n) ? "#ffad3326" : "#ffad330d"; g.fillRect(x, 0, w, this.height);
            g.fillStyle = "#ffad3355"; g.fillRect(Math.round(x), 0, 1, this.height); g.fillRect(Math.round(x + w) - 1, 0, 1, this.height);
        }
        // Where a sound has no chosen clip there is nothing to edit.
        if (this.clips) for (const lane of this.lanes) {
            for (let b = 0; b < this.viewBars; b++) if (!this.clipOf(lane.stem, v0 + b * 4)) {
                g.fillStyle = "#0009"; g.fillRect(b * 16 * this.stepW, lane.y, 16 * this.stepW, lane.h);
            }
        }
        if (roll) {
            // The other pitched sounds, faintly, to play against.
            for (const n of this.notes) {
                const lane = this.all.find((l) => l.key === n[1] + "|" + n[2]);
                if (!lane || !lane.pitch || lane.key === this.sound || !this.items.has(n) || n[0] >= v0 + this.viewBars * 4) continue;
                const r = this.noteRect(n, lane);
                if (!r) continue;
                g.globalAlpha = 0.22; g.fillStyle = this.ctx.colour(lane.stem); g.fillRect(r.x + 0.5, r.y, r.w - 1, r.h); g.globalAlpha = 1;
            }
        }
        // A note already sounding when its clip begins: seen, not edited here.
        if (this.clips) for (const n of this.notes) {
            const lane = this.laneOf(n), len = lengthOf(this.ctx.piece(), n);
            if (!lane || !len || !this.keyShown(n)) continue;
            for (const c of this.clips) if (c.stem === n[2] && q(n[0]) < c.from * 4 && n[0] + len > c.from * 4 + 0.1) {
                const r = this.noteRect(n, lane), x = (c.from * 4 - v0) * 4 * this.stepW;
                g.globalAlpha = 0.2; g.fillStyle = this.ctx.colour(lane.stem); g.fillRect(x, r.y, r.x + r.w - x, r.h); g.globalAlpha = 1;
            }
        }
        // Notes, brighter for louder; those of a shorter clip's repeats dimmer.
        g.font = "9px system-ui, sans-serif"; g.textAlign = "left"; g.textBaseline = "middle";
        for (const n of this.notes) {
            if (!this.shows(n)) continue;
            const lane = this.laneOf(n), r = this.noteRect(n, lane);
            const amp = typeof n[3].amp === "number" ? n[3].amp : 1;
            g.globalAlpha = (0.45 + 0.55 * Math.min(1, Math.max(0, amp))) * (this.items.get(n).pass ? 0.5 : 1);
            g.fillStyle = this.ctx.colour(lane.stem);
            if (this.wordy() && !n[3].say) {
                // Only what has a word under it is heard: the rest is an outline.
                const loud = g.globalAlpha;
                g.globalAlpha = loud * 0.25; g.fillRect(r.x + 0.5, r.y, r.w - 1, r.h);
                g.globalAlpha = loud;
                for (const j of joins(words, [n])) if (!j.ghost) g.fillRect(this.wordX(j.from) + 0.5, r.y, (j.to - j.from) * 4 * this.stepW - 1, r.h);
            } else g.fillRect(r.x + 0.5, r.y, r.w - 1, r.h);
            g.globalAlpha = 1;
            // One with a chance is filled as far up as it is likely.
            if (chanceOf(n) < 1) {
                g.fillStyle = "#17181bcc"; g.fillRect(r.x + 1.5, r.y + 1, r.w - 3, (r.h - 2) * (1 - chanceOf(n)));
                g.strokeStyle = this.ctx.colour(lane.stem); g.lineWidth = 1; g.strokeRect(r.x + 1, r.y + 0.5, r.w - 2, r.h - 1);
            }
            // One of several quick hits is cut where each begins, lower as they grow quieter.
            const hits = hitsOf(n);
            if (hits > 1) {
                const wide = spanOf(n) * 4 * this.stepW, last = lastOf(n);
                g.fillStyle = "#17181b";
                for (let i = 0; i < hits; i++) {
                    const x = r.x + i * wide / hits, much = 1 + (last - 1) * i / (hits - 1), most = Math.max(1, last), w = Math.min(wide / hits, r.x + r.w - 1 - x);
                    if (w <= 0) break;
                    if (i) g.fillRect(x - 0.75, r.y, 1.5, r.h);
                    if (much < most) g.fillRect(x, r.y, w, (r.h - 2) * (1 - much / most));
                }
            }
            const m = pitchOf(n, lane.pitch);
            if (hits < 2 && isFinite(m) && r.w >= 22 && r.h >= 9) { g.fillStyle = "#111"; g.fillText(noteName(Math.round(m)), r.x + 3, r.y + r.h / 2 + 0.5); }
            if (this.selected.has(n)) { g.strokeStyle = "#ffad33"; g.lineWidth = 2; g.strokeRect(r.x + 1, r.y + 1, r.w - 2, r.h - 2); }
            if (n[0] >= this.bars * 4) { g.fillStyle = "#000a"; g.fillRect(r.x, r.y, r.w, r.h); }
        }
    }

    drawHead(beat) {
        // In a clip that repeats, the line goes round with the repeats.
        let x = null;
        if (beat != null && this.w) {
            const at = beat - (this.from || 0) * 4, view = this.viewBars * 4;
            const end = this.clips ? Math.max(...this.clips.map((c) => c.from + c.bars)) * 4 : this.bars * 4;
            if (at >= 0 && beat < end) x = (at % view) * 4 * this.stepW;
        }
        this.line.hidden = x === null;
        if (x !== null) this.line.style.transform = `translateX(${x}px)`;
    }

    // ---- editing ----
    ensureEdited() {
        // The first change to a section of the base writes its notes out.
        const entry = this.ctx.editEntry(); // The section as kept in studio.json, written out if need be.
        if (!entry.notes) {
            const info = entryInfo(this.ctx.piece(), entry);
            entry.notes = this.notes; // Already copies, made by entryNotes for this view.
            if (entry.bars == null) entry.bars = info.bars;
        }
        return entry.notes;
    }

    at(e) {
        const r = this.canvas.getBoundingClientRect();
        const x = e.clientX - r.left, y = e.clientY - r.top;
        const lane = this.lanes.find((l) => y >= l.y && y < l.y + l.h);
        return {x, y, lane};
    }

    hit(x, y) {
        for (let i = this.notes.length - 1; i >= 0; i--) {
            const n = this.notes[i];
            if (!this.shows(n)) continue;
            const r = this.noteRect(n, this.laneOf(n));
            if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return {n, r};
        }
        return null;
    }

    hover(e) {
        if (this.drag || this.carried) return;
        const {x, y, lane} = this.at(e);
        const h = this.hit(x, y), beat = this.from * 4 + Math.floor(x / this.stepW) / 4;
        const put = chord.id && this.mode === "roll" && lane && !h && !e.shiftKey && this.clipOf(lane.stem, beat);
        this.ghost(put ? {beat, key: lane.keys[Math.min(lane.keys.length - 1, Math.floor((y - lane.y) / this.keyH))]} : null);
        this.canvas.style.cursor = h ? (h.r.resizable && x > h.r.x + h.r.w - 5 ? "ew-resize" : "move") : "crosshair";
    }

    template(lane, beat) {
        // The note of this sound nearest in time in this section, or else anywhere in the song.
        const here = this.notes.filter((n) => n[1] === lane.def && n[2] === lane.stem);
        const pool = here.length ? here : lane.all;
        if (!pool.length) {
            // A sound with a note of its own to begin with.
            const like = (this.ctx.piece().like || {})[lane.def];
            if (like) return [0, lane.def, lane.stem, JSON.parse(JSON.stringify(like[0])), like[1] ?? null, like[2] ? [...like[2]] : null];
            // The sound's first note: its synth's own values, a sixteenth long if it has a gate.
            const own = this.ctx.piece().defaults[lane.def] || {};
            const args = {amp: 1};
            if (lane.pitch && own[lane.pitch] !== undefined) args[lane.pitch] = own[lane.pitch];
            return [0, lane.def, lane.stem, args, own.gate !== undefined ? 0.25 : null, null];
        }
        let best = pool[0];
        for (const n of pool) if (Math.abs(n[0] - beat) < Math.abs(best[0] - beat)) best = n;
        return best;
    }

    // Set a note to a key, keeping any tuning of its own.
    tune(n, lane, key) {
        const v = n[3][lane.pitch];
        if (lane.pitch === "freq" || lane.pitch === "hz") {
            const own = typeof v === "number" ? v / toHz(Math.round(toMidi(v))) : 1;
            n[3][lane.pitch] = Math.round(toHz(key) * own * 1000) / 1000;
        } else n[3][lane.pitch] = key;
    }

    // New notes at a beat, one for each key (null: a sound with no pitch), each a list of itself and its copies in the clip's repeats.
    putKeys(lane, beat, keys, like = this.template(lane, beat)) {
        return keys.map((key) => this.putIn(lane, beat, (at) => {
            const t = keys.length > 1 ? like : this.template(lane, at);
            const n = [at, lane.def, lane.stem, JSON.parse(JSON.stringify(t[3])), t[4], t[5] ? [...t[5]] : null];
            for (const k of ["say", "noteLen", "wordAt", "noteAt", "chance", "ratchet", "ratchetTo"]) delete n[3][k];
            if (keys.length > 1) delete n[3].slideFrom;
            if (key !== null) this.tune(n, lane, key);
            return n;
        }));
    }

    // ---- notes pulled from the keyboard's window (keys.js) ----
    // They keep the keys they were picked on; the pointer says only when. `carry` draws them where they would go and
    // answers that place, or null where there is none; `drop` puts them in; `carry(null)` ends it.
    carry(e, keys) {
        const over = e && this.mode === "roll" && this.lanes && this.lanes[0] && this.canvas.parentElement.contains(document.elementFromPoint(e.clientX, e.clientY));
        if (!over) {
            this.ghost(null);
            if (!e && this.carried) { this.carried = null; this.canvas.style.cursor = ""; this.refresh(); }
            return null;
        }
        if (!this.carried) {
            this.carried = keys;
            if (keys.some((k) => !this.lanes[0].row.has(k))) this.refresh();
            // Out of sight, or under the keyboard's window: the roll is moved to have them at the pointer.
            const r = this.canvas.getBoundingClientRect(), y = keys.map((k) => r.top + (this.lanes[0].row.get(k) + 0.5) * this.keyH);
            if (y.some((v) => !this.canvas.parentElement.contains(document.elementFromPoint(e.clientX, v)))) this.body.scrollTop += (Math.min(...y) + Math.max(...y)) / 2 - e.clientY;
        }
        const lane = this.lanes[0], beat = this.from * 4 + Math.floor(this.at(e).x / this.stepW) / 4;
        const at = beat >= this.from * 4 && beat < (this.from + this.viewBars) * 4 && this.clipOf(lane.stem, beat) ? {beat, keys} : null;
        this.ghost(at);
        this.canvas.style.cursor = at ? "grabbing" : "no-drop";
        return at;
    }
    drop(e, keys) {
        const at = this.carry(e, keys), lane = at && this.lanes[0], fresh = at ? keys.filter((k) => !this.noteOn(this.notes, lane, at.beat, k)) : [];
        if (fresh.length) {
            this.ctx.begin();
            const added = this.putKeys(lane, at.beat, fresh);
            this.selected = new Set(added.flat());
            this.ensureEdited().sort((a, b) => a[0] - b[0]);
            // One octave shown, and they are in another: all of them, or what was put in would vanish.
            const {octaves} = this.rollView();
            if (typeof octaves === "number" && fresh.some((k) => octaveOf(k) !== octaves)) this.setView({octaves: "all"}, false, false);
            this.carried = null; this.canvas.style.cursor = ""; this.ghost(null);
            this.ctx.commit(fresh.length > 1 ? "Put in a chord" : "Put in a note");
            for (const [n] of added) this.hear(n);
        }
        this.carry(null);
    }

    down(e) {
        this.ghost(null);
        const {x, y, lane} = this.at(e);
        if (!lane) return;
        const h = this.hit(x, y);
        if (e.button === 0 && e.shiftKey && !h) return this.boxSelect(e, x, y);
        if (e.button === 2) {
            if (h) {
                this.ctx.begin();
                const notes = this.ensureEdited();
                const gone = this.selected.has(h.n) ? [...this.selected] : this.group(h.n);
                for (const n of gone) { const i = notes.indexOf(n); if (i >= 0) notes.splice(i, 1); this.selected.delete(n); }
                this.ctx.commit("Take out notes");
            }
            return;
        }
        if (e.button !== 0) return;
        const beat = this.from * 4 + Math.floor(x / this.stepW) / 4;
        if (!h && !this.clipOf(lane.stem, beat)) return;
        this.ctx.begin();
        let mode = "move", several = false;
        if (h) {
            const had = this.selected.has(h.n);
            if (!had && !e.shiftKey) this.selected.clear();
            for (const n of this.group(h.n)) had && e.shiftKey ? this.selected.delete(n) : this.selected.add(n);
            if (h.r.resizable && x > h.r.x + h.r.w - 5) mode = "resize";
        } else {
            // Put in a copy of the nearest note of this sound, on the sixteenth pressed.
            const key = this.mode === "roll" ? lane.keys[Math.min(lane.keys.length - 1, Math.floor((y - lane.y) / this.keyH))] : null;
            const like = this.template(lane, beat), keys = key === null ? [null] : this.keysFrom(key).filter((k) => k === key || !this.noteOn(this.notes, lane, beat, k));
            const added = this.putKeys(lane, beat, keys, like);
            if (!e.shiftKey) this.selected.clear();
            for (const n of added.flat()) this.selected.add(n);
            for (const [n] of added) this.hear(n);
            several = keys.length > 1;
        }
        if (h && !e.shiftKey) this.hear(h.n);
        const start = [...this.selected].map((n) => ({n, beat: n[0], args: {...n[3]}, len: n[4], row: this.rowOf(n)}));
        const x0 = e.clientX, y0 = e.clientY;
        let changed = !h;
        this.drag = true;
        const move = (ev) => {
            const steps = Math.round((ev.clientX - x0) / this.stepW);
            // Up and down it goes by the keys shown: with a scale, along the scale.
            const down = mode === "resize" || this.mode !== "roll" ? 0 : this.rowsBy(start.map((s) => s.row), Math.round((ev.clientY - y0) / this.keyH));
            if (steps || down) { changed = true; this.ensureEdited(); }
            for (const s of start) {
                const lane = this.laneOf(s.n);
                if (mode === "resize") {
                    const dBeats = steps / 4;
                    if (isWord(s.n)) continue; // (Stretched on their own lane.)
                    if (s.len != null) s.n[4] = Math.max(0.0625, s.len + dBeats);
                    else if (typeof s.args.len === "number") s.n[3].len = Math.max(0.01, s.args.len + dBeats * this.ctx.piece().beat);
                } else {
                    this.shift(s.n, s.beat, s.beat + steps / 4);
                    if (lane && lane.pitch && s.row !== null && typeof s.args[lane.pitch] === "number") {
                        const semis = this.lanes[0].keys[s.row + down] - this.lanes[0].keys[s.row];
                        s.n[3][lane.pitch] = lane.pitch === "freq" || lane.pitch === "hz"
                            ? Math.round(s.args[lane.pitch] * Math.pow(2, semis / 12) * 1000) / 1000
                            : s.args[lane.pitch] + semis;
                    }
                }
            }
            this.draw();
        };
        const up = () => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
            this.drag = false;
            if (changed) { this.ctx.editEntry().notes.sort((a, b) => a[0] - b[0]); this.ctx.commit(mode === "resize" ? "Change note lengths" : h ? "Move notes" : several ? "Put in a chord" : "Put in a note"); }
            else { this.ctx.cancel(); this.draw(); this.showInspector(); }
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
        this.draw();
    }

    // The row a note is on in the piano roll, and how far rows can move together without one going off the keys shown.
    rowOf(n) { const l = this.laneOf(n); return this.mode === "roll" && l && l.pitch ? l.row.get(Math.round(pitchOf(n, l.pitch))) ?? null : null; }
    rowsBy(rows, d) {
        rows = rows.filter((r) => r !== null);
        if (!rows.length) return 0;
        return Math.max(-Math.min(...rows), Math.min(this.lanes[0].keys.length - 1 - Math.max(...rows), d));
    }

    boxSelect(e, x0, y0) {
        // Shift and drag on empty space: every note inside the box is selected (added to what was).
        const r = this.canvas.getBoundingClientRect();
        const move = (ev) => {
            const x1 = ev.clientX - r.left, y1 = ev.clientY - r.top;
            Object.assign(this.boxEl.style, {left: Math.min(x0, x1) + "px", top: Math.min(y0, y1) + "px", width: Math.abs(x1 - x0) + "px", height: Math.abs(y1 - y0) + "px"});
            this.boxEl.hidden = false;
            this.box = [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
        };
        const up = () => {
            window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
            if (this.box) {
                const [a, b, c, d] = this.box;
                for (const n of this.notes) {
                    if (!this.shows(n)) continue;
                    const o = this.noteRect(n, this.laneOf(n));
                    if (o.x + o.w >= a && o.x <= c && o.y + o.h >= b && o.y <= d) for (const m of this.group(n)) this.selected.add(m);
                }
            }
            this.box = null; this.boxEl.hidden = true; this.draw(); this.showInspector();
        };
        window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
    }

    selectAll() { for (const n of this.notes || []) if (this.shows(n) || this.wordShown(n)) for (const m of this.group(n)) this.selected.add(m); this.draw(); this.showInspector(); }

    say(message) {
        this.inspector.innerHTML = `<span class="warn"></span>`;
        this.inspector.firstChild.textContent = message;
    }

    copy() {
        // The selected notes as they are shown (one repeat), from the bar of the first, and how many bars they cover.
        const sel = [...this.selected].filter((n) => (this.shows(n) || this.wordShown(n)) && !this.items.get(n).pass).sort((a, b) => a[0] - b[0]);
        if (!sel.length) return false;
        const start = Math.floor(q(sel[0][0]) / 4) * 4, end = Math.max(...sel.map((n) => n[0] + (n[4] || 0.25)));
        this.clip = {notes: JSON.parse(JSON.stringify(sel)).map((n) => (n[0] -= start, n)), span: Math.max(4, Math.ceil((end - start) / 4 - 1e-6) * 4)};
        this.pasteAt = start + this.clip.span;
        this.pasteView = this.view;
        this.ctx.copied(); // In place of any clips copied in the arrangement.
        return true;
    }

    paste() {
        // Straight after what was copied (whole bars), and on after each paste; in another clip, from its start.
        if (!this.clip) return;
        const talk = this.wordy(), seen = this.clip.notes.filter((n) => this.laneOf(n) || (isWord(n) && talk && n[2] === talk.stem)); // Never into a sound that is not shown.
        if (!seen.length) {
            const of = [...new Set(this.clip.notes.map((n) => n[1]))].join(", ");
            return this.say(`The copied notes are ${of}'s, which is not shown: choose a clip of the same instrument (or Ctrl+click to add it) to paste them.`);
        }
        if (this.pasteView !== this.view) { this.pasteAt = this.from * 4; this.pasteView = this.view; }
        const end = (this.from + this.viewBars) * 4;
        const fits = seen.filter((n) => this.pasteAt + n[0] < end - 1e-6 && this.clipOf(n[2], this.pasteAt + n[0]));
        if (!fits.length) return this.say(this.clips ? "No room after the copied notes: choose a longer stretch under “Repeats every”, or another clip, to paste into." : "No room left in this section.");
        this.ctx.begin();
        const added = [], at = this.pasteAt;
        for (const n of fits) added.push(...this.putIn({stem: n[2]}, at + n[0], (beat) => { const m = JSON.parse(JSON.stringify(n)); m[0] = beat; return m; }));
        const words = added.filter((n) => this.wordShown(n));
        for (const w of words) this.clearWords(w[0], endOf(w), new Set(words));
        this.ensureEdited().sort((a, b) => a[0] - b[0]);
        this.pasteAt += this.clip.span;
        this.selected = new Set(added);
        this.ctx.commit("Paste notes");
    }

    duplicate() { if (this.copy()) this.paste(); }

    nudge(steps, semis) {
        // Arrow keys: the selection a sixteenth (or a bar) along, a semitone (or an octave) up or down on a piano roll.
        const sel = [...this.selected];
        if (!sel.length) return;
        // A semitone goes to the next key shown; with an octave, a view of one octave goes along.
        const rows = sel.map((n) => this.rowOf(n)), one = Math.abs(semis) === 1 && rows.some((r) => r !== null), down = one ? this.rowsBy(rows, -semis) : 0, keys = this.lanes[0].keys;
        if (one && !down && !steps) return;
        const words = sel.filter(isWord);
        if (words.length && steps) { steps = this.wordRoom(words)(steps / 4) * 4; if (!steps && !semis) return; }
        this.ctx.begin();
        this.ensureEdited();
        const by = semis;
        if (this.mode === "roll" && Math.abs(semis) === 12) this.follow(this.sound, Math.sign(semis));
        for (const [i, n] of sel.entries()) {
            const semis = one ? (rows[i] === null ? 0 : keys[rows[i] + down] - keys[rows[i]]) : by;
            this.shift(n, n[0], n[0] + steps / 4);
            const lane = this.laneOf(n);
            if (semis && lane && lane.pitch && typeof n[3][lane.pitch] === "number") {
                n[3][lane.pitch] = lane.pitch === "freq" || lane.pitch === "hz" ? Math.round(n[3][lane.pitch] * Math.pow(2, semis / 12) * 1000) / 1000 : n[3][lane.pitch] + semis;
            }
        }
        this.ctx.editEntry().notes.sort((a, b) => a[0] - b[0]);
        this.ctx.commit(semis ? "Move notes in pitch" : "Move notes");
        if (semis && this.group(sel[0]).length === sel.length) this.hear(sel[0]);
    }

    deleteSelected() {
        if (!this.selected.size) return;
        this.ctx.begin();
        const notes = this.ensureEdited(), what = [...this.selected].every(isWord) ? "Take out words" : "Take out notes";
        for (const n of this.selected) { const i = notes.indexOf(n); if (i >= 0) notes.splice(i, 1); }
        this.selected.clear();
        this.ctx.commit(what);
        if (what === "Take out words") this.ctx.again();
    }

    setBars(bars) {
        if (!(bars >= 1 && bars <= 64)) { this.barsInput.value = this.bars; return; }
        this.ctx.begin();
        this.ensureEdited();
        this.ctx.editEntry().bars = bars;
        this.ctx.commit("Change the section's length");
    }

    // Notes as they are seen: one that repeats counts once.
    count(notes) { return notes.filter((n) => this.seen(n) && !this.items.get(n).pass).length; }

    showInspector() {
        const words = [...this.selected].filter(isWord), sel = [...this.selected].filter((n) => !isWord(n));
        const box = this.inspector;
        box.innerHTML = "";
        if (!sel.length && !words.length) { box.innerHTML = `<span class="dim">No notes selected. ${this.count(this.notes || [])} notes in ${this.clips ? "what is shown" : "this section"}.</span>`; return; }
        const head = document.createElement("span");
        const some = words.filter((n) => !this.items.get(n)?.pass).length;
        head.textContent = `${[sel.length && this.count(sel), some && `${some} word${some > 1 ? "s" : ""}`].filter(Boolean).join(" and ")} selected:`;
        // One chord selected is named.
        const lane = this.laneOf(sel[0] || []), seen = sel.filter((n) => this.items.has(n) && !this.items.get(n).pass);
        if (this.mode === "roll" && lane && seen.length > 1 && new Set(seen.map((n) => q(n[0]))).size === 1) {
            const name = chordName(seen.map((n) => Math.round(pitchOf(n, lane.pitch))));
            if (name) head.textContent = `${name}, ${head.textContent}`;
        }
        box.appendChild(head);
        // The values every selected note carries; one typed in is set on all of them.
        const keys = !sel.length ? [] : Object.keys(sel[0][3]).filter((k) => !["chance", "ratchet", "ratchetTo"].includes(k) && sel.every((n) => typeof n[3][k] === "number"));
        for (const k of keys) {
            const vals = new Set(sel.map((n) => n[3][k]));
            const label = document.createElement("label");
            label.textContent = k;
            const input = document.createElement("input");
            input.type = "number"; input.step = "any";
            input.value = vals.size === 1 ? sel[0][3][k] : "";
            input.placeholder = vals.size > 1 ? "mixed" : "";
            input.addEventListener("change", () => {
                const v = parseFloat(input.value);
                if (!isFinite(v)) return;
                this.ctx.begin();
                this.ensureEdited();
                for (const n of sel) n[3][k] = v;
                this.ctx.commit(`Set ${k}`);
            });
            label.appendChild(input);
            box.appendChild(label);
        }
        // How often they are played (chance.js).
        if (sel.length) {
            const label = document.createElement("label"), input = document.createElement("input"), all = new Set(sel.map(chanceOf)), some = [...all].some((c) => c < 1);
            label.textContent = "chance %"; label.title = "How likely each of these is to be played, from 0 to 100. The same ones are played every time, until you roll again";
            input.type = "number"; input.min = 0; input.max = 100; input.step = 5; input.className = "ed-chance";
            input.value = all.size === 1 ? Math.round([...all][0] * 100) : ""; input.placeholder = all.size > 1 ? "mixed" : "";
            input.addEventListener("change", () => {
                const v = Math.min(100, Math.max(0, parseFloat(input.value)));
                if (!isFinite(v)) return;
                this.ctx.begin();
                this.ensureEdited();
                for (const n of sel) if (v < 100) n[3].chance = v / 100; else delete n[3].chance;
                this.ctx.commit(v < 100 ? `Chance ${v}%` : "Always play notes");
                this.ctx.again();
            });
            label.append(input);
            box.append(label);
            if (some) {
                const id = this.entry().id, dice = this.ctx.studio().dice, on = sel.filter((n) => plays(n, id, dice)).length, roll = document.createElement("button");
                roll.textContent = "Roll again"; roll.className = "ed-roll";
                roll.title = `Throw again for every note in the track that has a chance. Of the ${sel.length} selected, repeats counted, ${on} ${on === 1 ? "is" : "are"} played now`;
                roll.addEventListener("click", () => {
                    this.ctx.begin();
                    const s = this.ctx.studio();
                    s.dice = (s.dice || 0) + 1;
                    this.ctx.commit("Roll again");
                    this.ctx.again();
                });
                box.append(roll);
            }
        }
        // Several quick hits in place of one (ratchet.js).
        const strikes = sel.filter((n) => n[1] !== WORD && !speaks(this.ctx.piece(), n[1]));
        if (sel.length && strikes.length === sel.length) {
            const number = (text, title, cls, lo, hi, step, of, put, words) => {
                const label = document.createElement("label"), input = document.createElement("input"), all = new Set(sel.map(of));
                label.textContent = text; label.title = title;
                input.type = "number"; input.min = lo; input.max = hi; input.step = step; input.className = cls;
                input.value = all.size === 1 ? [...all][0] : ""; input.placeholder = all.size > 1 ? "mixed" : "";
                input.addEventListener("change", () => {
                    const v = Math.round(Math.min(hi, Math.max(lo, parseFloat(input.value))));
                    if (!isFinite(v)) return;
                    this.ctx.begin();
                    this.ensureEdited();
                    for (const n of sel) put(n[3], v);
                    this.ctx.commit(words(v));
                    this.ctx.again();
                });
                label.append(input); box.append(label);
            };
            number("ratchet", `How many quick hits each of these is played as, 1 to ${MOST_HITS}: they share out a held note's length, and fit in one step for any other sound`, "ed-ratchet", 1, MOST_HITS, 1, hitsOf,
                (v, x) => { if (x > 1) v.ratchet = x; else { delete v.ratchet; delete v.ratchetTo; } }, (x) => x > 1 ? `Ratchet of ${x}` : "One hit a note");
            if (sel.some((n) => hitsOf(n) > 1) && sel.every((n) => typeof n[3].amp === "number")) number("last hit %", "How loud the last of the quick hits is beside the first: under 100 they die away, over 100 they grow", "ed-ratchet-to", 0, 200, 5, (n) => Math.round(lastOf(n) * 100),
                (v, x) => { if (x !== 100 && v.ratchet) v.ratchetTo = x / 100; else delete v.ratchetTo; }, (x) => `Last hit of a ratchet at ${x}%`);
        }
        // What a voice that speaks says on them, in phonemes: where a word came out wrong it is mended here.
        const said = words;
        if (said.length && said.every((n) => n[6].p === said[0][6].p)) {
            const label = document.createElement("label"), input = document.createElement("input");
            label.textContent = "sounds"; input.className = "says"; input.spellcheck = false; input.value = said[0][6].p;
            input.title = "Its phonemes. Vowels: IY beat, IH bit, EH bet, AE bat, AA hot, AO law, AH but, UH book, UW boot, ER bird, EY day, AY my, OW go, AW now, OY boy. The rest as they are spelt, with CH SH TH (thin) DH (then) ZH (vision) HH (h) JH (j) NG.";
            input.addEventListener("change", async () => {
                let got;
                try { got = (await this.ctx.words(`[${input.value}]`))[0]; } catch (e) { this.say(e.message); return; }
                if (!got) return;
                this.ctx.begin();
                this.ensureEdited();
                for (const n of said) n[6] = {w: n[6].w, p: got.p};
                this.ctx.commit("Set a word's sounds");
                this.ctx.again();
                if (!this.ctx.playing()) this.hear(said[0]);
            });
            label.appendChild(input);
            box.appendChild(label);
        }
        // Glide: each selected note slides in from the note of its sound before it (its `slideFrom`), as a
        // portamento does; pressed again, the slide is taken off.
        const glides = sel.filter((n) => { const l = this.laneOf(n); return l && l.pitch && (this.ctx.piece().defaults[n[1]] || {}).slideFrom !== undefined; });
        if (glides.length) {
            const on = glides.every((n) => n[3].slideFrom > 0);
            const g = document.createElement("button");
            g.textContent = on ? "No glide" : "Glide in";
            g.title = "Slide into the selected notes from the note before each (its portamento time is the synth's porta dial)";
            g.addEventListener("click", () => {
                this.ctx.begin();
                const notes = this.ensureEdited();
                for (const n of glides) {
                    const lane = this.laneOf(n);
                    const before = notes.filter((m) => m[1] === n[1] && m[2] === n[2] && m[0] < n[0]).sort((a, b) => b[0] - a[0])[0];
                    if (on || !before) delete n[3].slideFrom;
                    else n[3].slideFrom = before[3][lane.pitch];
                }
                this.ctx.commit(on ? "Take off a glide" : "Glide into notes");
            });
            box.appendChild(g);
        }
        // An accent, for a synth that has one of its own.
        const struck = sel.filter((n) => (this.ctx.piece().defaults[n[1]] || {}).accented !== undefined);
        if (struck.length) {
            const on = struck.every((n) => n[3].accented > 0.5), a = document.createElement("button");
            a.textContent = on ? "No accent" : "Accent";
            a.title = "Accent the selected notes: how much is the synth's ACCENT knob";
            a.addEventListener("click", () => {
                this.ctx.begin();
                this.ensureEdited();
                for (const n of struck) if (on) delete n[3].accented; else n[3].accented = 1;
                this.ctx.commit(on ? "Take off an accent" : "Accent notes");
            });
            box.appendChild(a);
        }
        const del = document.createElement("button");
        del.textContent = "Take out";
        del.addEventListener("click", () => this.deleteSelected());
        box.appendChild(del);
    }
}

function isBlack(m) { return [1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12); }
function noteName(m) { return NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1); }
