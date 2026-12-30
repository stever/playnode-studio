// rows.js — the order of the instruments, and their groups: studio.json's "rows", a list of stems and of groups,
//   "rows": ["bass", {"name": "Drums", "rows": ["bd", "sd"], "folded": true, "mixFolded": true, "level": 0.8, "verb": 0.2}, "lead"]
// `folded` is for the arrangement and `mixFolded` for the Mixer tab, each by itself; the order is the same in both.
// Its `id` is what its note is kept under (notepad.js).
// It is how the page is laid out, but for a group's `level` (1 where there is none), which multiplies the level of each of
// its stems' strips, as a fader on their sum would (engine.js), and its `echo` and `verb` (0 where there are none),
// which are added to each of its stems' own sends, as a send of their sum would be. A group holds stems, not other groups.
// A machine with a panel of its own (paneldunt.js) always has a group, `machine` being its key, also when none of its sounds
// is on and the group is empty.
// In the functions below an item is a stem's name, or a group's place in the list (a number).

export const GROUP_SENDS = ["echo", "verb"];
export const isGroup = (r) => typeof r === "object";

// The rows as they are now: a stem the track no longer has is left out, and one not placed yet goes at the end.
// `kits` are the track's machines with a panel, [{key, title, stems}].
// `tracks` are the machines of several tracks, the same: a group of theirs goes where the first of them is. A track saved before they
// were machines has them in an ordinary group, which becomes the machine's and keeps its name and its id. Their tracks are always in
// their own group, and nothing else is: one found elsewhere goes home, and what is no track of the machine goes beside it.
export function readRows(stems, saved, kits = [], tracks = []) {
    const waiting = new Map(kits.map((k) => [k.key, k])), here = new Set(stems), left = new Set(stems), take = (s) => left.delete(s), out = [];
    const list = Array.isArray(saved) ? saved : [], owner = new Map(tracks.flatMap((k) => k.stems.map((s) => [s, k]))), homes = new Map(); // machine -> its group in `list`
    for (const r of list) { const k = r && isGroup(r) && tracks.find((x) => x.key === r.machine); if (k && !homes.has(k)) homes.set(k, r); }
    for (const k of tracks) {
        const own = k.stems.filter((s) => here.has(s)), all = (r) => own.length && own.every((s) => r.rows.includes(s)) && r.rows.every((s) => own.includes(s));
        const r = !homes.has(k) && list.find((x) => x && isGroup(x) && !x.machine && x.rows && (x.id === `tracks-${k.stems[0]}` || all(x)));
        if (r) homes.set(k, r);
    }
    for (let r of list) {
        if (r && isGroup(r)) {
            const own = tracks.find((k) => homes.get(k) === r), rows = (r.rows || []).filter((s) => owner.get(s) === own && take(s)), beside = own ? (r.rows || []).filter((s) => !owner.has(s) && take(s)) : [];
            const machine = own ? own.key : waiting.delete(r.machine) ? r.machine : null;
            if (own && !r.machine) r = {...r, folded: true, mixFolded: true};
            if (rows.length || machine) out.push({name: String(r.name || "Group"), rows, ...(machine ? {machine} : {}), ...(typeof r.id === "string" ? {id: r.id} : {}), ...(r.folded ? {folded: true} : {}), ...(r.mixFolded ? {mixFolded: true} : {}), ...(typeof r.level === "number" && r.level !== 1 ? {level: r.level} : {}), ...Object.fromEntries(GROUP_SENDS.filter((k) => typeof r[k] === "number" && r[k] !== 0).map((k) => [k, r[k]]))});
            out.push(...beside);
        } else if (!owner.has(r) && take(r)) out.push(r);
    }
    // A machine's sounds that are not placed go into its group, in the machine's own order.
    for (const k of [...kits, ...tracks]) {
        let g = out.find((r) => isGroup(r) && r.machine === k.key);
        if (!g && tracks.includes(k)) continue; // (made below, where its first track is)
        if (!g) out.push(g = {name: k.title, rows: [], id: `kit-${k.key}`, machine: k.key});
        k.stems.forEach((s, i) => {
            if (!take(s)) return;
            const at = g.rows.findIndex((x) => k.stems.indexOf(x) > i);
            g.rows.splice(at < 0 ? g.rows.length : at, 0, s);
        });
    }
    const all = [...out, ...left];
    for (const k of tracks) {
        if (homes.has(k)) continue;
        const rows = k.stems.filter((s) => left.has(s));
        const g = {name: k.title, rows, id: `kit-${k.key}`, machine: k.key, folded: true, mixFolded: true}, at = all.indexOf(rows[0]);
        if (at < 0) all.push(g); else all[at] = g;
        for (const s of rows.slice(1)) all.splice(all.indexOf(s), 1);
    }
    return all;
}

// The layout as text, without the levels and sends and without `but`, the folding of the other view.
export const shapeOf = (rows, but) => JSON.stringify(rows.map((r) => isGroup(r) ? {...r, level: undefined, echo: undefined, verb: undefined, [but]: undefined} : r));
export function groupLevel(rows, stem) {
    const g = (rows || []).find((r) => r && isGroup(r) && (r.rows || []).includes(stem));
    return g && typeof g.level === "number" ? g.level : 1;
}

// What a group adds to a send ("echo" or "verb") of one of its stems.
export function groupSend(rows, stem, k) {
    const g = (rows || []).find((r) => r && isGroup(r) && (r.rows || []).includes(stem));
    return g && typeof g[k] === "number" ? g[k] : 0;
}

// A group with effects of its own ("effects": {"(group:<its id>)": [...]}): its stems go through them added together, and its
// level comes after them. Then its level is not in its stems' own, but what they send is still turned down by it.
export const groupKey = (g) => g && g.id ? `(group:${g.id})` : null;
export const isGroupKey = (key) => typeof key === "string" && key.startsWith("(group:");
export const groupFor = (rows, key) => (rows || []).find((r) => r && isGroup(r) && groupKey(r) === key) || null;
export function groupOver(studio, stem) {
    const g = (studio.rows || []).find((r) => r && isGroup(r) && (r.rows || []).includes(stem));
    return g && ((studio.effects || {})[groupKey(g)] || []).length ? g.level ?? 1 : null;
}

export const inOrder = (rows) => rows.flatMap((r) => isGroup(r) ? r.rows : [r]);

// Take the items out and put them in at a place: {by: item, after} beside another, or {into: group, end}.
// A group cannot go into a group: it goes beside it.
export function moveRows(rows, items, place) {
    const MARK = {}, list = rows.map((r) => isGroup(r) ? {...r, rows: [...r.rows]} : r);
    const groups = items.filter((x) => typeof x === "number").map((x) => list[x]);
    const stems = new Set(items.filter((x) => typeof x === "string"));
    const holder = place.into !== undefined ? list[place.into] : list.find((r) => isGroup(r) && r.rows.includes(place.by));
    if (holder && !groups.length) {
        const at = place.into !== undefined ? (place.end ? holder.rows.length : 0) : holder.rows.indexOf(place.by) + (place.after ? 1 : 0);
        holder.rows.splice(at, 0, MARK);
    } else {
        const by = holder || (typeof place.by === "number" ? list[place.by] : place.by);
        list.splice(list.indexOf(by) + (place.after || place.end ? 1 : 0), 0, MARK);
    }
    // What moves, in the order it is seen.
    const moved = list.flatMap((r) => r === MARK ? [] : groups.includes(r) ? [r] : isGroup(r) ? r.rows.filter((s) => stems.has(s)) : stems.has(r) ? [r] : []);
    const settle = (l) => l.flatMap((r) => r === MARK ? moved : groups.includes(r) || stems.has(r) ? [] : [r]);
    // Settled inside each group first; a moved group keeps what is in it.
    const inside = list.map((r) => { if (isGroup(r) && r !== MARK && !groups.includes(r)) r.rows = settle(r.rows); return r; });
    return settle(inside).filter((r) => !isGroup(r) || r.rows.length || r.machine);
}

// Put stems into a new group, where the first of them was.
export function groupRows(rows, stems, name) {
    const set = new Set(stems), made = {name, rows: inOrder(rows).filter((s) => set.has(s))};
    const at = rows.findIndex((r) => isGroup(r) ? r.rows.some((s) => set.has(s)) : set.has(r));
    const out = [];
    rows.forEach((r, i) => {
        if (i === at) out.push(made);
        if (!isGroup(r)) { if (!set.has(r)) out.push(r); return; }
        const rest = r.rows.filter((s) => !set.has(s));
        if (rest.length || r.machine) out.push({...r, rows: rest});
    });
    return out;
}
export const ungroupRows = (rows, i) => rows.flatMap((r, k) => k === i ? r.rows : [r]);
