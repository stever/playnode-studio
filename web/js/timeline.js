// timeline.js — the arrangement: the song's sections along the top and a row for each stem under them. A stem's
// part in a section is drawn as clips (clips.js), one for each stretch where a pattern repeats, with its notes
// small inside it and a mark where each repeat starts. The left column (each row's name, scope, meter, mute, solo
// and level) stays put while the song scrolls. The song fits the width until it is zoomed.
import {entries, entryInfo, readNotes, pitchControl} from "./track.js";
import {secondsOf} from "./tempo.js";
import {clipsOf, pitchOf, loopName} from "./clips.js";
import {speaks, isWord} from "./words.js";
import {isGroup, shapeOf} from "./rows.js";

const RULER_H = 36, ROW_MIN = 34, ROW_MAX = 72, MAX_BAR_PX = 160, MAX_W = 16000;

export class Timeline {
    constructor(el, ctx) {
        this.el = el;
        this.ctx = ctx; // {piece(), studio(), chosen(), picked(), settle(), silent(stem), colour(stem), choose(i, jump), openNotes(i, clip), pick(i, clips, how, pressed, spot), sounds(stem, always), move(from, to), unfollow(),
        //   foldHeads(on): the button at the top of the left column; song(): a click beside everything; noted({section}, {stem} or {group}): whether it has a note;
        //   layout(), groupHead(i), moveRows(items, place), renameGroup(i), called(stem), groupPressed(i)}: the order of the rows and their groups (rows.js);
        //   newClips(i, places), resizer(i, clip, side), rowMenu(e, row), clipMenu(e, i, bar, spot), sectionMenu(e, i), songMenu(e, heads): the right button's menus.
        // picked(): the clips chosen in the chosen section, or null for the whole section. settle(): called once the
        // clips have been found again, for the page to mend what is chosen.
        this.headW = 243; // The width of the left column.
        this.zoom = null; // pixels a bar; null fits the whole song
        this.follow = true;
        el.innerHTML = `<div class="tl-in"><div class="tl-ruler"><div class="tl-corner"><span></span><button type="button" class="icon" title="Fold the list of instruments away" aria-label="Fold the list of instruments away" aria-expanded="true">◂</button></div><div id="sections"></div></div><div class="tl-rows"></div><div class="tl-head-line" hidden></div><div class="tl-box" hidden></div><div class="tl-drop" hidden></div></div>`;
        this.inner = el.querySelector(".tl-in");
        this.corner = el.querySelector(".tl-corner span");
        el.querySelector(".tl-corner button").addEventListener("click", () => this.ctx.foldHeads(true));
        // A click beside the sections and rows: on the song itself.
        const beside = (e) => (e.target === el || e.target === this.inner || e.target.closest(".tl-corner")) && !e.target.closest("button");
        let pressed = false; // A drag that began on a clip can end with a click here.
        el.addEventListener("pointerdown", (e) => { pressed = beside(e); }, true);
        el.addEventListener("click", (e) => { if (pressed && beside(e)) this.ctx.song(); });
        this.ruler = el.querySelector("#sections");
        this.rowsEl = el.querySelector(".tl-rows");
        this.line = el.querySelector(".tl-head-line");
        this.box = el.querySelector(".tl-box");
        this.dropEl = el.querySelector(".tl-drop");
        this.band = null; // While clips are being dragged over: {i, clips}, drawn in place of what is chosen.
        this.rows = [];
        new ResizeObserver(() => { cancelAnimationFrame(this.wait); this.wait = requestAnimationFrame(() => this.draw()); }).observe(el);
        // The middle button drags the arrangement along, from anywhere on it. (mousedown: else the browser scrolls by itself.)
        el.addEventListener("mousedown", (e) => { if (e.button === 1) e.preventDefault(); });
        el.addEventListener("pointerdown", (e) => { if (e.button === 1) this.pan(e); });
        el.addEventListener("wheel", (e) => {
            // The wheel zooms, unless there are more rows than fit: then it scrolls them, and Ctrl with it zooms.
            // Sideways (a touchpad, or Shift) it moves along the song.
            if (e.defaultPrevented) return; // A dial being turned.
            const ctrl = e.ctrlKey || e.metaKey;
            if (!ctrl && (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))) { this.letGo(); return; }
            if (!ctrl && el.scrollHeight > el.clientHeight + 1) return;
            e.preventDefault();
            if (e.clientX < el.getBoundingClientRect().left + this.headW) return; // Over the instruments it does not zoom.
            // A notch of a wheel is a quarter; a touchpad's many small steps add up to the same.
            const notches = e.deltaMode ? Math.sign(e.deltaY) : Math.max(-1, Math.min(1, e.deltaY / 100));
            this.zoomBy(Math.pow(1.25, -notches), e.clientX);
        }, {passive: false});
        el.addEventListener("contextmenu", (e) => {
            if (e.defaultPrevented || !this.spans || !this.spans.length) return;
            // Under the instruments' names it is also for those lit: one deleted from the end of the list leaves the pointer there.
            this.ctx.songMenu(e, !e.target.closest(".tl-ruler") && e.clientX < el.getBoundingClientRect().left + this.headW);
        });
        this.dragFrom = null;
    }

    // The left column's width, with the bar at its right; folded, nothing of the rows' heads is shown in it.
    setHeads(w, folded) {
        this.headW = w;
        this.el.parentElement.style.setProperty("--head-w", w + "px");
        this.el.classList.toggle("heads-folded", folded);
        if (this.spans && this.spans.length) this.draw();
    }

    // A row for each stem, whose left part (`head`) the page makes. arrange() puts them in order.
    setRows(rows) {
        this.rowsEl.innerHTML = "";
        this.made = new Map(rows.map(({stem, head}) => [stem, this.makeRow({stem, stems: [stem], group: null}, head)]));
        this.rows = [];
        this.laidOut = null;
        this.zoom = null;
        this.el.scrollLeft = 0;
        this.key = null;
    }

    // A row is a stem's, or a group's (`group` its place in the layout), with the stems it stands for. An open group
    // has a row of its own above its stems' rows; folded, only that one.
    makeRow(row, head) {
        const el = document.createElement("div"), canvas = document.createElement("canvas"), group = row.group !== null;
        el.className = "tl-row" + (group ? " group" : "");
        head.classList.add("tl-head");
        el.append(head, canvas);
        Object.assign(row, {el, canvas});
        const own = (e) => e.target.closest("button, .knob, input"); // Mute, solo and the level are not the row.
        const plain = (e) => !own(e) && !(e.shiftKey || e.ctrlKey || e.metaKey);
        head.addEventListener("pointerdown", (e) => { if (!own(e)) this.press(e, row, true); });
        head.addEventListener("contextmenu", (e) => {
            // The menu is for all that is chosen, if this is part of it; else this is chosen first.
            const picked = this.ctx.picked(), i = this.ctx.chosen(), home = row.within !== null && this.rows.find((r) => r.group === row.within);
            if (!this.wholly(row, picked) || (home && this.wholly(home, picked))) { const c = this.rowClips(i, row); this.ctx.pick(i, c, "only", c[0]); }
            this.ctx.rowMenu(e, row);
        });
        canvas.addEventListener("contextmenu", (e) => {
            const i = this.at(e);
            if (i < 0 || !row.stems.length) return;      // (a machine's group with none of its sounds on)
            const clips = group ? this.rowClips(i, row) : [this.clipAt(e, i, row.stem)], picked = this.ctx.picked();
            if (i !== this.ctx.chosen() || !picked || !clips.every((c) => picked.some((x) => over(x, c)))) this.ctx.pick(i, clips, "only", clips[0]);
            this.ctx.clipMenu(e, i, this.barAt(e, i), this.spot(i, row, this.barAt(e, i)));
        });
        head.addEventListener("dblclick", (e) => { if (plain(e)) group ? this.ctx.renameGroup(row.group) : this.ctx.sounds(row.stem, true); });
        canvas.addEventListener("pointerdown", (e) => this.press(e, row));
        canvas.addEventListener("dblclick", (e) => { const i = this.at(e); if (i < 0 || !plain(e) || !row.stems.length) return;
            const c = group ? null : this.clipAt(e, i, row.stem);
            if (c && c.empty) this.ctx.newClips(i, [this.room(c, this.barAt(e, i))]);
            else this.ctx.openNotes(i, group ? this.rowClips(i, row) : [c]);
        });
        // What is said of it goes in the toolbar, as for the heads (`says`): nothing pops up over the rows.
        canvas.addEventListener("pointermove", (e) => {
            const i = this.at(e), s = this.spans[i], at = s && !group && this.clipAt(e, i, row.stem);
            const how = `Click to choose, double click ${at && at.empty ? "to make a clip here" : "for its notes"}${at && at.empty ? "" : ", Delete to delete it"}; Ctrl+click for another in this section, Shift+click for all between, or drag over them`;
            if (group) { canvas.dataset.says = s ? `${row.name} in ${s.name}: ${row.stems.length ? `${row.stems.map(this.ctx.called).join(", ")}. ${how}` : "none of its sounds is on"}` : ""; return; }
            const c = at, edge = s && !e.buttons && !(e.shiftKey || e.ctrlKey || e.metaKey) && this.edgeAt(e, i, row.stem);
            if (!e.buttons) canvas.style.cursor = edge ? "ew-resize" : "";
            if (edge) { canvas.dataset.says = `Drag to repeat this clip of ${this.ctx.called(row.stem)} more or fewer times`; return; }
            canvas.dataset.says = c ? `${this.ctx.called(row.stem)} in ${s.name}, ${c.bars === 1 ? `bar ${s.start + c.from + 1}` : `bars ${s.start + c.from + 1} to ${s.start + c.from + c.bars}`}: ${c.empty ? "no clip" : c.blank ? "a clip with nothing in it yet" : c.loop < c.bars ? `${loopName(c.loop)}, ×${times(c)}` : "played once"}. ${how}` : "";
        });
        return row;
    }

    arrange() {
        const layout = this.ctx.layout(), key = shapeOf(layout, "mixFolded") + layout.map((r) => isGroup(r) ? r.rows.map(this.ctx.called) : "").join(); // A level turned must not replace the dial being dragged.
        if (key === this.laidOut) return;
        this.laidOut = key;
        this.rows = [];
        const put = (stem, within) => {
            const row = this.made.get(stem);
            row.within = within;
            row.el.classList.toggle("in-group", within !== null);
            this.rows.push(row);
        };
        layout.forEach((r, i) => {
            if (!isGroup(r)) { put(r, null); return; }
            this.rows.push(this.makeRow({stem: null, stems: r.rows, group: i, name: r.name, folded: !!r.folded, within: null}, this.ctx.groupHead(i)));
            if (!r.folded) for (const stem of r.rows) put(stem, i);
        });
        this.rowsEl.replaceChildren(...this.rows.map((r) => r.el));
    }
    // The row a stem is seen in: its own, or its folded group's.
    rowOf(stem) { return this.rows.find((r) => r.stem === stem) || this.rows.find((r) => r.stems.includes(stem)); }
    rowClips(i, row) { return row.stems.flatMap((stem) => this.spans[i].clips.get(stem)); }

    barAt(e, i) { const s = this.spans[i]; return Math.max(0, Math.min(s.bars - 1e-6, (e.clientX - this.ruler.getBoundingClientRect().left - s.x) / s.w * s.bars)); }
    // The clip whose edge is under the pointer, just inside it: {clip, side}, or null.
    edgeAt(e, i, stem) {
        const s = this.spans[i], clip = this.clipAt(e, i, stem);
        if (!clip || clip.empty) return null;
        const x = this.barAt(e, i) / s.bars * s.w, x0 = clip.from / s.bars * s.w, x1 = (clip.from + clip.bars) / s.bars * s.w;
        const near = Math.min(7, (x1 - x0) / 4);
        return x1 - x <= near ? {clip, side: "end"} : x - x0 <= near ? {clip, side: "start"} : null;
    }

    // An edge dragged: the clip is redrawn with as many repeats as reach the pointer, and Escape puts it back.
    resize(e, i, {clip, side}) {
        // `edge` and what the job is given are in bars of the song: it may be dragged on into other sections.
        const el = this.el, x0 = e.clientX, scroll = el.scrollLeft, edge = this.spans[i].start + clip.from + (side === "end" ? clip.bars : 0);
        let job = null, to = edge, last = e, frame = 0;
        const step = () => {
            const dx = last.clientX - x0 + el.scrollLeft - scroll;
            if (!job && Math.abs(dx) < 4) return;
            if (!job) job = this.ctx.resizer(i, clip, side);
            const bar = Math.max(0, Math.min(this.bars, Math.round(edge + dx / this.px)));
            if (bar !== to) { to = bar; job.to(bar); }
        };
        const move = (ev) => { last = ev; step(); };
        // Held near either side of the view, the song moves along under it.
        const roll = () => {
            const b = el.getBoundingClientRect(), left = last.clientX - (b.left + this.headW + 20), right = last.clientX - (b.right - 24), was = el.scrollLeft;
            if (job) el.scrollLeft += left < 0 ? Math.max(-14, left / 2) : right > 0 ? Math.min(14, right / 2) : 0;
            if (el.scrollLeft !== was) step();
            frame = requestAnimationFrame(roll);
        };
        const done = (ev) => {
            if (ev.type === "lostpointercapture" && ev.target !== el) return;
            cancelAnimationFrame(frame);
            for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) el.removeEventListener(t, done);
            el.removeEventListener("pointermove", move);
            window.removeEventListener("keydown", key, true);
            el.classList.remove("resizing");
            if (job) job.end(ev.type === "pointerup");
        };
        // The keys wait until the edge is let go.
        const key = (ev) => { ev.stopPropagation(); ev.preventDefault(); if (ev.key === "Escape") done(ev); };
        this.ctx.pick(i, [clip], "keep", clip);
        el.setPointerCapture(e.pointerId);
        el.classList.add("resizing");
        frame = requestAnimationFrame(roll);
        el.addEventListener("pointermove", move);
        window.addEventListener("keydown", key, true);
        for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) el.addEventListener(t, done);
    }

    // The bar of a section that a place pressed stands for when clips are pasted: a clip's first, a group's is the
    // section's, and in an empty stretch the bar pressed (or the four bars that hold it, when the bars are not drawn).
    spot(i, row, bar) {
        if (row.group !== null) return 0;
        const c = this.spans[i].clips.get(row.stem).find((x) => bar >= x.from && bar < x.from + x.bars);
        return !c ? 0 : !c.empty ? c.from : this.px >= 14 ? Math.max(c.from, Math.floor(bar)) : this.room(c, bar).from;
    }
    // Bring a bar of the song into view, unless the view is following the music.
    reveal(bar) {
        if (this.zoom === null || (this.follow && this.moving)) return;
        const x = bar * this.px, left = this.el.scrollLeft, view = this.el.clientWidth - this.headW;
        if (x < left || x > left + view - 40) this.el.scrollLeft = x - 40;
    }

    // Where a new clip goes in an empty stretch: the four bars of the section that hold `bar`, as far as they are free.
    room(c, bar) {
        const four = Math.floor(bar / 4) * 4, from = Math.max(c.from, four);
        return {stem: c.stem, from, bars: Math.min(four + 4, c.from + c.bars) - from};
    }

    clear() { this.setRows([]); this.ruler.innerHTML = ""; this.spans = []; this.line.hidden = true; }

    at(e) {
        const x = e.clientX - this.ruler.getBoundingClientRect().left;
        return (this.spans || []).findIndex((s) => x >= s.x && x < s.x + s.w);
    }

    clipAt(e, i, stem) {
        const s = this.spans[i], bar = (e.clientX - this.ruler.getBoundingClientRect().left - s.x) / s.w * s.bars, all = s.clips.get(stem);
        return all.find((c) => bar >= c.from && bar < c.from + c.bars) || all[bar <= 0 ? 0 : all.length - 1];
    }

    // The clips of a section between two rows (in any order) that lie in a stretch of its bars. A group's row counts
    // for all of its clips when folded or alone; open, among others, its stems have rows that count for themselves.
    clipsIn(i, rowA, rowB, from = 0, to = Infinity) {
        const [a, b] = [this.rows.indexOf(rowA), this.rows.indexOf(rowB)].sort((x, y) => x - y);
        return this.rows.slice(a, b + 1).flatMap((row) => row.group === null ? this.rowClips(i, row).filter((c) => c.from < to && c.from + c.bars > from)
            : row.folded || a === b ? this.rowClips(i, row) : []);
    }

    // ---- moving along the song ----
    // Drag the arrangement under the pointer, from where the button went down.
    pan(e, from = e) {
        const el = this.el, x = from.clientX, y = from.clientY, left = el.scrollLeft, top = el.scrollTop;
        const move = (ev) => { el.scrollLeft = left - (ev.clientX - x); el.scrollTop = top - (ev.clientY - y); if (el.scrollLeft !== left) this.letGo(); };
        const done = (ev) => {
            if (ev.type === "lostpointercapture" && ev.target !== el) return; // The clip that was pressed, handing over.
            el.classList.remove("panning");
            for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) el.removeEventListener(t, done);
            el.removeEventListener("pointermove", move);
        };
        el.setPointerCapture(e.pointerId);
        el.classList.add("panning");
        el.addEventListener("pointermove", move);
        for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) el.addEventListener(t, done);
        move(e);
    }
    // Moved by hand while the music plays: Follow would pull it straight back, so it is switched off.
    letGo() { if (this.follow && this.zoom !== null && this.moving) this.ctx.unfollow(); }

    // ---- choosing clips ----
    // A press on a clip chooses it; with Ctrl it adds or drops it, with Shift it chooses every clip from the last
    // one pressed to this. A drag draws a box, kept to the section it started in, and chooses every clip it
    // touches (with Ctrl or Shift, as well as those already chosen). Zoomed in, a drag that sets off sideways moves the
    // arrangement instead, unless Ctrl or Shift is held. Rows with no clip there count too, so that
    // something can be written in them. The rows' heads work alike, for all of a row in the section already chosen,
    // but that a plain drag on one moves the row.
    press(e, row, head = false) {
        const i = head ? this.ctx.chosen() : this.at(e);
        if (e.button !== 0 || i < 0 || !this.spans || !this.spans[i]) return;
        const canvas = e.currentTarget, one = e.ctrlKey || e.metaKey, add = one || e.shiftKey, s = this.spans[i];
        const edge = !head && !add && row.group === null && this.edgeAt(e, i, row.stem);
        if (edge) { this.resize(e, i, edge); return; }
        const whole = head || row.group !== null, pressed = whole ? this.rowClips(i, row) : [this.clipAt(e, i, row.stem)];
        const inner = () => this.inner.getBoundingClientRect();
        const x0 = e.clientX - inner().left, y0 = e.clientY - inner().top, cx = e.clientX, cy = e.clientY;
        const kept = add && i === this.ctx.chosen() && this.ctx.picked() ? [...this.ctx.picked()] : [];
        let last = e, frame = 0;
        const paint = () => {
            const r = inner(), lo = head ? this.el.scrollLeft : this.headW + s.x, w = head ? this.headW : s.w, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
            const x1 = clamp(last.clientX - r.left, lo, lo + w), y1 = clamp(last.clientY - r.top, RULER_H, RULER_H + this.rows.length * this.rowH - 1);
            Object.assign(this.box.style, {left: Math.min(x0, x1) + "px", top: Math.min(y0, y1) + "px", width: Math.abs(x1 - x0) + "px", height: Math.abs(y1 - y0) + "px"});
            this.box.classList.toggle("heads", head);
            this.box.hidden = false;
            const to = clamp(Math.floor((y1 - RULER_H) / this.rowH), 0, this.rows.length - 1);
            const bar = (x) => (x - this.headW - s.x) / s.w * s.bars;
            const touched = this.clipsIn(i, row, this.rows[to], ...(head ? [] : [bar(Math.min(x0, x1)), bar(Math.max(x0, x1)) + 1e-6]));
            const clips = [...kept, ...touched.filter((c) => !kept.some((k) => over(k, c)))], was = this.band;
            const mark = (list, r) => list.filter((c) => r.stems.includes(c.stem)).map((c) => c.stem + c.from).join();
            this.band = {i, clips, one: touched.length === pressed.length && touched.every((c) => pressed.includes(c))};
            for (const r of this.rows) if (!was || mark(was.clips, r) !== mark(clips, r)) this.drawRow(r);
        };
        // Held near the top or bottom edge, the rows scroll under the box.
        const roll = () => {
            const b = this.el.getBoundingClientRect(), up = last.clientY - (b.top + RULER_H + 16), down = last.clientY - (b.bottom - 16);
            const by = up < 0 ? Math.max(-12, up / 2) : down > 0 ? Math.min(12, down / 2) : 0, was = this.el.scrollTop;
            if (by) { this.el.scrollTop += by; if (this.el.scrollTop !== was) paint(); }
            frame = requestAnimationFrame(roll);
        };
        const move = (ev) => {
            last = ev;
            if (!this.band && Math.hypot(ev.clientX - cx, ev.clientY - cy) < 5) return;
            if (!this.band && !head && !add && this.zoom !== null && Math.abs(ev.clientX - cx) > Math.abs(ev.clientY - cy)) { stop(); this.pan(ev, e); return; }
            if (!this.band && head && !add) { stop(); this.dragRows(ev, row); return; }
            if (!this.band) frame = requestAnimationFrame(roll);
            paint();
        };
        const stop = () => {
            canvas.removeEventListener("pointermove", move);
            canvas.removeEventListener("pointerup", done);
            canvas.removeEventListener("pointercancel", done);
            cancelAnimationFrame(frame);
        };
        const done = (ev) => {
            stop();
            const band = this.band;
            this.band = null; this.box.hidden = true;
            if (ev.type === "pointercancel") { if (band) this.draw(); return; }
            if (band && !band.one) { this.ctx.pick(i, band.clips, "only", pressed[0]); return; }
            this.ctx.pick(i, pressed, one ? "toggle" : e.shiftKey ? "range" : "only", pressed[0], head ? 0 : this.spot(i, row, this.barAt(e, i)));
            if (head && !add && row.stem) this.ctx.sounds(row.stem, false);
            else if (head && !add) this.ctx.groupPressed(row.group);
        };
        canvas.setPointerCapture(e.pointerId);
        canvas.addEventListener("pointermove", move);
        canvas.addEventListener("pointerup", done);
        canvas.addEventListener("pointercancel", done);
    }

    // ---- moving rows ----
    // A row's head dragged: it goes where the line shows, with every other chosen row if it is one of them.
    dragRows(e, row) {
        const el = this.el, all = (r) => this.wholly(r, this.ctx.picked());
        let rows = [row];
        // One stem of a group that is chosen whole (as it is just after grouping) moves alone; the group's own row moves it all.
        const home = row.within !== null && this.rows.find((r) => r.group === row.within);
        if (all(row) && !(home && all(home))) rows = this.rows.filter(all);
        // A group takes its stems with it.
        rows = rows.filter((r) => r.within === null || !rows.some((g) => g.group === r.within));
        const items = rows.map((r) => r.group ?? r.stem), groups = rows.some((r) => r.group !== null);
        let last = e, frame = 0, place = null;
        const unmark = () => { this.dropEl.hidden = true; for (const r of this.rows) r.el.classList.remove("drop-into"); };
        const aim = () => {
            unmark();
            const y = last.clientY - this.inner.getBoundingClientRect().top - RULER_H, k = Math.floor(y / this.rowH), f = y / this.rowH - k;
            let line, inside = false;
            if (k >= this.rows.length) { const l = this.rows[this.rows.length - 1]; place = {by: l.within ?? l.group ?? l.stem, after: true}; line = this.rows.length; }
            else if (k < 0) { place = {by: this.rows[0].group ?? this.rows[0].stem, after: false}; line = 0; }
            else {
                const r = this.rows[k];
                if (groups && (r.group ?? r.within) !== null) {
                    // A group beside a group, never in it.
                    const g = r.group ?? r.within, a = this.rows.findIndex((x) => x.group === g), n = this.rows.filter((x) => x.group === g || x.within === g).length;
                    const after = y / this.rowH > a + n / 2;
                    place = {by: g, after}; line = a + (after ? n : 0);
                } else if (r.group !== null && f > 0.3) {
                    place = {into: r.group, end: r.folded}; inside = true; line = k + 1;
                    r.el.classList.add("drop-into");
                } else {
                    place = {by: r.group ?? r.stem, after: r.group === null && f > 0.5}; line = k + (place.after ? 1 : 0); inside = r.within !== null;
                }
            }
            if (place.into !== undefined && place.end) return; // Into a folded group: its row is lit instead.
            const indent = inside ? 14 : 0;
            Object.assign(this.dropEl.style, {top: RULER_H + line * this.rowH - 1 + "px", left: el.scrollLeft + indent + "px", width: this.headW - indent + "px"});
            this.dropEl.hidden = false;
        };
        const roll = () => {
            const b = el.getBoundingClientRect(), up = last.clientY - (b.top + RULER_H + 16), down = last.clientY - (b.bottom - 16), was = el.scrollTop;
            el.scrollTop += up < 0 ? Math.max(-12, up / 2) : down > 0 ? Math.min(12, down / 2) : 0;
            if (el.scrollTop !== was) aim();
            frame = requestAnimationFrame(roll);
        };
        const move = (ev) => { last = ev; aim(); };
        const done = (ev) => {
            if (ev.type === "lostpointercapture" && ev.target !== el) return; // The head that was pressed, handing over.
            cancelAnimationFrame(frame);
            unmark();
            el.classList.remove("panning", "no-drop");
            for (const r of rows) r.el.classList.remove("moving");
            for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) el.removeEventListener(t, done);
            el.removeEventListener("pointermove", move);
            window.removeEventListener("keydown", key, true);
            if (ev.type === "pointerup" && place) this.ctx.moveRows(items, place);
        };
        const key = (ev) => { if (ev.key === "Escape") { ev.stopPropagation(); done(ev); } };
        el.setPointerCapture(e.pointerId);
        el.classList.add("panning");
        for (const r of rows) r.el.classList.add("moving");
        el.addEventListener("pointermove", move);
        window.addEventListener("keydown", key, true);
        for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) el.addEventListener(t, done);
        roll(); aim();
    }
    // Whether every stem of a row is among the clips chosen.
    wholly(row, picked) { return !!picked && row.stems.length > 0 && row.stems.every((s) => picked.some((c) => c.stem === s)); }

    // ---- zoom ----
    zoomBy(f, clientX) {
        if (!this.spans || !this.spans.length) return;
        const box = this.el.getBoundingClientRect();
        const px = Math.max(0, (clientX ?? box.left + this.headW + (box.width - this.headW) / 2) - box.left - this.headW);
        const bar = (this.el.scrollLeft + px) / this.px;
        const next = this.px * f;
        this.zoom = next <= this.fitPx() ? null : Math.min(MAX_BAR_PX, MAX_W / this.bars, next);
        this.draw();
        this.el.scrollLeft = bar * this.px - px;
    }
    fit() { this.zoom = null; this.draw(); this.el.scrollLeft = 0; }
    fitPx() { return Math.max(1, this.el.clientWidth - this.headW - 1) / Math.max(1, this.bars); }

    // ---- drawing ----
    draw() {
        const piece = this.ctx.piece(), studio = this.ctx.studio();
        if (!piece) return;
        if (piece.stems.some((x) => !this.made || !this.made.has(x))) return; // Another track is being opened.
        this.arrange();
        const list = entries(piece, studio);
        let bar = 0;
        this.spans = list.map((entry) => {
            const info = entryInfo(piece, entry);
            const s = {entry, name: info.name, bars: info.bars, edited: info.edited, off: info.off, start: bar};
            bar += info.bars;
            return s;
        });
        this.bars = bar;
        const fit = this.fitPx();
        if (this.zoom !== null && this.zoom <= fit) this.zoom = null;
        this.px = this.zoom ?? fit;
        for (const s of this.spans) { s.x = Math.round(s.start * this.px); s.w = Math.round((s.start + s.bars) * this.px) - s.x; }
        this.w = Math.max(1, Math.round(bar * this.px));
        const n = Math.max(1, this.rows.length);
        this.rowH = Math.max(ROW_MIN, Math.min(ROW_MAX, Math.floor((this.el.clientHeight - RULER_H) / n)));
        this.inner.style.width = this.headW + this.w + "px";
        this.el.parentElement.style.setProperty("--scroll-h", this.el.offsetHeight - this.el.clientHeight - 1 + "px"); // The scroll bar's, below the bar and the strip.
        this.inner.style.setProperty("--row-h", this.rowH + "px");
        this.corner.textContent = `${bar} bars · ${clock(entries(piece, this.ctx.studio()).reduce((t, e) => t + secondsOf(piece, e), 0))}`;
        this.drawRuler();

        // The notes of each sound over the whole song: they set its pitch control and range.
        const bySound = new Map();
        for (const s of this.spans) {
            s.notes = new Map();
            for (const note of readNotes(piece, s.entry)) {
                if (note[0] >= s.bars * 4) continue;
                const key = note[1] + "|" + note[2];
                if (!bySound.has(key)) bySound.set(key, []);
                bySound.get(key).push(note);
                if (!s.notes.has(note[2])) s.notes.set(note[2], []);
                s.notes.get(note[2]).push(note);
            }
        }
        // Each sound's pitch over the whole song, then each part's clips.
        this.pitches = new Map(piece.sounds.map((x) => [x.key, bySound.has(x.key) ? pitchControl(piece, x.def, bySound.get(x.key)) : null]));
        for (const s of this.spans) s.clips = new Map([...this.made.keys()].map((stem) => [stem, clipsOf(piece, s.entry, stem, s.notes.get(stem) || [], s.bars, this.pitches)]));
        this.ctx.settle();
        for (const row of this.rows) {
            if (row.group !== null) { this.drawRow(row); continue; }
            const lanes = new Map();
            const sounds = piece.sounds.filter((x) => x.stem === row.stem && bySound.has(x.key));
            sounds.forEach((sound, i) => {
                const notes = bySound.get(sound.key), pitch = this.pitches.get(sound.key);
                let lo = Infinity, hi = -Infinity;
                if (pitch) for (const x of notes) { const m = pitchOf(x, pitch); if (isFinite(m)) { lo = Math.min(lo, m); hi = Math.max(hi, m); } }
                lanes.set(sound.def, {i, of: sounds.length, pitch: hi > lo ? pitch : null, lo, hi});
            });
            row.lanes = lanes;
            this.drawRow(row);
        }
    }

    drawRuler() {
        // Made again only when the sections change: a click must not replace what a double click lands on.
        const key = JSON.stringify(this.spans.map((s) => [s.name, s.x, s.w, s.bars, s.edited, s.off]));
        if (key !== this.key) {
            this.key = key;
            this.ruler.innerHTML = "";
            this.ruler.style.width = this.w + "px";
            this.spans.forEach((s, i) => {
                const d = document.createElement("div");
                d.className = "sec" + (s.edited ? " edited" : "") + (s.off ? " off" : "");
                d.style.left = s.x + "px";
                d.style.width = Math.max(3, s.w - 1) + "px";
                d.innerHTML = `<div class="name"></div><div class="bars"></div>`;
                d.firstChild.textContent = s.w >= 30 ? s.name : s.w >= 16 ? i + 1 : "";
                d.lastChild.textContent = s.w >= 52 ? `${s.bars} bar${s.bars === 1 ? "" : "s"}` : s.w >= 16 ? s.bars : "";
                d.title = `${i + 1}. ${s.name}: ${s.bars} bars from bar ${s.start + 1}${s.off ? ", off" : ""}${s.edited ? ", notes edited" : ""}. Click to play from it, double click for its notes, drag to move it, right click for more.`;
                d.draggable = true;
                d.addEventListener("click", () => this.ctx.choose(i, true));
                d.addEventListener("dblclick", () => this.ctx.openNotes(i, null));
                d.addEventListener("contextmenu", (e) => this.ctx.sectionMenu(e, i));
                const after = (e) => e.offsetX > d.offsetWidth / 2;
                const unmark = () => d.classList.remove("drop-before", "drop-after");
                d.addEventListener("dragstart", (e) => { this.dragFrom = i; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", s.name); });
                d.addEventListener("dragend", () => { this.dragFrom = null; });
                d.addEventListener("dragover", (e) => {
                    if (this.dragFrom === null) return;
                    e.preventDefault(); unmark(); d.classList.add(after(e) ? "drop-after" : "drop-before");
                });
                d.addEventListener("dragleave", unmark);
                d.addEventListener("drop", (e) => {
                    e.preventDefault(); unmark();
                    const from = this.dragFrom; this.dragFrom = null;
                    if (from === null) return;
                    let to = i + (after(e) ? 1 : 0);
                    if (from < to) to--;
                    if (to !== from) this.ctx.move(from, to);
                });
                this.ruler.appendChild(d);
            });
        }
        [...this.ruler.children].forEach((d, i) => { d.classList.toggle("chosen", i === this.ctx.chosen()); d.classList.toggle("noted", this.ctx.noted({section: i})); });
    }

    drawRow(row) {
        const lanes = row.lanes, piece = this.ctx.piece();
        const dpr = window.devicePixelRatio || 1, h = this.rowH - 1, c = row.canvas;
        const scale = Math.min(dpr, 32000 / this.w);
        c.width = Math.round(this.w * scale); c.height = Math.round(h * scale);
        c.style.width = this.w + "px"; c.style.height = h + "px";
        const g = c.getContext("2d");
        g.setTransform(scale, 0, 0, scale, 0, 0);
        const picked = this.band ? this.band.clips : this.ctx.picked();
        const chosen = this.band ? this.band.i : this.ctx.chosen();
        row.el.firstChild.classList.toggle("picked", this.wholly(row, picked));
        row.el.firstChild.classList.toggle("noted", (row.group !== null && this.ctx.noted({group: row.group})) || ((row.group === null || row.folded) && row.stems.some((stem) => this.ctx.noted({stem})))); // A folded group: also for any in it.
        const every = this.px >= 14 ? 1 : this.px >= 3.5 ? 4 : 0;
        const back = (s, i) => {
            if (i === chosen) { g.fillStyle = "#ffffff0d"; g.fillRect(s.x, 0, s.w, h); }
            if (every) { g.fillStyle = "#ffffff0b"; for (let b = every; b < s.bars; b += every) g.fillRect(Math.round(s.x + b * this.px), 0, 1, h); }
            g.fillStyle = "#3b3b3f"; g.fillRect(s.x + s.w - 1, 0, 1, h);
        };
        if (row.group !== null) { this.spans.forEach((s, i) => { back(s, i); this.drawGroup(g, row, s, i === chosen, picked, h); }); return; }
        const talks = [...lanes.keys()].some((d) => speaks(piece, d));
        const stem = row.stem, silent = this.ctx.silent(stem);
        const colour = silent ? "#77777c" : this.ctx.colour(stem);
        this.spans.forEach((s, i) => {
            back(s, i);
            const top = 2, ch = h - 4, X = (bar) => s.x + bar / s.bars * s.w;
            const box = (c) => [X(c.from) + 0.5, Math.max(1.5, X(c.from + c.bars) - X(c.from) - 1.5)];
            const notes = s.notes.get(stem) || [], clips = s.clips.get(stem).filter((c) => !c.empty);
            const outline = () => {
                g.strokeStyle = "#ffad33"; g.lineWidth = 1.5;
                for (const c of picked ? picked.filter((c) => c.stem === stem) : clips) { const [x, w] = box(c); g.beginPath(); g.roundRect(x + 0.5, top, Math.max(1, w - 1), ch, 3); g.stroke(); }
            };
            if (!clips.length) { if (i === chosen) outline(); return; }
            g.save();
            g.beginPath(); for (const c of clips) { const [x, w] = box(c); g.roundRect(x, top, w, ch, 3); } g.clip();
            g.globalAlpha = s.off ? 0.06 : 0.2; g.fillStyle = colour; g.fillRect(s.x, top, s.w, ch);
            g.globalAlpha = s.off ? 0.3 : 0.95;
            for (const note of notes) {
                const lane = lanes.get(note[1]);
                if (!lane) continue;
                const lh = (ch - 4) / lane.of, y0 = top + 2 + lane.i * lh;
                const beats = note[4] ?? (typeof note[3].len === "number" ? note[3].len / piece.beat : 0.2);
                const x = s.x + note[0] / 4 * this.px, nw = Math.max(1, Math.min(beats / 4 * this.px - 0.5, s.x + s.w - x));
                const m = pitchOf(note, lane.pitch);
                if (isFinite(m)) {
                    const nh = Math.max(2, Math.min(4, lh / 4));
                    g.fillRect(x, y0 + (1 - (m - lane.lo) / (lane.hi - lane.lo)) * (lh - nh), nw, nh);
                } else {
                    const nh = beats >= 8 ? 2 : Math.max(2, Math.min(12, lh - 2)); // A held layer as a line.
                    g.fillRect(x, y0 + (lh - nh) / 2, nw, nh);
                }
            }
            // The words of a voice that speaks, along the bottom.
            if (talks) {
                const words = notes.filter(isWord);
                g.font = "9px system-ui, sans-serif"; g.textBaseline = "bottom"; g.fillStyle = "#fff"; g.globalAlpha = s.off ? 0.3 : 0.85;
                words.forEach((n, k) => {
                    const x = s.x + n[0] / 4 * this.px, end = words[k + 1] ? words[k + 1][0] : s.bars * 4;
                    if (g.measureText(n[6].w).width <= (end - n[0]) / 4 * this.px - 3) g.fillText(n[6].w, x + 2, top + ch - 1);
                });
            }
            // A line where each repeat starts.
            g.globalAlpha = s.off ? 0.3 : 1;
            for (const c of clips) if (c.loop < c.bars && c.loop * this.px >= 12) for (let b = c.loop; b < c.bars - 1e-6; b += c.loop) {
                const x = Math.round(X(c.from + b));
                g.fillStyle = "#0008"; g.fillRect(x - 1, top, 1, ch);
                g.fillStyle = "#fffb"; g.beginPath(); g.moveTo(x - 3.5, top); g.lineTo(x + 2.5, top); g.lineTo(x - 0.5, top + 4); g.fill();
            }
            g.restore();
            g.globalAlpha = 1;
            if (i === chosen) outline();
        });
    }

    // A group in one section: a block over all that its stems play, with a line of notes for each stem.
    drawGroup(g, row, s, chosen, picked, h) {
        const top = 2, ch = h - 4, X = (bar) => s.x + bar / s.bars * s.w, beat = this.ctx.piece().beat;
        const clips = row.stems.flatMap((stem) => s.clips.get(stem)).filter((c) => !c.empty);
        const all = this.wholly(row, picked), alpha = (s.off ? 0.3 : 1) * (row.folded ? 1 : 0.45);
        const from = clips.length ? X(Math.min(...clips.map((c) => c.from))) : s.x, to = clips.length ? X(Math.max(...clips.map((c) => c.from + c.bars))) : s.x + s.w;
        const x0 = from + 0.5, w = Math.max(1.5, to - from - 1.5);
        if (clips.length) {
            g.save();
            g.beginPath(); g.roundRect(x0, top, w, ch, 3); g.clip();
            g.globalAlpha = alpha; g.fillStyle = "#3d3f47"; g.fillRect(x0, top, w, ch);
            const lh = (ch - 4) / row.stems.length;
            row.stems.forEach((stem, k) => {
                g.fillStyle = this.ctx.silent(stem) ? "#77777c" : this.ctx.colour(stem);
                for (const n of s.notes.get(stem) || []) {
                    if (isWord(n)) continue;
                    const beats = n[4] ?? (typeof n[3].len === "number" ? n[3].len / beat : 0.2), x = s.x + n[0] / 4 * this.px;
                    const nh = beats >= 8 ? 1 : Math.max(1.5, Math.min(8, lh - 1));
                    g.fillRect(x, top + 2 + k * lh + (lh - nh) / 2, Math.max(1, Math.min(beats / 4 * this.px - 0.5, s.x + s.w - x)), nh);
                }
            });
            g.restore();
        }
        if (chosen && (all || (!picked && clips.length))) {
            g.strokeStyle = "#ffad33"; g.lineWidth = 1.5; g.beginPath(); g.roundRect(x0 + 0.5, top, Math.max(1, w - 1), ch, 3); g.stroke();
        }
    }

    // ---- where the music is, every frame ----
    // Always shown: playing, or where Play will start. `show` brings it into view as playing does.
    playhead(entry, beat, playing, show = false) {
        const s = this.spans ? this.spans[entry] : null, lit = s && playing ? entry : -1;
        this.moving = playing;
        if (this.lit !== lit || this.litKey !== this.key) {
            this.lit = lit; this.litKey = this.key;
            [...this.ruler.children].forEach((d, i) => d.classList.toggle("playing", i === this.lit));
        }
        this.line.hidden = !s;
        if (!s) return;
        const x = s.x + Math.min(1, Math.max(0, beat / (s.bars * 4))) * s.w;
        this.line.style.transform = `translateX(${this.headW + x}px)`;
        if (!this.follow || this.zoom === null || !(playing || show)) return;
        const view = this.el.clientWidth - this.headW, left = this.el.scrollLeft;
        if (x < left || x > left + view - 20) this.el.scrollLeft = x - 40;
    }
}

const over = (a, b) => a.stem === b.stem && a.from < b.from + b.bars && b.from < a.from + a.bars;
const times = (c) => Math.round(c.bars / c.loop * 100) / 100;
function clock(seconds) { const s = Math.round(seconds); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; }
