// automation.js — the panel that picks what the automation lane under the notes draws a curve for (editor.js): the
// channels at the left, in their groups, and every control of the one pressed at the right, or of a whole group at once.
// Every channel is there, whatever clips are chosen: one that plays no notes in the section says so.
import {openPanel, closePanel} from "./openpanel.js";
import {autoValue} from "./track.js";

const el = (tag, cls = "", text = "") => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const plain = (s) => (s || "").toLowerCase();
const CURVES = "*"; // The place at the top of the left side: every curve the section has.

// Places, for the left side: [{id, name, on: [place of a target], stem, group, inside}], each with its targets.
export function placesOf(rows, targets) {
    const out = [], has = (on) => targets.some((t) => t.at.some((a) => on.includes(a)));
    const add = (p) => { if (has(p.on)) out.push(p); };
    for (const r of rows) {
        if (typeof r === "string") { add({id: r, name: r, on: [r], stem: r}); continue; }
        if (r.rows.length > 1) add({id: `group ${out.length}`, name: r.name, on: r.rows, group: true});
        for (const s of r.rows) add({id: s, name: s, on: [s], stem: s, inside: r.rows.length > 1});
    }
    const placed = new Set(out.flatMap((p) => p.on));
    for (const t of targets) for (const a of t.at) if (!placed.has(a)) { placed.add(a); add({id: a, name: t.place || a, on: [a]}); }
    return out;
}
// Where the panel opens: the group or the channel chosen, or else where the lane's own control is.
export function placeFor(places, stems, target) {
    const all = stems ? [...stems] : [], same = (p) => all.length > 0 && !p.group === (all.length === 1) && all.every((s) => p.on.includes(s));
    const find = (f) => places.find(f);
    return find(same) || (target && find((p) => !p.group && p.on.some((a) => target.at.includes(a) && (!stems || stems.has(a))))) || (stems && find((p) => p.stem && stems.has(p.stem))) || (target && find((p) => !p.group && p.on.some((a) => target.at.includes(a)))) || places[0];
}

// A curve in small.
function small(points, t, beats) {
    const W = 46, H = 14, s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), path = document.createElementNS(s.namespaceURI, "path");
    const pts = [...points].sort((a, b) => a[0] - b[0]), y = (v) => H - 1.5 - (H - 3) * Math.max(0, Math.min(1, t.log ? Math.log(Math.max(v, t.lo) / t.lo) / Math.log(t.hi / t.lo) : (v - t.lo) / Math.max(1e-9, t.hi - t.lo)));
    path.setAttribute("d", [[0, autoValue(pts, 0)], ...pts, [beats, autoValue(pts, beats)]].map(([b, v], i) => `${i ? "L" : "M"}${(b / beats * W).toFixed(1)},${y(v).toFixed(1)}`).join(""));
    s.setAttribute("viewBox", `0 0 ${W} ${H}`); s.setAttribute("width", W); s.setAttribute("height", H); s.setAttribute("aria-hidden", "true");
    s.append(path);
    return s;
}

// showAutoPicker(anchor, {section, adds, targets, rows, stems, beats, colour(stem), shown(place), now(), laned(key), points(key), pick(key, add), clear(key)}):
// `adds` where it was opened to add lanes, not to change what one draws; `now` the control pressed last, `laned` whether one has a lane.
export function showAutoPicker(anchor, {section, adds, targets, rows, stems, beats, colour, shown, now, laned, points, pick, clear}) {
    const box = el("div", "pattern-finder auto-picker"), head = el("div", "pf-head"), shut = el("button", "small pf-close", "Close"), search = el("div", "pf-search"), find = el("input", "pf-find"), count = el("span", "dim");
    const body = el("div", "ap-body"), left = el("div", "ap-places"), list = el("div", "pf-list ap-list"), foot = el("div", "pf-foot"), off = el("button", "small", "Clear the curve");
    box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "What to automate");
    shut.type = off.type = "button";
    head.append(el("span", "title", adds ? "Add lanes" : "Automate"), el("span", "pf-for", `in ${section}`), shut);
    find.type = "search"; find.placeholder = "Find in every channel: hat decay, cutoff, reverb"; find.setAttribute("aria-label", "Find a control");
    search.append(find, count);
    body.append(left, list);
    foot.append(off, el("span", "dim", adds ? "A press adds a lane for a control; another takes the lane away. Its curve stays." : "A press puts a control in this lane; Ctrl and a press gives it a lane of its own."));
    box.append(head, search, body, foot);

    const places = placesOf(rows, targets), curved = (t) => points(t.key).length > 0, by = new Map(targets.map((t) => [t.key, t]));
    let at = (placeFor(places, stems, by.get(now())) || {}).id;
    const of = (p) => targets.filter((t) => t.at.some((a) => p.on.includes(a)));
    const item = (t) => {
        const b = el("button", "ap-item"), pts = points(t.key);
        b.type = "button"; b.dataset.key = t.key;
        const on = adds ? laned(t.key) : t.key === now();
        b.classList.toggle("on", on); b.classList.toggle("laned", !on && laned(t.key)); b.setAttribute("aria-pressed", String(on));
        b.append(el("span", "ap-name", t.label));
        if (pts.length) b.append(small(pts, t, beats));
        b.title = [t.hint, pts.length ? "It has a curve in this section" : "", !on && laned(t.key) ? "It has a lane" : ""].filter(Boolean).join(". ");
        b.addEventListener("click", (e) => { pick(t.key, adds || e.ctrlKey || e.metaKey); draw(); });
        return b;
    };
    // The controls under headings: the channel, where there are several, and the part of it they belong to.
    const fill = (some, wide) => {
        let last = null, grid = null;
        const seen = new Set();
        for (const p of places.filter((x) => !x.group)) for (const t of some) {
            if (!t.at.some((a) => p.on.includes(a)) || seen.has(t.key)) continue;
            seen.add(t.key);
            const key = `${p.id}|${t.part}`;
            if (key !== last) {
                last = key;
                const h = el("div", "pf-group ap-head"), name = wide ? shown(p.name) : "";
                if (p.stem && wide) { const s = el("span", "swatch"); s.style.background = colour(p.stem); h.append(s); }
                h.append(el("b", "", [name, plain(name) === plain(t.part) ? "" : t.part].filter(Boolean).join(" · ")));
                if (t.silent) h.append(el("span", "", "plays no notes in this section"));
                grid = el("div", "ap-grid"); list.append(h, grid);
            }
            grid.append(item(t));
        }
    };
    const draw = () => {
        const held = document.activeElement && document.activeElement.dataset.key, top = list.scrollTop, words = plain(find.value).split(/\s+/).filter(Boolean), n = targets.filter(curved).length;
        if (at === CURVES && !n) at = (placeFor(places, stems, by.get(now())) || {}).id;
        left.replaceChildren(...[...(n ? [{id: CURVES, name: "With a curve", n}] : []), ...places.map((p) => ({...p, n: of(p).filter(curved).length}))].map((p) => {
            const b = el("button", "ap-place" + (p.group ? " group" : "") + (p.inside ? " inside" : "") + (p.id === at && !words.length ? " on" : "") + (p.stem && of(p).some((t) => t.silent) && !of(p).some((t) => t.silent === false) ? " silent" : ""));
            b.type = "button";
            if (p.stem) { const s = el("span", "swatch"); s.style.background = colour(p.stem); b.append(s); }
            b.append(el("span", "n", p.stem ? shown(p.name) : p.name));
            if (p.n) b.append(el("span", "ap-count", `● ${p.n}`));
            b.addEventListener("click", () => { at = p.id; find.value = ""; list.scrollTop = 0; draw(); });
            return b;
        }));
        list.textContent = "";
        const place = places.find((p) => p.id === at);
        // Every word is somewhere in its names, or, where nothing is called that, in what it does.
        const text = (t) => plain([t.title, t.label, t.part, ...t.at, ...t.at.map(shown), ...places.filter((p) => p.group && p.on.some((a) => t.at.includes(a))).map((p) => p.name)].join(" "));
        const named = (more) => targets.filter((t) => { const x = text(t) + (more ? " " + plain(t.hint) : ""); return words.every((w) => x.includes(w)); });
        const some = words.length ? (named().length ? named() : named(true)) : at === CURVES ? targets.filter(curved) : place ? of(place) : [];
        fill(some, words.length > 0 || at === CURVES || !!(place && place.group));
        if (!some.length) list.append(el("div", "pf-group", words.length ? "Nothing by that name." : "Nothing here to automate."));
        count.textContent = words.length ? `${some.length} found` : "";
        const t = by.get(now());
        off.disabled = !t || !curved(t);
        off.title = off.disabled ? "" : `Take out the curve of ${t.title} in this section`;
        list.scrollTop = top;
        if (held) { const b = [...list.querySelectorAll(".ap-item")].find((x) => x.dataset.key === held); if (b) b.focus({preventScroll: true}); }
    };
    find.addEventListener("input", () => { list.scrollTop = 0; draw(); });
    find.addEventListener("keydown", (e) => { if (e.key === "Enter") { const b = list.querySelector(".ap-item"); if (b && find.value.trim()) b.click(); } });
    box.addEventListener("keydown", (e) => {
        const step = {ArrowDown: 1, ArrowUp: -1}[e.key];
        if (!step) return;
        const col = [...(left.contains(document.activeElement) ? left : list).querySelectorAll("button")], i = col.indexOf(document.activeElement);
        if (!col.length) return;
        e.preventDefault();
        if (i === 0 && step < 0) find.focus(); else col[i < 0 ? 0 : Math.min(col.length - 1, i + step)].focus();
    });
    off.addEventListener("click", () => { clear(now()); draw(); });
    shut.addEventListener("click", closePanel);
    draw();
    openPanel(box, anchor, true);
    const on = left.querySelector(".on"); if (on) on.scrollIntoView({block: "nearest"});
    const mine = list.querySelector(".on"); if (mine) mine.scrollIntoView({block: "nearest"});
    find.focus({preventScroll: true});
}
