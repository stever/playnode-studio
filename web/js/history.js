// history.js — every state the open track has been in, as a tree, and the panel that shows it. The server keeps it
// (studio/history.py), so it is there after a refresh. Undo goes to the step before, Redo to the step after that was last
// been in, and an edit made after an undo starts a branch: the steps undone stay, and can be gone to in the panel.
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const KEEP = 40e6; // Characters of states kept in the page; the server has them all.

export class History {
    constructor(api) { this.api = api; this.clear(); }
    clear() { this.nodes = new Map(); this.head = null; this.unsent = []; this.turns = new Map(); this.states = new Map(); this.size = 0; this.kept = false; }

    // `from`: the server's {head, nodes}; without one (a server from before there was a history) it lasts as long as the page.
    open(track, version, from, text, machines) {
        this.clear();
        Object.assign(this, {track, version, machines, kept: !!from});
        for (const [id, parent, label, at, next] of from ? from.nodes : [["first", null, "As first opened", Date.now() / 1000, null]]) this.nodes.set(id, {id, parent, label, at, next});
        this.head = from ? from.head : "first";
        this.remember(this.head, {text, machines});
    }
    remember(id, state) {
        this.states.delete(id);
        this.states.set(id, state);
        this.size = [...this.states.values()].reduce((n, s) => n + s.text.length, 0);
        if (this.kept) for (const [k, s] of this.states) {
            if (this.size <= KEEP) break;
            if (k === this.head || this.unsent.some((n) => n.id === k)) continue;
            this.states.delete(k); this.size -= s.text.length;
        }
    }
    add(label, text) {
        const node = {id: crypto.randomUUID(), parent: this.head, label, at: Date.now() / 1000, next: null};
        this.nodes.set(node.id, node);
        this.unsent.push({...node, text});
        this.go(node.id);
        this.remember(node.id, {text, machines: this.machines});
    }
    // At a step: Redo will come back this way.
    go(id) {
        this.head = id;
        for (let n = this.nodes.get(id); n.parent; n = this.nodes.get(n.parent)) {
            const up = this.nodes.get(n.parent);
            if (up.next !== n.id) { up.next = n.id; this.turns.set(up.id, n.id); }
        }
    }
    get last() { return this.nodes.get(this.head)?.parent ? this.nodes.get(this.head) : null; } // What Undo takes back.
    get next() { return this.nodes.get(this.nodes.get(this.head)?.next) || null; }              // What Redo does again.
    async state(id) {
        if (!this.states.has(id)) {
            const s = await this.api(`/api/history?track=${encodeURIComponent(this.track)}&version=${encodeURIComponent(this.version)}&node=${encodeURIComponent(id)}`);
            this.remember(id, s);
        }
        return this.states.get(id);
    }
    // What goes with a save, and what to do once it is there.
    toSend() {
        const nodes = [...this.unsent], sent = new Set(nodes.map((n) => n.id)), next = [...this.turns];
        return {history: {nodes, next, head: this.head}, done: () => {
            this.unsent = this.unsent.filter((n) => !sent.has(n.id));
            for (const [up, id] of next) if (this.turns.get(up) === id) this.turns.delete(up);
        }};
    }

    // The way from the first step through where the track is to where Redo leads.
    line() {
        const out = new Set();
        for (let n = this.nodes.get(this.head); n; n = this.nodes.get(n.parent)) out.add(n.id);
        for (let n = this.next; n && !out.has(n.id); n = this.nodes.get(n.next)) out.add(n.id);
        return out;
    }
}

const LANE = 12, ROW = 26, X = (lane) => 10 + Math.min(lane, 9) * LANE;
function when(at) {
    const d = new Date(at * 1000), time = d.toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"});
    return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString([], {day: "numeric", month: "short"})} ${time}`;
}

// The panel: the steps, newest first, with the tree drawn at their left. The line the track is on is the leftmost.
export class HistoryPanel {
    constructor(box, ctx) {
        this.box = box; this.ctx = ctx; // {history(), go(id), closed()}
        this.list = el("div", {className: "h-list"});
        const close = el("button", {className: "icon", textContent: "✕", title: "Close (Escape)"});
        close.addEventListener("click", () => this.toggle(false));
        box.replaceChildren(el("div", {className: "h-top"}, el("span", {className: "title", textContent: "History"}), el("span", {className: "spacer"}), close),
            el("div", {className: "dim h-hint", textContent: "Click a step to go to it. Nothing is lost: a change made after going back starts a new branch."}), this.list);
        box.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); this.toggle(false); } });
    }
    toggle(on = this.box.hidden) {
        this.box.hidden = !on;
        this.shown = 300;
        this.key = null;
        this.draw();
        if (on) this.list.querySelector(".at")?.scrollIntoView({block: "center"});
        this.ctx.toggled(on);
    }
    draw() {
        if (this.box.hidden) return;
        const h = this.ctx.history(), key = [h.track, h.version, h.head, h.nodes.size, this.shown].join("|");
        if (key === this.key) return;
        const moved = this.key !== null;
        this.key = key;
        const line = h.line(), lanes = [], rows = [];
        // Those undone: on the line, after where the track is.
        const ahead = new Set(); for (let n = h.next; n && !ahead.has(n.id); n = h.nodes.get(n.next)) ahead.add(n.id);
        const all = [...h.nodes.values()].reverse();
        while (this.shown < all.length && !all.slice(0, this.shown).some((n) => n.id === h.head)) this.shown += 300;
        for (const n of all.slice(0, this.shown)) {
            const from = lanes.map((id, i) => id === n.id ? i : -1).filter((i) => i >= 0);
            let lane = 0;
            if (!line.has(n.id)) { lane = from.length ? from[0] : 1; if (!from.length) while (lanes[lane]) lane++; }
            let paths = "";
            lanes.forEach((id, i) => { if (id) paths += id === n.id ? `<path d="M${X(i)} 0L${X(lane)} ${ROW / 2}"/>` : `<path d="M${X(i)} 0V${ROW}"/>`; });
            if (n.parent) paths += `<path d="M${X(lane)} ${ROW / 2}V${ROW}"/>`;
            for (const i of from) lanes[i] = null;
            lanes[lane] = n.parent;
            const at = n.id === h.head;
            rows.push({n, at, lane, paths, cls: "h-row" + (at ? " at" : ahead.has(n.id) ? " ahead" : line.has(n.id) ? "" : " aside"), wide: Math.max(lane, lanes.length - 1)});
        }
        const width = X(Math.max(0, ...rows.map((r) => r.wide))) + 10;
        this.list.replaceChildren(...rows.map(({n, at, lane, paths, cls}) => {
            const b = el("button", {className: cls, type: "button", title: `${n.label}\n${new Date(n.at * 1000).toLocaleString()}${at ? "\nThe track is here" : ""}`});
            b.innerHTML = `<svg width="${width}" height="${ROW}" aria-hidden="true">${paths}<circle cx="${X(lane)}" cy="${ROW / 2}" r="${at ? 5 : 3.5}"/></svg><span class="l"></span><span class="t dim"></span>`;
            b.querySelector(".l").textContent = n.label;
            b.querySelector(".t").textContent = when(n.at);
            if (at) b.setAttribute("aria-current", "step");
            b.addEventListener("click", () => this.ctx.go(n.id));
            return b;
        }));
        if (all.length > this.shown) {
            const more = el("button", {className: "h-more", textContent: `Show older (${all.length - this.shown})`});
            more.addEventListener("click", () => { this.shown += 300; this.draw(); });
            this.list.append(more);
        }
        if (moved) this.list.querySelector(".at")?.scrollIntoView({block: "nearest"});
    }
}
