// cards.js — the instruments to choose from, as cards (instruments.js): a small drawing of the machine, its name, what it
// is in a line, and whether it is in the track. One with no machine to draw has a screen with the shape its sound makes.
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };

// ---- the drawings, 240 by 96: strings of SVG ----
const box = (x, y, w, h, fill, more = "") => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" ${more}/>`;
const row = (n, f) => Array.from({length: n}, (_, i) => f(i)).join("");
const dial = (x, y, r, fill, line = "#1a1a1a", turn = 0) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/><path d="M${x},${y}V${y - r + 0.5}" stroke="${line}" stroke-width="1.4" transform="rotate(${turn} ${x} ${y})"/>`;
const slot = (x, y, h, at, cap, dark = "#0a0a0a") => box(x - 0.8, y, 1.6, h, dark) + box(x - 3, y + (h - 4) * at, 6, 4, cap, 'rx="0.8"');
const words = (x, y, size, fill, text, more = "") => `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" font-family="system-ui, sans-serif" font-weight="700" ${more}>${text}</text>`;
const turns = [-40, 20, 60, -90, 0, 100, -20, 45, -60, 10, 80, -110], sets = [0.2, 0.55, 0.35, 0.75, 0.1, 0.6, 0.45, 0.85, 0.3, 0.5, 0.15, 0.7];
// Piano keys: `n` white ones from a C.
const piano = (x, y, w, h, n) => box(x, y, w, h, "#0c0c0c") + row(n, (i) => box(x + i * w / n + 0.4, y, w / n - 0.8, h - 1, "#e6e3da", 'rx="0.8"')) + row(n - 1, (i) => [2, 6].includes(i % 7) ? "" : box(x + (i + 1) * w / n - w / n * 0.3, y, w / n * 0.6, h * 0.6, "#161616"));
const STEPS = ["#d8402c", "#ee8434", "#e6cc3a", "#e9e6da"];
const drums = ({body, edge, ink, knob, steps, name, stripe}) => box(8, 8, 224, 80, body, `rx="4" stroke="${edge}"`) + words(18, 23, 8, ink, name) + box(18, 28, 38, 11, "#200c0a", 'rx="1"') + words(37, 37, 8, "#ff5a3c", "120", 'text-anchor="middle"')
    + dial(28, 53, 7, knob, "#222", 30) + dial(47, 53, 5, knob, "#222", -50)
    + row(11, (i) => row(3, (k) => dial(70 + i * 14.6, 20 + k * 14, 4, k ? knob : stripe, "#222", turns[(i * 3 + k * 5) % 12])))
    + row(16, (i) => box(18 + i * 12.9, 68, 10.6, 14, steps[Math.floor(i / 4)], 'rx="1.2"') + box(21.6 + i * 12.9, 70, 3.4, 2, [0, 4, 7, 10, 12].includes(i) ? "#ff3b22" : "#0005"));
const ART = {
    dunt: () => drums({body: "#2c2c2b", edge: "#111", ink: "#ee8434", knob: "#e4dfca", stripe: "#ee8b45", steps: STEPS, name: "THE DUNT"}),
    girn: (c = ["#3876b2", "#1f4a75", "#fff"]) => box(14, 8, 212, 80, c[0], `rx="5" stroke="${c[1]}"`) + words(22, 20, 8, c[2], "THE GIRN")
        + row(17, (i) => slot(26 + i * 11.6, 25, 22, sets[(i * 5) % 12], ["#e9e6da", "#6fa4cf", "#d8584a", "#e6cc3a"][Math.floor(i / 5)], "#2b2b28")) + row(6, (i) => box(150 + i * 11, 13, 8, 5, i % 2 ? "#3a3a36" : "#e9e6da", 'rx="1"')) + dial(27, 68, 7, "#2b2b28", "#ddd", 0) + piano(42, 53, 178, 33, 19),
    haar: () => box(8, 10, 224, 76, "#232325", 'rx="3"') + box(8, 10, 7, 76, "#7a4a2a", 'rx="2"') + box(225, 10, 7, 76, "#7a4a2a", 'rx="2"') + words(20, 21, 8, "#d3d2c3", "THE HAAR")
        + [["#b8352c", 20, 30], ["#2f6f9f", 52, 34], ["#b8352c", 88, 42], ["#2f6f9f", 132, 24], ["#b8352c", 158, 30], ["#2f6f9f", 190, 30]].map(([c, x, w]) => box(x, 25, w, 4, c)).join("")
        + row(18, (i) => slot(24 + i * 9.2, 32, 20, sets[i % 12], "#d9d6cb")) + row(3, (i) => box(192 + i * 9.5, 34, 8, 6, ["#e9e6da", "#e6cc3a", "#ee8434"][i], 'rx="1"')) + box(192, 45, 26, 7, "#200c0a", 'rx="1"') + words(205, 51.5, 6, "#ff5a3c", "1.1", 'text-anchor="middle"') + piano(17, 57, 206, 28, 36),
};

// The screen of one with no drawing: its kind's shape.
const TINT = {drums: "#ee8434", bass: "#6fa4cf", synth: "#b48ee0", bleeps: "#62c08a", vox: "#e6cc3a"};
const screen = (id, kind) => { const c = TINT[kind] || "#9a9aa2"; return box(8, 8, 224, 80, "#141517", `rx="5" stroke="${c}" stroke-opacity="0.45"`) + row(7, (i) => `<path d="M${36 + i * 28},12V84" stroke="#fff" stroke-opacity="0.05"/>`) + `<path d="M20,48C40,10 60,10 80,48S120,86 140,48S180,10 220,48" fill="none" stroke="${c}" stroke-width="2"/>`; };

// ---- what each is ----
const SECTIONS = [["drums", "Drum machines"], ["synth", "Synths"], ["bass", "Basses"], ["bleeps", "Bleeps"], ["vox", "Voices"], ["other", "Others"]]; // [kind, heading]
// [drawing, kind, a line on it] for the ones known here; an instrument added later needs nothing: it has its card's group, the
// first sentence of its card, and a screen.
const KNOWN = {
    dunt: ["dunt", "drums", "Twelve drums on a panel, with more knobs behind it, and a button to put each sound in or take it out."],
    girn: ["girn", "synth", "One note at a time, for bass lines and leads, with a panel and an arpeggio."],
    haar: ["haar", "synth", "Chords and pads with a panel, a chorus and an arpeggio."],
};
// The heading an instrument is under, for the finder of sounds (sounds.js), which groups them the same way.
export const headingOf = (id, group) => (SECTIONS.find(([k]) => k === ((KNOWN[id] || [])[1] || group)) || [null, group])[1];
export function cardOf(m) {
    const [art, kind, line] = KNOWN[m.id] || [], k = kind || (["bass", "bleeps"].includes(m.group) ? m.group : m.kind === "drums" ? "drums" : m.kind === "synth" || m.group === "vox" ? "synth" : "other");
    const channels = new Set(m.voices.map((v) => v.stem)).size;
    return {kind: k, type: k === "drums" ? "drum machine" : k === "synth" ? "synth" : "", line: line || (m.about || "").split(/(?<=[.:;])\s/)[0].replace(/[:;]$/, "."), picture: art ? ART[art]() : screen(m.id, k),
        facts: [m.voices.length > 1 && `${m.voices.length} sounds`, `${channels} channel${channels > 1 ? "s" : ""}`, (m.face || m.panel) && "own panel"].filter(Boolean).join(" · ")};
}

// The list. `state(m)` is {on, was (it is in the track now)}; `toggle(m, on)` is called with a press; `notes` are words beside a
// kind's heading. Answers {node, find (its search box), mark()}: mark() shows the states again, and leaves the list where it is.
export function cardList(machines, {state, toggle, notes = {}}) {
    const list = el("div", {className: "ic-list"}), find = el("input", {type: "search", className: "ic-find", placeholder: "Find an instrument", ariaLabel: "Find an instrument"}), none = el("div", {className: "dim ic-none", textContent: "Nothing by that name.", hidden: true});
    const all = machines.map((m) => ({m, c: cardOf(m)})), cards = [], groups = [];
    const cardsOf = (kind, title) => {
        // Those with a panel of their own come first.
        const mine = all.filter((x) => x.c.kind === kind).sort((a, b) => !!(b.m.face || b.m.panel) - !!(a.m.face || a.m.panel));
        return mine.length ? el("div", {className: "ic-grid"}, ...mine.map(({m, c}) => {
            const art = el("span", {className: "ic-art"}), says = el("span", {className: "ic-state"});
            art.innerHTML = `<svg viewBox="0 0 240 96" aria-hidden="true">${c.picture}</svg>`;
            const b = el("button", {type: "button", className: "ic-card", title: m.about || c.line}, art, el("b", {textContent: m.title}), el("span", {className: "ic-line", textContent: c.line}), el("span", {className: "ic-foot"}, el("span", {className: "ic-facts", textContent: c.facts}), says));
            b.dataset.id = m.id;
            b.addEventListener("click", () => toggle(m, !state(m).on));
            cards.push({b, says, m, text: `${m.title} ${m.id} ${title} ${c.type} ${c.line} ${c.facts}`.toLowerCase()});
            return b;
        })) : null;
    };
    for (const [kind, title] of SECTIONS) {
        const inside = [cardsOf(kind, title)].filter(Boolean);
        if (!inside.length) continue;
        const g = el("section", {}, el("h3", {}, title, notes[kind] && el("span", {className: "dim", textContent: notes[kind]})), ...inside);
        groups.push(g); list.append(g);
    }
    list.append(none);
    find.addEventListener("input", () => {
        const w = find.value.toLowerCase().split(/\s+/).filter(Boolean);
        for (const x of cards) x.b.hidden = !w.every((t) => x.text.includes(t));
        for (const g of groups) g.hidden = !g.querySelector(".ic-card:not([hidden])");
        none.hidden = groups.some((g) => !g.hidden); list.scrollTop = 0;
    });
    const mark = () => { for (const {b, says, m} of cards) {
        const {on, was} = state(m);
        b.setAttribute("aria-pressed", String(on)); b.classList.toggle("in", on); b.classList.toggle("going", was && !on);
        says.textContent = on ? (was ? "✓ In track" : "✓ Adding") : was ? "Taking out" : "+ Add";
    } };
    mark();
    return {node: list, find, mark};
}
