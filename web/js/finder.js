// finder.js — finding a track among many: type any words of its name, title or description. The last edited is at the top.
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const plain = (s) => (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const tight = (s) => plain(s).replace(/[^a-z0-9]/g, "");

export function find(tracks, text) {
    // Every word must be somewhere. A name or title that starts with the text comes first, then one that holds it,
    // then the rest; within each, tracks with a studio version (last edited first), then by name.
    const words = plain(text).split(/\s+/).filter(Boolean), all = tight(text);
    const edited = (t) => Math.max(0, ...t.versions.map((v) => v.edited || 0));
    const rank = (t) => {
        if (!words.length) return 0;
        const names = [tight(t.name), tight(t.title)];
        if (all && names.some((n) => n.startsWith(all))) return 0;
        if (all && names.some((n) => n.includes(all))) return 1;
        const hay = plain([t.name, t.title, t.about].join(" "));
        return words.every((w) => hay.includes(w)) ? 2 : null;
    };
    return tracks.map((t) => [rank(t), edited(t), t]).filter((x) => x[0] !== null)
        .sort((a, b) => a[0] - b[0] || b[1] - a[1] || a[2].name.localeCompare(b[2].name)).map((x) => x[2]);
}

export class Finder {
    constructor(ctx) {
        this.ctx = ctx; // {box, tracks(), open(track, version)}
        this.input = ctx.box.querySelector("input");
        this.list = ctx.box.querySelector("#find-list");
        this.count = ctx.box.querySelector("#find-count");
        this.input.addEventListener("input", () => { this.at = 0; this.draw(); });
        ctx.box.addEventListener("click", (e) => { if (e.target === ctx.box) this.close(); });
        ctx.box.addEventListener("keydown", (e) => {
            e.stopPropagation();
            if (e.key === "Escape") this.close();
            else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                this.at = Math.max(0, Math.min(this.rows.length - 1, this.at + (e.key === "ArrowDown" ? 1 : -1)));
                this.mark();
            } else if (e.key === "Enter" && e.target === this.input && this.rows[this.at]) this.rows[this.at].querySelector("button").click();
        });
    }
    show() { this.ctx.box.hidden = false; this.at = 0; this.draw(); this.input.focus(); this.input.select(); }
    close() { this.ctx.box.hidden = true; }

    draw() {
        const found = find(this.ctx.tracks(), this.input.value);
        const does = (label, title, fn, main) => el("button", {textContent: label, title, className: main ? "primary" : "", onclick: () => { this.close(); fn(); }});
        this.rows = found.map((t) => {
            const late = [];
            const row = el("div", {className: "find-row"}, el("div", {className: "what"},
                el("div", {className: "n", textContent: t.name}, el("span", {textContent: t.title !== t.name ? t.title : ""})),
                el("div", {className: "a", textContent: t.about, title: t.about})));
            // The latest studio version has its button in the row; a track with more than two keeps the others folded away
            // under the row, so that the name always has room.
            const made = t.versions.filter((x) => x.studio).reverse();
            const opens = (v) => does(`Open ${v.folder}`, "Open this studio version", () => this.ctx.open(t.name, v.folder), true);
            const shown = made.length > 2 ? 1 : made.length;
            row.append(...made.slice(0, shown).map(opens));
            if (made.length > shown) {
                const rest = el("div", {className: "earlier", hidden: true}, ...made.slice(shown).map(opens));
                const label = () => `${made.length - shown} earlier ${rest.hidden ? "▾" : "▴"}`;
                const more = el("button", {textContent: label(), title: "Show or hide this track's earlier studio versions"});
                more.setAttribute("aria-expanded", "false");
                more.onclick = () => { rest.hidden = !rest.hidden; more.textContent = label(); more.setAttribute("aria-expanded", String(!rest.hidden)); };
                row.append(more);
                late.push(rest);
            }
            row.append(...late);
            return row;
        });
        this.count.textContent = this.input.value.trim() ? `${found.length} found` : `${found.length} tracks. Enter takes the first button, arrows choose.`;
        this.list.replaceChildren(...this.rows);
        this.list.scrollTop = 0;
        this.mark();
    }
    mark() {
        this.rows.forEach((r, i) => r.classList.toggle("on", i === this.at));
        if (this.rows[this.at]) this.rows[this.at].scrollIntoView({block: "nearest"});
    }
}
