// breedbox.js — the breeder at the side of a panel (or in a window of its own, breeder.js): six relations of the sound there is, of which one is
// pressed to be the sound and bred from again; a family of up to eight that are kept; and which of them each note of the section has.
// The rules are in breed.js.
import {knob} from "./knob.js";
import {el, svg} from "./face.js";
import {MOST, relatives, setOf, shared, takeAway} from "./breed.js";

const minds = new Map(); // For each sound, while the page is open: {kids, from: what they were bred from, stray, locked}.

// `picture(set)`: a path in 60 by 30 that shows what a sound is like. `desk`: face.js's.
// `more` is what the window adds (breeder.js): {breed(now, mind): the six, when they have been heard; mates(event, mind): asks what to cross with;
// picture(set, from, small): what is in the picture, with what it was bred from behind it; tall: its height, 60 wide; words(set, from): what is different, in a few words; hear(); draw(); missing(sets): those to be heard for their pictures; now: the dials; alone: no family; note()}.
export function breedBox(face, def, ctx, desk, picture, more = {}) {
    const {get, setAll, say} = desk, stem = ctx.stem(), key = `${def}|${stem}`, b = face.breed, now = more.now || setOf(face, get), redraw = more.draw || ctx.draw;
    if (more.breed && minds.has(key) && minds.get(key).piece !== ctx.piece()) minds.delete(key); // Another track's.
    const mind = minds.get(key) || {kids: [], from: null, stray: 0.45, locked: [...b.locked], mate: null, piece: ctx.piece()}; minds.set(key, mind);
    const family = (ctx.studio().families || {})[def] || [], notes = more.alone ? [] : ctx.steps.notes(def, stem);
    const same = (a, c) => !!a && Object.keys(a).every((k) => Math.abs(a[k] - c[k]) < 1e-4);
    const first = notes.find((n) => typeof n[3].freq === "number"), hz = first ? first[3].freq : 440 * 2 ** (((face.voices[0].note ?? 48) - 69) / 12);
    const hear = more.hear || (() => ctx.steps.hear([0, def, stem, {freq: hz, amp: 1}, Math.max(0.5, first ? Math.min(2, first[4] ?? 0.5) : 1)]));
    // While every note has a relative of its own, the sound on the dials is not in the pattern.
    const hidden = notes.length > 0 && family.length > 0 && notes.every((n) => n[3].kin);
    const use = (set, words) => { setAll(set, [words, hidden ? "NOT IN THE PATTERN" : ""]); hear(); };
    const all = Object.fromEntries(face.dials.map((d) => [d.name, get(d.name)]));
    const line = (set) => `d="${picture({...all, ...set})}"`;
    const draw = (set, from = null, small = false) => svg(60, small ? 30 : more.tall || 30, more.picture ? more.picture(set, from, small) : `${from ? `<path class="ghost" ${line(from)}/>` : ""}<path ${line(set)}/>`, "bb-pic");
    const button = (cls, title, run, ...kids) => { const e = el("button", {type: "button", className: cls, title}, ...kids); e.addEventListener("click", run); return e; };
    const word = (text) => el("span", {textContent: text});

    const breed = async () => {
        if (more.breed) {
            if (mind.busy) return;
            mind.busy = true; say("LISTENING…", "", null); redraw();
            try { const kids = await more.breed(now, mind); mind.from = now; mind.kids = kids; say(kids.length ? `${["NO", "ONE", "TWO", "THREE", "FOUR", "FIVE", "SIX"][kids.length]} ${mind.mate ? "CHILDREN" : "RELATIONS"}` : mind.locked.length >= Object.keys(b.groups).length ? "ALL LOCKED" : "NOTHING NEW CAME OF IT", kids.length ? more.note() || "PRESS ONE TO HEAR IT" : "UNLOCK A GROUP, OR STRAY FURTHER", null); }
            finally { mind.busy = false; redraw(); }
            return;
        }
        mind.from = now; mind.kids = relatives(face, now, {stray: mind.stray, locked: mind.locked});
        if (!mind.kids.length) say("ALL LOCKED", "UNLOCK A GROUP", null); else say("SIX RELATIONS", "PRESS ONE TO HEAR IT", null);
        ctx.draw();
    };
    const cell = (set, name, title, i) => {
        const from = i ? mind.from : null, said = from && more.words ? more.words(set, from) : [];
        const e = button(`bb-kid ${same(set, now) ? "on" : ""}`, said.length ? `${title}. Beside its parent: ${said.join(", ")}` : title, () => use(set, name), draw(set, from), el("small", {textContent: name}), more.words && el("span", {className: "bb-said"}, ...said.slice(0, 2).map((x) => el("i", {textContent: x}))));
        e.dataset.kid = i; return e;
    };
    const kids = el("div", {className: "bb-kids"}, ...(mind.kids.length ? [cell(mind.from, "PARENT", "What the six were bred from", 0), ...mind.kids.map((k, i) => cell(k, `NO. ${i + 1}`, "Make this the sound, and hear it", i + 1))]
        : [el("p", {textContent: "Press BREED for six relations of this sound. Press one to hear it and make it the sound, then breed again from there."})]));
    const locks = el("div", {className: "bb-locks", role: "group", ariaLabel: "What may change"}, ...Object.keys(b.groups).map((g) => {
        const off = mind.locked.includes(g), e = button(`bb-lock ${off ? "" : "on"}`, off ? `${g} is locked: it stays as it is. Press to let it change` : `${g} may change. Press to lock it as it is`, () => { mind.locked = off ? mind.locked.filter((x) => x !== g) : [...mind.locked, g]; redraw(); }, word(g.toUpperCase()));
        e.setAttribute("aria-pressed", String(!off)); return e;
    }));
    const stray = knob({label: "STRAY", min: 0.05, max: 1, value: mind.stray, format: (x) => `${Math.round(x * 100)}%`, cap: "#dcd8cc", onInput: (x) => { mind.stray = x; }, onChange: () => {}, onReset: () => { mind.stray = 0.45; redraw(); }});
    stray.title = "How far the relations go from the sound: a little, close kin; all the way, strangers";

    const edit = (label, fn) => { ctx.edit(label, fn); ctx.again(); };
    const kept = family.some((k) => same(k, now));
    const keep = button("bb-keep", family.length >= MOST ? "The family has eight: right click one to take it away" : "Keep the sound as it is now in the family", () => {
        if (family.length >= MOST || kept) return say(kept ? "KEPT ALREADY" : "THE FAMILY IS FULL", "", null);
        ctx.edit(`${def} kept in its family`, (s) => { ((s.families ||= {})[def] ||= []).push(now); });
    }, word("+ KEEP"));
    keep.disabled = family.length >= MOST || kept;
    const slots = el("div", {className: "bb-family"}, ...Array.from({length: MOST}, (_, i) => {
        const set = family[i];
        if (!set) return el("span", {className: "bb-slot empty", textContent: String(i + 1)});
        const e = button(`bb-slot ${same(set, now) ? "on" : ""}`, `Relative ${i + 1}: press to hear it and have it on the dials, right click to take it away`, () => use(set, `RELATIVE ${i + 1}`), draw(set, null, true), el("small", {textContent: String(i + 1)}));
        e.addEventListener("contextmenu", (ev) => { ev.preventDefault(); ev.stopPropagation(); ctx.menu(ev, [more.mates && {label: `Cross with relative ${i + 1}`, run: () => { mind.mate = {name: `relative ${i + 1}`, set}; redraw(); }}, {label: `Take relative ${i + 1} away`, run: () => edit(`Relative ${i + 1} of ${def} taken away`, (s) => takeAway(s, def, i))}].filter(Boolean)); });
        return e;
    }));
    const deal = (label, how) => { ctx.steps.edit(`${label} on ${def}`, def, stem, (list) => shared(list, family.length, how)); ctx.again(); };
    const can = notes.length > 0 && family.length > 0, some = notes.some((n) => n[3].kin);
    const act = (text, title, how, on) => { const e = button("bb-act", title, () => deal(title.split(":")[0], how), word(text)); e.disabled = !on; return e; };
    const turns = el("div", {className: "bb-turns"}, act("TAKE TURNS", "The family takes turns: 1, 2, 3 and round, note by note, in the section that is open", "turns", can), act("DEAL", "The family dealt by chance: never the same one twice running", "dealt", can), act("ONE SOUND", "One sound: every note of the section with the dials as they are", null, some));
    // The section's notes, each with its relative's number: a press gives it the next, 0 is the sound on the dials.
    const MANY = 32, strip = el("div", {className: "bb-notes"}, ...notes.slice(0, MANY).map((n, i) => {
        const k = n[3].kin || 0, e = button(`bb-note ${k ? "on" : ""}`, `The note at bar ${Math.floor(n[0] / 4) + 1}, beat ${(n[0] % 4 + 1).toFixed(2).replace(/\.?0+$/, "")}: ${k ? `relative ${k}` : "the sound on the dials"}. Press for the next`, () => {
            ctx.steps.edit(`Relative of a note of ${def}`, def, stem, (list) => { const m = list[i], to = k >= family.length ? 0 : k + 1; if (to) m[3].kin = to; else delete m[3].kin; return list; });
            ctx.again(); ctx.steps.hear([0, def, stem, {...n[3], kin: k >= family.length ? 0 : k + 1}, n[4]]);
        }, word(k ? String(k) : "·"));
        e.disabled = !family.length; return e;
    }), notes.length > MANY && el("span", {className: "bb-more", textContent: `and ${notes.length - MANY} more`}), !notes.length && el("p", {textContent: "This section has no notes for it yet."}));
    const go = button("bb-breed", mind.mate ? `Six children of the sound as it is now and ${mind.mate.name}` : "Six relations of the sound as it is now", breed, word(mind.mate ? "CROSS" : "BREED"));
    go.disabled = !!mind.busy;
    const mate = more.mates && el("div", {className: "bb-row bb-mate"}, el("h4", {textContent: "CROSS WITH"}), button("bb-keep", "Choose another sound: the six are then children of both, some of each from one, some from the other", (e) => more.mates(e, mind), word(mind.mate ? mind.mate.name : "choose a preset…")),
        mind.mate && button("bb-keep", "Breed from this sound alone again", () => { mind.mate = null; redraw(); }, word("✕")));
    if (more.missing && family.length) more.missing(family);
    if (more.alone) return el("section", {className: "bb", ariaLabel: "The breeder"}, el("div", {className: "bb-row"}, go, stray, locks), mate, kids, el("p", {textContent: "A press plays the first bar on the whole kit. For a drum whose hits take turns with a family, choose One drum."}));
    return el("section", {className: "bb", ariaLabel: "The breeder"},
        el("div", {className: "bb-row"}, go, stray, locks), mate, kids,
        el("div", {className: "bb-row"}, el("h4", {textContent: "FAMILY"}), keep, turns), slots, strip);
}
