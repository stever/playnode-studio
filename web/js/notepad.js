// notepad.js — the panel at the right: notes in Markdown on the song, on a section and on an instrument or a group of them, with CodeMirror as
// the editor. It follows what is chosen in the page. Each note is a file of its own beside studio.json (notes/song.md,
// notes/section-<id>.md, notes/instrument-<channel>.md, notes/group-<id>.md), written by the server; undoing a step of the track leaves them
// alone, and the editor has an undo of its own. A section is known by its "id" in studio.json, so its note goes with it
// when it is moved or renamed (`tagSections`), and a group by its own (`tagGroups`).
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const KINDS = [["song", "Song"], ["section", "Section"], ["instrument", "Instrument"]];

// CodeMirror, from its npm packages (the import map in index.html says where), the first time it is needed.
let loading = null;
function codemirror() {
    return loading ||= Promise.all(["state", "view", "commands", "language", "lang-markdown"].map((p) => import("@codemirror/" + p)).concat(import("@lezer/highlight")))
        .then(([state, view, commands, language, markdown, highlight]) => ({...state, ...view, ...commands, ...language, ...markdown, ...highlight}))
        .catch((e) => { loading = null; throw e; });
}
function extensions(cm, words, typed, saveNow) {
    const t = cm.tags, look = cm.HighlightStyle.define([
        {tag: t.heading1, class: "md-h1"}, {tag: t.heading2, class: "md-h2"}, {tag: [t.heading3, t.heading4, t.heading5, t.heading6], class: "md-h3"},
        {tag: t.strong, class: "md-strong"}, {tag: t.emphasis, class: "md-em"}, {tag: t.strikethrough, class: "md-strike"},
        {tag: t.monospace, class: "md-code"}, {tag: [t.link, t.url], class: "md-link"}, {tag: t.quote, class: "md-quote"},
        {tag: t.atom, class: "md-atom"}, {tag: [t.processingInstruction, t.contentSeparator, t.labelName, t.comment], class: "md-mark"}]);
    return [cm.history(), cm.drawSelection(), cm.EditorView.lineWrapping, cm.markdown({base: cm.markdownLanguage}), cm.syntaxHighlighting(look), cm.placeholder(words),
        cm.EditorView.contentAttributes.of({"aria-label": words}),
        cm.EditorView.updateListener.of((u) => { if (u.docChanged) typed(u.state.doc.toString()); }),
        cm.keymap.of([{key: "Mod-s", preventDefault: true, run: () => { saveNow(); return true; }}, {key: "Escape", run: (v) => { v.contentDOM.blur(); return true; }},
            ...cm.defaultKeymap, ...cm.historyKeymap, cm.indentWithTab])];
}

export class Notepad {
    // ctx: {about(kind): {key, name, facts, words, label} of what is chosen (`label`: the tab's, where it is not the kind's own), or null; write(key, text); save(); noted(): a note came or went}
    constructor(box, ctx) {
        this.box = box; this.ctx = ctx;
        this.kind = "song"; this.key = null; this.open = false; this.notes = null;
        this.states = new Map(); // Each note's own editor: its text, its place and its undo.
        this.tabs = new Map(KINDS.map(([kind, label]) => {
            const b = el("button", {type: "button", textContent: label});
            b.addEventListener("click", () => { this.show(kind); if (this.view) this.view.focus(); });
            return [kind, b];
        }));
        this.name = el("div", {className: "np-name"}); this.facts = el("div", {className: "np-facts dim"});
        this.body = el("div", {className: "np-body"}); this.says = el("div", {className: "np-says dim", hidden: true});
        box.querySelector(".np-tabs").append(...this.tabs.values());
        box.querySelector(".np-in").append(this.name, this.facts, this.says, this.body);
        // What is typed is not for the page's keys (space plays, Delete deletes clips).
        this.body.addEventListener("keydown", (e) => e.stopPropagation());
        this.body.addEventListener("pointerdown", (e) => { if (e.target === this.body && this.view) { e.preventDefault(); this.view.focus(); } });
    }
    // Another track: its notes, {key: text}; undefined where the server is older than this page; null for no track.
    load(notes, track) {
        // The same track read again (its instruments changed): a note that is as it was keeps its undo.
        for (const [key, s] of this.states) if (track !== this.track || !notes || (notes[key] || "") !== s.state.doc.toString()) this.states.delete(key);
        this.track = track; this.notes = notes; this.kind = "song"; this.key = null;
        this.refresh();
    }
    has(key) { return !!(this.notes && this.notes[key] && this.notes[key].trim()); }
    show(kind) { this.kind = kind; this.refresh(); }
    setOpen(on) { this.open = on; this.refresh(); }

    refresh() {
        for (const [kind, b] of this.tabs) {
            const about = this.notes && this.ctx.about(kind);
            b.classList.toggle("on", kind === this.kind);
            b.classList.toggle("noted", !!about && this.has(about.key));
            b.disabled = !about;
            b.textContent = (about && about.label) || KINDS.find((k) => k[0] === kind)[1];
            b.title = about ? `Notes on ${kind === "song" ? "the song" : `the ${b.textContent.toLowerCase()} chosen: ${about.name}`}${this.has(about.key) ? "" : " (none yet)"}` : "";
        }
        const about = this.notes && this.ctx.about(this.kind);
        this.name.textContent = about ? about.name : ""; this.name.title = this.name.textContent;
        this.facts.textContent = about ? about.facts : "";
        this.body.hidden = !about;
        this.say(this.notes === undefined ? "The studio's server is older than this page: start ./open-studio again to write notes." : about ? "" : "Open a track to write notes on it.");
        if (!about) { this.keep(); this.key = null; return; }
        if (this.open) this.edit(about);
    }
    say(text) { this.says.textContent = text; this.says.hidden = !text; }
    keep() { if (this.view && this.key) this.states.set(this.key, {state: this.view.state, top: this.view.scrollDOM.scrollTop}); }
    async edit(about) {
        if (this.key === about.key) return;
        let cm;
        try { cm = await codemirror(); } catch (e) { console.error(e); this.body.hidden = true; return this.say("The text editor is not installed: run  npm install  in studio/, then reload."); }
        const now = this.notes && this.ctx.about(this.kind); // It may have changed while the editor was fetched.
        if (!now || !this.open || this.key === now.key) return;
        this.keep();
        const key = this.key = now.key, was = this.states.get(key);
        const state = was ? was.state : cm.EditorState.create({doc: this.notes[key] || "", extensions: extensions(cm, now.words, (text) => this.typed(key, text), () => this.ctx.save())});
        if (this.view) this.view.setState(state); else this.view = new cm.EditorView({state, parent: this.body});
        this.view.scrollDOM.scrollTop = was ? was.top : 0;
    }
    typed(key, text) {
        const had = this.has(key);
        this.notes[key] = text;
        this.ctx.write(key, text);
        if (had !== this.has(key)) { this.ctx.noted(); this.refresh(); }
    }
}

// ---- the sections' ids ----
const fresh = (used, first = "s") => { let id; do id = first + Math.random().toString(36).slice(2, 8); while (used.has(id)); return id; };
const plain = ({id, ...e}) => JSON.stringify(e);
// Every section of studio.json gets an id, which it keeps from then on; of two with one id (a copy) the first keeps it. A
// list with none is the base's own order written out, and takes the ids the base's sections have (track.js, `entries`).
// `before`: the sections there were, when going to a step made before sections had ids: the same ones get theirs back.
export function tagSections(sections, before = []) {
    if (!sections) return;
    const used = new Set();
    for (const s of sections) { if (typeof s.id === "string" && /^[A-Za-z0-9_-]+$/.test(s.id) && !used.has(s.id)) used.add(s.id); else delete s.id; }
    const give = (s, id) => { s.id = id; used.add(id); }, none = !used.size;
    const alike = [(s, i, b, k) => i === k && plain(s) === plain(b), (s, i, b) => plain(s) === plain(b), (s, i, b, k) => i === k && s.from === b.from && s.name === b.name, (s, i, b) => s.from === b.from && s.name === b.name];
    for (const same of alike) sections.forEach((s, i) => {
        if (s.id) return;
        const b = before.find((b, k) => b.id && !used.has(b.id) && same(s, i, b, k));
        if (b) give(s, b.id);
    });
    if (none && !before.length) for (const s of sections) if (!s.id && typeof s.from === "number" && !used.has(`s${s.from + 1}`)) give(s, `s${s.from + 1}`);
    for (const s of sections) if (!s.id) give(s, fresh(used));
}
// The same for the groups in "rows": in a step from before they had ids, the group of the same name gets its id back, or
// else the one of the same instruments.
export function tagGroups(rows, before = []) {
    const groups = (list) => (Array.isArray(list) ? list : []).filter((r) => r && typeof r === "object"), all = groups(rows), used = new Set();
    for (const g of all) { if (typeof g.id === "string" && /^[A-Za-z0-9_-]+$/.test(g.id) && !used.has(g.id)) used.add(g.id); else delete g.id; }
    for (const same of [(a, b) => a.name === b.name, (a, b) => String(a.rows) === String(b.rows)]) for (const g of all) {
        const b = !g.id && groups(before).find((b) => b.id && !used.has(b.id) && same(g, b));
        if (b) { g.id = b.id; used.add(b.id); }
    }
    for (const g of all) if (!g.id) { g.id = fresh(used, "g"); used.add(g.id); }
}
