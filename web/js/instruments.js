// instruments.js — the dialog that picks a track's instruments: for a new track, and for one whose instruments are changed.
// Each part of an instrument taken out is given to a voice of those that are ticked, or left out. parts.js does the work on the notes.
import {entries, entryInfo, entryNotes, removedOf} from "./track.js";
import {WORD} from "./words.js";
import {cardList} from "./cards.js";
import {partsOf, suggest, convert, prune} from "./parts.js";

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const called = (p) => p.stem && p.stem !== p.def ? `${p.stem} · ${p.def}` : p.def;
const copy = (x) => JSON.parse(JSON.stringify(x));

// The stems deleted from the track ("removed", track.js) without those that `which` answers true for.
function forget(studio, which) {
    if (!studio.removed) return;
    studio.removed = studio.removed.filter((n) => !which(n));
    if (!studio.removed.length) delete studio.removed;
}
// The stems a machine plays into.
const stemsOf = (m) => [...new Set(m.voices.map((v) => v.stem))];

export class Instruments {
    // `ask` puts a question (main.js): it answers true for yes.
    constructor(box, api, ask) {
        this.ask = ask;
        this.box = box;
        this.api = api;
        box.innerHTML = `<div class="dialog-box inst-box">
            <div class="inst-top"><h2></h2></div>
            <div class="inst-fields">
              <label>Name <input class="i-name" placeholder="small letters, digits, dashes"></label>
              <label>Tempo <input class="i-bpm" type="number" min="40" max="250" step="any" value="130"></label>
            </div>
            <div class="i-machines"></div>
            <div class="i-note dim"></div>
            <div class="i-parts"></div>
            <div class="i-error warn"></div>
            <div class="dialog-buttons"><span class="i-does dim"></span><button class="i-cancel">Cancel</button><button class="i-ok primary">OK</button></div></div>`;
        this.$ = (c) => box.querySelector(c);
        this.$(".i-cancel").addEventListener("click", () => this.close(null));
        this.$(".i-ok").addEventListener("click", () => this.apply());
        box.addEventListener("keydown", (e) => e.stopPropagation());
        // Escape, wherever the focus is; and a press that begins and ends outside the dialog (not one that selects text and runs out of it).
        this.key = (e) => {
            if (e.key !== "Escape" || this.asking) return;
            e.preventDefault(); e.stopPropagation();
            if (e.repeat) return;
            const find = this.$(".ic-find");
            if (find && e.target === find && find.value) { find.value = ""; find.dispatchEvent(new Event("input")); } else this.leave();
        };
        let down = false;
        box.addEventListener("pointerdown", (e) => { down = e.target === box; });
        box.addEventListener("click", (e) => { if (down && e.target === box) this.leave(); });
    }

    async ready() { if (!this.catalogue) this.catalogue = (await this.api("/api/machines")); }

    show(title, ok) {
        this.parts = []; this.sections = []; this.touched = {}; this.piece = null; this.removed = new Set();
        this.$("h2").textContent = title;
        this.cards = null;
        this.$(".i-ok").textContent = ok;
        this.$(".i-note").textContent = "";
        this.wait(false);
        this.box.hidden = false;
        window.addEventListener("keydown", this.key, true);
        return new Promise((resolve) => { this.resolve = resolve; });
    }
    // What has been chosen and typed, to tell whether anything has been changed.
    chosen() {
        const typed = this.mode === "new" ? [".i-name", ".i-bpm"].map((c) => this.$(c).value.trim()) : [];
        return JSON.stringify([typed, [...this.machines].sort(), this.touched]);
    }
    // Out of it without the Cancel button: at once where nothing was changed, or else it asks first.
    async leave() {
        if (this.busy || this.asking) return;
        if (this.chosen() !== this.clean) {
            const at = document.activeElement;
            this.asking = true;
            const yes = await this.ask(this.mode === "new" ? "Leave without making this track?" : "Leave without changing the instruments?", {ok: this.mode === "new" ? "Discard it" : "Discard changes", no: "Keep editing"});
            this.asking = false;
            if (!yes) { if (at && this.box.contains(at)) at.focus({preventScroll: true}); return; }
        }
        this.close(null);
    }
    close(value) { window.removeEventListener("keydown", this.key, true); this.box.hidden = true; this.resolve(value); }
    wait(busy, text = "") {
        this.busy = busy;
        this.$(".i-ok").disabled = busy;
        this.$(".i-error").textContent = text;
        this.$(".i-error").classList.toggle("dim", busy);
    }

    // ---- a new track. Answers {track, version}, or null ----
    async create() {
        this.mode = "new";
        await this.ready();
        const done = this.show("New track", "Make it");
        this.$(".inst-fields").hidden = false;
        this.$(".i-name").value = "";
        this.$(".i-bpm").value = 130;
        this.machines = ["dunt", "girn"];
        this.draw();
        this.$(".i-name").focus();
        this.clean = this.chosen();
        return done;
    }

    // ---- other machines for a track that is open. Answers true if they changed ----
    async change(track, version, piece, studio, machines) {
        this.mode = "change";
        await this.ready();
        const done = this.show(`Instruments of ${track}`, "Change them");
        this.$(".inst-fields").hidden = true;
        // A machine whose instruments were all deleted in the arrangement is out already. Ticked again, it comes back with its notes.
        this.removed = removedOf(studio);
        const out = (id) => { const m = this.catalogue.find((x) => x.id === id); return m && !m.panel && stemsOf(m).length > 0 && stemsOf(m).every((s) => this.removed.has(s)); };
        const now = machines.filter((id) => !out(id));
        this.out = machines.filter(out); // Left unticked, they stay as they are: deleted, and still to be brought back.
        Object.assign(this, {track, version, piece, studio, before: now, machines: [...now]});
        this.sections = entries(piece, studio).map((e) => {
            const {from, ...rest} = e, info = entryInfo(piece, e);
            return copy({...rest, name: info.name, bars: info.bars, notes: entryNotes(piece, e).notes});
        });
        // What a deleted instrument plays is kept aside: it needs nowhere else to go.
        this.aside = this.sections.map((s) => s.notes.filter((n) => this.removed.has(n[2])));
        for (const s of this.sections) s.notes = s.notes.filter((n) => !this.removed.has(n[2]));
        this.all = partsOf(piece, this.sections);
        this.$(".i-note").textContent = "Take a machine out and its notes can go to another. Undo puts them back.";
        this.draw();
        this.clean = this.chosen();
        return done;
    }

    // The deleted stems still deleted with the machines as ticked now, and the machines without the voices that play into them.
    stillRemoved() {
        const back = new Set(this.mode === "change" ? this.catalogue.filter((m) => this.machines.includes(m.id) && !this.before.includes(m.id)).flatMap(stemsOf) : []);
        return new Set([...this.removed].filter((s) => !back.has(s)));
    }
    offered() { const gone = this.stillRemoved(); return this.catalogue.map((m) => ({...m, voices: m.voices.filter((v) => !gone.has(v.stem))})); }
    // Of a machine with a panel (paneldunt.js), the sounds that are not in the track when it is first added: those its card does
    // not have on, unless something is written for them.
    offAtFirst(studio, id, suffix = "") {
        const m = this.catalogue.find((x) => x.id === id && x.panel);
        if (!m) return;
        const played = new Set((studio.sections || []).flatMap((s) => (s.notes || []).map((n) => n[2])));
        const off = m.voices.filter((v) => !v.on).map((v) => v.stem + suffix).filter((s) => !played.has(s));
        studio.removed = [...new Set([...(studio.removed || []), ...off])];
    }
    // A machine's own group goes with it; its place is taken by the next kit's sounds, where there is one.
    // `panel`: {name, machine}, the group that a machine with a panel has: it goes where the last kit's was.
    regroup(studio, names, panel) {
        if (!Array.isArray(studio.rows)) return;
        const drums = (r) => !!r.machine;
        const is = (r) => typeof r === "object" && (drums(r) || (r.rows || []).some((x) => names.includes(x)));
        let put = false;
        if (panel) studio.rows = studio.rows.flatMap((r) => {
            const here = typeof r === "object" ? is(r) : names.includes(r), rest = typeof r === "object" ? (r.rows || []).filter((x) => !names.includes(x)) : [];
            if (!here) return [r];
            const mine = put ? [] : [{...panel, rows: []}];
            put = true;
            return rest.length ? [...mine, {...r, rows: rest}] : mine;
        });
        else studio.rows = studio.rows.map((r) => {
            if (typeof r !== "object" || !drums(r)) return r;
            // The next kit's sounds, but for any that were taken out of the group.
            const {machine, id, ...rest} = r, placed = new Set(studio.rows.flatMap((x) => x === r ? [] : typeof x === "object" ? x.rows || [] : [x]));
            return {...rest, name: "Drums", rows: names.filter((n) => !placed.has(n))};
        }).filter((r) => typeof r !== "object" || (r.rows || []).length);
        if (!studio.rows.length) delete studio.rows;
    }
    // The group of a machine with a panel, or nothing for another kit.
    panelOf(id, suffix = "") { const m = this.catalogue.find((x) => x.id === id && x.panel); return m && {name: m.short, machine: id + suffix}; }
    isKit(id) { const m = this.catalogue.find((x) => x.id === id); return !!m && m.group === "drums"; }

    // ---- drawing ----
    // The cards, made once each time the dialog is opened; after that only what they say changes, so the list stays where it is.
    offer(list, {on, was, toggle, notes}) {
        if (!this.cards) {
            this.cards = cardList(list, {state: (m) => ({on: on(m), was: was(m)}), toggle, notes});
            const old = this.$(".ic-find"); if (old) old.remove();
            this.$(".inst-top").append(this.cards.find);
            this.$(".i-machines").replaceChildren(this.cards.node);
        } else this.cards.mark();
        const say = (word, l) => l.length ? `${word} ${l.map((m) => m.title).join(", ")}` : "", names = [say("Adding", list.filter((m) => on(m) && !was(m))), say("Taking out", list.filter((m) => was(m) && !on(m)))].filter(Boolean).join(". ");
        const does = this.$(".i-does"); does.textContent = names || (this.mode === "new" ? "" : "Nothing changed yet"); does.title = names;
    }
    draw() {
        const kit = (m) => this.isKit(m.id);
        this.offer(this.catalogue, {on: (m) => this.machines.includes(m.id), was: (m) => this.mode === "change" && this.before.includes(m.id),
            toggle: (m, on) => {
                // Drum kits have voices of the same names: one at a time.
                const other = (x) => on && kit(m) && kit(x);
                this.machines = this.catalogue.filter((x) => x.id === m.id ? on : this.machines.includes(x.id) && !other(x)).map((x) => x.id);
                this.draw();
            }});
        const offered = this.offered(), voices = offered.filter((m) => this.machines.includes(m.id) && m.voices.length);
        const have = new Set(voices.flatMap((m) => m.voices.map((v) => v.def)));
        if (this.mode === "change") {
            // Only the parts whose machine goes need somewhere to go.
            // (A sound given to a channel, sounds.js, stays while the channel does.)
            const kept = new Set(this.catalogue.filter((m) => this.machines.includes(m.id)).flatMap(stemsOf)), given = new Set((this.studio.sounds || []).map((s) => s.name));
            this.parts = this.all.filter((p) => !have.has(p.def) && !(given.has(p.def) && kept.has(p.stem)));
        }
        this.to = {};
        const rows = this.parts.map((p) => {
            const t = this.touched[p.key];
            this.to[p.key] = t === null || have.has(t) ? t : suggest(p, this.machines, offered);
            const sel = el("select", {}, new Option("leave out", ""));
            for (const m of voices) {
                const g = el("optgroup", {label: m.title});
                for (const v of m.voices) g.append(new Option(m.voices.length > 1 ? `${m.title} ${v.title.toLowerCase()}` : m.title, v.def));
                sel.append(g);
            }
            sel.value = this.to[p.key] || "";
            const say = el("td", {className: "dim"});
            const tell = () => {
                const v = voices.flatMap((m) => m.voices).find((x) => x.def === this.to[p.key]);
                say.textContent = v && v.pitched && !p.pitch ? "rhythm only: its pitch is not in its notes" : v && v.pitched && p.pitch.from === "synth" ? "one pitch throughout" : "";
            };
            sel.addEventListener("change", () => { this.touched[p.key] = this.to[p.key] = sel.value || null; tell(); });
            tell();
            return el("tr", {}, el("td", {textContent: called(p)}), el("td", {className: "dim", textContent: p.role === "other" ? "" : p.role}),
                el("td", {className: "num", textContent: p.count}), el("td", {}, sel), say);
        });
        this.$(".i-parts").replaceChildren(...(rows.length ? [el("table", {}, el("tr", {}, ...["Part", "Sounds like", "Notes", "Plays on", ""].map((t) => el("th", {textContent: t}))), ...rows)] : []));
    }

    // What was done, for the history.
    said(before, now) {
        const title = (id) => (this.catalogue.find((m) => m.id === id) || {title: id}).title;
        const came = now.filter((x) => !before.includes(x)).map(title), went = before.filter((x) => !now.includes(x)).map(title);
        return [came.length && `Import ${came.join(", ")}`, went.length && `${came.length ? "take" : "Take"} out ${went.join(", ")}`].filter(Boolean).join(", ") || "Change instruments";
    }

    // ---- doing it ----
    async apply() {
        if (!this.machines.length) return this.wait(false, "Choose at least one instrument.");
        try {
            if (this.mode === "change") {
                if (String(this.machines) === String(this.before)) return this.close(null);
                this.wait(true, "Changing…");
                const sections = convert(this.sections, this.parts, this.to, {catalogue: this.catalogue, beat: this.piece.beat, level: false});
                const kept = this.catalogue.map((m) => m.id).filter((id) => this.machines.includes(id) || this.out.includes(id));
                const has = this.catalogue.filter((m) => kept.includes(m.id)), stems = new Set(has.flatMap(stemsOf));
                const defs = new Set([...has.flatMap((m) => m.voices.map((v) => v.def)), ...(this.studio.sounds || []).filter((s) => stems.has(s.stem)).map((s) => s.name)]);
                sections.forEach((s, i) => {
                    s.notes = s.notes.filter((n) => n[1] !== WORD || stems.has(n[2])); // The words of a voice taken out go with it.
                    const back = this.aside[i].filter((n) => defs.has(n[1]) || (n[1] === WORD && stems.has(n[2])));
                    if (back.length) s.notes = [...s.notes, ...copy(back)].sort((a, b) => a[0] - b[0]);
                });
                const studio = prune({...copy(this.studio), sections}, kept, this.catalogue), still = this.stillRemoved();
                forget(studio, (n) => !still.has(n) || !stems.has(n));
                const isKit = (id) => this.isKit(id), old = this.before.find(isKit), next = this.machines.find(isKit);
                if (old !== next) {
                    const names = next ? stemsOf(this.catalogue.find((m) => m.id === next)) : [], was = this.catalogue.find((m) => m.id === old);
                    if (was) for (const n of names) {
                        // Another kit under the same notes: the dials were the old kit's, and so were their curves.
                        if (studio.controls) delete studio.controls[n];
                        for (const s of studio.sections || []) for (const k of Object.keys(s.auto || {})) if (k.split(".")[0] === n) delete s.auto[k];
                        for (const s of studio.sections || []) for (const x of s.notes || []) if (x[1] === n) x[3] = {amp: (x[3] || {}).amp ?? 1};
                    }
                    this.regroup(studio, names, next && this.panelOf(next));
                    if (next) this.offAtFirst(studio, next);
                }
                await this.api("/api/instruments", {track: this.track, version: this.version, machines: kept, studio, label: this.said(this.before, this.machines)});
                return this.close(true);
            }
            const name = this.$(".i-name").value.trim(), bpm = parseFloat(this.$(".i-bpm").value);
            if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) return this.wait(false, "A name is small letters, digits and dashes.");
            if (!(bpm >= 40 && bpm <= 250)) return this.wait(false, "The tempo is between 40 and 250 BPM.");
            this.wait(true, "Making it…");
            this.close(await this.api("/api/rack", {track: name, bpm, machines: this.machines}));
        } catch (e) { this.wait(false, e.message); }
    }
}
