// presets.js — the patches of an instrument with a panel (face.js) in groups by where they come from: its own, then
// those that have been saved (saved.js); and the finder that lists them, beside the panel. A press
// gives the sound that preset and leaves the finder open, so that several can be tried while the track or the keyboard plays.
import {openPanel, closePanel} from "./openpanel.js";
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
// Groups the machine's patches. `card` is the catalogue's.
export function groupPatches(card) {
    if (!card.patches || card.groups) return;
    const own = {id: "own", title: card.short, patches: card.patches};
    card.groups = own.patches.length ? [own] : []; card.own = own; // `own` keeps all of them; those not wanted are left out by saved.js
    for (const g of card.groups) for (const p of g.patches) { p.id = `${g.id}/${p.n}`; p.group = g; }
}

// showPresets(anchor, {title, groups, now() the patch that is on, use(patch), back()}).
let last = {}; // The group chosen and the words typed, for each instrument, while the page is open.
export function showPresets(anchor, {title, groups, now, use, back, words, what = "Preset"}) {
    const mem = last[title] ||= {group: now().group.id, kind: "", words: ""}; if (!groups.some((g) => g.id === mem.group)) mem.group = "";
    const box = el("div", "pattern-finder sound-finder preset-finder"), head = el("div", "pf-head"), where = el("div", "pr-where"), folder = el("select"), sort = el("select"), search = el("div", "pf-search"), find = el("input", "pf-find"), count = el("span", "pf-count dim");
    const list = el("div", "pf-list"), foot = el("div", "pf-foot"), was = el("button", "small", "As it was"), shut = el("button", "small pf-close", "Close");
    box.setAttribute("role", "dialog"); box.setAttribute("aria-label", `Presets of the ${title}`);
    head.append(el("span", "title", what), el("span", "pf-for", title), shut);
    find.type = "search"; find.placeholder = "Find by name"; find.value = mem.words; search.append(find, count);
    was.title = "The sound as it was when this was opened";
    foot.append(was, el("span", "dim", words || "A press gives the channel that preset. Up and Down try the next."));
    // Where from, and what kind: two lists that take the same room however many packs there are.
    const field = (words, s, hint) => { const l = el("label", "", words); s.title = hint; l.append(s); return l; };
    where.append(field("Library", folder, "Where the presets come from"), field("Kind", sort, "The kinds a pack puts its presets in, where it has them"));
    for (const [s, k] of [[folder, "group"], [sort, "kind"]]) s.addEventListener("change", () => { mem[k] = s.value; list.scrollTop = 0; draw(); });
    box.append(head, where, search, list, foot);
    const mark = () => { const on = now(); for (const b of list.querySelectorAll(".pf-item")) b.classList.toggle("on", b.patch === on); };
    const draw = () => {
        const words = mem.words.toLowerCase().split(/\s+/).filter(Boolean), fits = (p) => { const t = `${p.name} ${p.kind || ""}`.toLowerCase(); return words.every((w) => t.includes(w)); };
        const named = groups.map((g) => [g, words.length ? g.patches.filter(fits) : g.patches]), all = named.reduce((n, [, ps]) => n + ps.length, 0);
        const option = (value, name, n) => new Option(`${name} (${n})`, value), own = (g) => g.id === "own";
        const set = (label, list) => { const o = el("optgroup"); o.label = label; o.append(...list.map(([g, ps]) => option(g.id, g.title, ps.length))); return o; };
        folder.replaceChildren(option("", "Everything", all), ...[["The instrument's own", named.filter(([g]) => own(g))], ["Packs", named.filter(([g]) => !own(g))]].filter(([, l]) => l.length).map((x) => set(...x)));
        folder.value = mem.group;
        // The kinds of what is chosen there, by all its presets, so that a word typed does not take one away.
        const here = groups.filter((g) => !mem.group || g.id === mem.group).flatMap((g) => g.patches), kinds = [...new Set(here.map((p) => p.kind).filter(Boolean))].sort((a, b) => a.localeCompare(b));
        if (!kinds.includes(mem.kind)) mem.kind = "";
        const found = named.map(([g, ps]) => [g, mem.kind ? ps.filter((p) => p.kind === mem.kind) : ps]), inside = named.filter(([g]) => !mem.group || g.id === mem.group).flatMap(([, ps]) => ps);
        sort.replaceChildren(option("", kinds.length ? "All kinds" : "No kinds here", inside.length), ...kinds.map((k) => option(k, k, inside.filter((p) => p.kind === k).length)));
        sort.value = mem.kind; sort.disabled = !kinds.length;
        list.textContent = ""; let shown = 0;
        for (const [g, ps] of found) {
            if ((mem.group && g.id !== mem.group) || !ps.length) continue;
            let kind = null;
            if (!ps[0].kind) list.append(el("div", "pf-group", `${g.title} · ${ps.length}`));
            for (const p of ps) {
                if (p.kind && p.kind !== kind) { kind = p.kind; list.append(el("div", "pf-group", mem.group ? kind : `${g.title} · ${kind}`)); }
                const b = el("button", "pf-item"); b.type = "button"; b.patch = p; b.title = p.about || p.name;
                b.append(el("span", "pr-n", p.n), el("span", "sf-title", p.name), el("span", "pf-name dim", [p.notes && p.notes.length && `without: ${p.notes.map((x) => x[0]).join(", ")}`].filter(Boolean).join(" · ")));
                b.addEventListener("click", () => { use(p); mark(); });
                list.append(b); shown++;
            }
        }
        if (!shown) list.append(el("div", "pf-group", all ? "None by that name here; there are some elsewhere." : "Nothing by that name."));
        count.textContent = `${shown}`;
        mark();
    };
    find.addEventListener("input", () => { mem.words = find.value; list.scrollTop = 0; draw(); });
    was.addEventListener("click", () => { back(); mark(); });
    shut.addEventListener("click", closePanel);
    box.addEventListener("keydown", (e) => {
        const by = {ArrowDown: 1, ArrowUp: -1}[e.key]; if (!by || e.target.tagName === "SELECT") return;
        e.preventDefault();
        const items = [...list.querySelectorAll(".pf-item")], at = items.findIndex((b) => b.classList.contains("on")), next = items[at < 0 ? 0 : Math.max(0, Math.min(items.length - 1, at + by))];
        if (next) { next.focus({preventScroll: true}); next.scrollIntoView({block: "nearest"}); next.click(); }
    });
    draw();
    openPanel(box, anchor);
    const on = list.querySelector(".on"); if (on) list.scrollTop = on.offsetTop - list.offsetTop - list.clientHeight / 2;
    find.focus({preventScroll: true});
}
