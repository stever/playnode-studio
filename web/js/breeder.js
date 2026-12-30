// breeder.js — the breeder as a window of its own, for any sound whose card says what may be bred ("breed"). It follows the chosen channel.
// (breedbox.js, which draws both). What it adds: every relation is heard before it is shown, in silence, so that all six are as loud as the
// sound they came from and none is dumb or the same as another (listen.js); crossing with a preset; and breeding a whole kit at once.
import {el} from "./face.js";
import {breedBox} from "./breedbox.js";
import {movable, placeAt} from "./float.js";
import {bredDials, relatives, children} from "./breed.js";
import {showPresets} from "./presets.js";
import {changes, heardIn, levelled, pick, pictureOf, kitPicture, wordsFor} from "./listen.js";

const heard = new Map(); // What sounds have been heard as, by their dials, while the page is open.
const HELD = 0.7, LONG = 1; // Seconds a sound is held, and listened to (or as a card's `breed` says, `hear`: a sound that takes its time).

export class Breeder {
    // `ctx`: {button, panel (what the instruments' panels are given), engine, card(def, stem): its card or null, kit(stem): its drum machine or null, off(): stems that are off}
    constructor(ctx) {
        this.ctx = ctx; this.box = null; this.whole = false;
        ctx.button.addEventListener("click", () => this.toggle());
    }
    // What it would breed now: {def, stem, card, kit}.
    sound() {
        const p = this.ctx.panel, piece = p.piece(), stem = p.stem(); if (!piece || !stem) return null;
        const kit = this.ctx.kit(stem), on = kit && kit.voices.find((v) => v.stem === stem && v.breed && piece.sounds.some((s) => s.stem === stem && s.def === v.def));
        if (on) return {def: on.def, stem, kit, card: {...on, short: on.title, voices: [{}]}};
        for (const s of piece.sounds) if (s.stem === stem) { const card = this.ctx.card(s.def); if (card && card.breed) return {def: s.def, stem, card, kit: null}; }
        return null;
    }
    toggle(on = !this.box) {
        if (!on) { if (this.box) this.box.remove(); this.box = null; this.ctx.button.classList.remove("on"); this.ctx.button.setAttribute("aria-pressed", "false"); return; }
        const box = this.box = el("div", {className: "breeder bred", role: "dialog", ariaLabel: "Breeder"}), shut = el("button", {type: "button", className: "small", textContent: "✕", title: "Close the breeder", ariaLabel: "Close the breeder"});
        shut.addEventListener("click", () => this.toggle(false));
        this.title = el("span", {className: "br-for"}); this.scope = el("span", {className: "br-scope"}); this.said = el("span", {className: "br-said", role: "status"}); this.body = el("div", {className: "br-body"});
        box.append(el("div", {className: "br-head"}, el("b", {textContent: "Breed"}), this.title, this.scope, this.said, shut), this.body);
        box.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); this.toggle(false); } });
        document.body.append(box);
        this.ctx.button.classList.add("on"); this.ctx.button.setAttribute("aria-pressed", "true");
        this.refresh();
        movable(box, box.querySelector(".br-head"), "breeder", () => placeAt(box, innerWidth - box.offsetWidth - 24, 64));
    }
    say(a = "", b = "") { if (this.said) this.said.textContent = [a, b].filter(Boolean).join(" · "); }

    // Drawn with the panels, whenever something changes.
    refresh() {
        const at = this.sound(); this.ctx.button.hidden = !at;
        if (!this.box) return;
        const focus = this.body.contains(document.activeElement) ? [...this.body.querySelectorAll("button")].indexOf(document.activeElement) : -1;
        const whole = !!at && !!at.kit && this.whole, key = at ? `${at.def}|${at.stem}|${whole}` : "";
        if (key !== this.key) { this.key = key; this.say(); }
        this.title.textContent = at ? (whole ? at.kit.title : at.kit ? `${at.card.short}, ${at.kit.title}` : `${at.card.short || at.card.title}${at.def === at.stem ? "" : ` on ${this.ctx.called(at.stem)}`}`) : "";
        this.scope.replaceChildren(...(at && at.kit ? [[false, "One drum", "Breed the chosen channel's drum; its hits can take turns with a family"], [true, "Whole kit", "Breed every drum that is on, together"]].map(([to, text, title]) => {
            const b = el("button", {type: "button", className: whole === to ? "on" : "", textContent: text, title}); b.setAttribute("aria-pressed", String(whole === to));
            b.addEventListener("click", () => { this.whole = to; this.refresh(); }); return b;
        }) : []));
        if (!at) return this.body.replaceChildren(el("p", {textContent: "The chosen channel's sound cannot be bred. Choose a channel with an instrument that can be."}));
        this.body.replaceChildren(whole ? this.kitBox(at) : this.soundBox(at));
        if (focus >= 0) { const b = this.body.querySelectorAll("button")[focus]; if (b) b.focus({preventScroll: true}); }
    }

    // Sets of dials of one sound, heard. Null where the engine cannot.
    async hear(def, card, hz, sets) {
        const key = (s) => `${def}|${hz}|${JSON.stringify(s)}`, need = sets.filter((s) => !heard.has(key(s)));
        const got = await this.played(need.map((set) => ({def, args: {...(hz ? {freq: hz} : {}), ...set}, takes: card.breed.takes || 1, scope: {hz: hz || 100, whole: !hz || !!card.breed.hit}})), (card.breed.hear || [])[1] || LONG, hz ? 16 : 30, (card.breed.hear || [])[0]);
        if (!got) return null;
        need.forEach((s, i) => { if (got[i]) heard.set(key(s), got[i]); });
        return sets.map((s) => heard.get(key(s)) || null);
    }
    // Each job as often as it says, and what it was heard as on the whole.
    async played(jobs, long, many, held = HELD) {
        const all = jobs.flatMap((j) => Array.from({length: j.takes}, (_, i) => i ? {def: j.def, args: j.args} : j)), got = all.length ? await this.ctx.engine.overhear(all, held, long, many) : [];
        if (!got) return null;
        let at = 0; return jobs.map((j) => { const takes = got.slice(at, at += j.takes).filter(Boolean); return takes.length ? heardIn(takes) : null; });
    }
    recall(def, hz, set, as) { heard.set(`${def}|${hz}|${JSON.stringify(set)}`, as); }

    desk(at) {
        const p = this.ctx.panel, {def, card} = at, own = p.piece().defaults[def] || {}, value = Object.fromEntries(card.dials.map((d) => [d.name, d.value]));
        const get = (n) => ((p.studio().controls || {})[def] || {})[n] ?? own[n] ?? value[n];
        const setAll = (all, words) => {
            p.edit(`${words[0].toLowerCase()} of ${def}`, () => { for (const [k, v] of Object.entries(all)) { if (Math.abs(v - (own[k] ?? value[k])) < 1e-6) delete p.controlsOf(def)[k]; else p.controlsOf(def)[k] = v; } p.tidyControls(def); });
            for (const [k, v] of Object.entries(all)) p.live(def, k, v);
            if (card.dials.some((d) => d.name === "arp") && get("arp") > 0.5) p.again();
            this.say(...words);
        };
        return {get, setAll, say: (a, b) => this.say(a, b)};
    }

    soundBox(at) {
        const p = this.ctx.panel, {def, card} = at, desk = this.desk(at), drum = !!at.kit;
        const first = drum ? null : p.steps.notes(def, at.stem).find((n) => typeof n[3].freq === "number"), hz = drum ? 0 : Math.round(100 * (first ? first[3].freq : 440 * 2 ** (((card.voices[0].note ?? 48) - 69) / 12))) / 100;
        // Every dial, always in the card's order, since what was heard is remembered by them. Those that are not bred (a glide) are as they are.
        const full = (set) => Object.fromEntries(card.dials.map((d) => [d.name, set[d.name] ?? desk.get(d.name)]));
        const plain = Object.fromEntries(card.dials.map((d) => [d.name, d.value])), bred = [...bredDials(card), card.breed.level[0]];
        const setFrom = (values) => Object.fromEntries(bred.map((n) => [n, values[n] ?? plain[n]]));
        const as = (set) => heard.get(`${def}|${hz}|${JSON.stringify(full(set))}`);
        const missing = async (sets) => { // Pictures of a family kept another day.
            const none = sets.filter((s) => !heard.has(`${def}|${hz}|${JSON.stringify(full(s))}`));
            if (!none.length || this.busy || !this.ctx.engine.ready || none.every((s) => this.tried === JSON.stringify(s))) return;
            this.busy = true; this.tried = JSON.stringify(none[0]);
            try { await this.hear(def, card, hz, none.map(full)); } finally { this.busy = false; }
            this.refresh();
        };
        return breedBox({...card, voices: card.voices}, def, p, desk, null, {
            draw: () => this.refresh(), missing,
            picture: (set, from, small) => pictureOf(as(set), from && as(from), small), tall: 38, words: (set, from) => wordsFor(as(set), as(from)),
            breed: async (now, mind) => {
                const mate = mind.mate, opts = {stray: mind.stray, locked: mind.locked, all: full({})};
                if (!relatives(card, now, {...opts, n: 1}).length) return [];
                const got = await pick(card, now, (n) => mate ? children(card, now, mate.set, {...opts, n}) : relatives(card, now, {...opts, n}), (sets) => this.hear(def, card, hz, sets.map(full)));
                for (const k of got.kids) if (k.as) this.recall(def, hz, full(k.set), k.as);
                this.unheard = got.unheard;
                return got.kids.map((k) => k.set);
            },
            mates: (e, mind) => this.findMate(e, mind, card.short || card.title, this.presetsOf(card, setFrom, drum && at)),
            note: () => this.unheard ? "The engine could not play them, so their loudness is unchecked" : "",
        });
    }
    presetsOf(card, setFrom, at) {
        if (at) return this.kitGroups(at.kit, (k) => setFrom({...this.valuesOf(at.def, card), ...(k.set[at.card.voice] || {})}));
        if ((card.groups || []).length) return card.groups.map((g) => ({...g, patches: g.patches.map((q) => ({...q, from: q, get set() { return setFrom(q.set); }}))}));
        const own = Object.entries(card.presets || {}), all = [["plain", {}], ...own];
        return [{id: "own", title: card.short || card.title, patches: all.map(([name, set], i) => ({n: String(i + 1), name, set: setFrom(set)}))}];
    }
    valuesOf(def, card) { const own = this.ctx.panel.piece().defaults[def] || {}; return {...Object.fromEntries(card.dials.map((d) => [d.name, own[d.name] ?? d.value])), ...((this.ctx.panel.studio().controls || {})[def] || {}), ...Object.fromEntries(card.dials.filter((d) => d.mod).map((d) => [d.name, d.value]))}; }
    kitGroups(kit, setOf) {
        const by = new Map(); for (const k of kit.kits) { const f = k.family || "Kits"; if (!by.has(f)) by.set(f, []); by.get(f).push(k); }
        let n = 0; return [{id: "own", title: "Kits", patches: [...by].flatMap(([kind, list]) => list.map((k) => ({n: String(++n), name: k.name, kind, about: k.about, set: setOf(k)})))}];
    }
    // The finder of presets, to choose what to cross with. The sound itself is left as it is.
    findMate(e, mind, title, groups) {
        const was = mind.mate, none = groups[0].patches[0]; let on = null;
        for (const g of groups) for (const q of g.patches) q.group = g;
        showPresets(e.currentTarget, {title: `Cross ${title} with`, groups, now: () => on || {group: none.group}, use: (q) => { on = q; mind.mate = {name: q.name, set: q.set}; this.refresh(); },
            back: () => { on = null; mind.mate = was; this.refresh(); }, words: "A press chooses the other parent. Then press CROSS."});
    }

    // All the drums that are on, as one sound whose dials are "kick.tune" and so on.
    kitBox(at) {
        const p = this.ctx.panel, kit = at.kit, off = this.ctx.off(), piece = p.piece();
        const voices = kit.voices.filter((v) => v.breed && !off.has(v.stem) && piece.sounds.some((s) => s.stem === v.stem && s.def === v.def)), key = (v, n) => `${v.voice}.${n}`;
        const join = (f) => Object.assign({}, ...voices.map((v) => Object.fromEntries(f(v).map(([n, x]) => [key(v, n), x])))), part = (v, set) => Object.fromEntries(Object.entries(set).filter(([k]) => k.startsWith(v.voice + ".")).map(([k, x]) => [k.slice(v.voice.length + 1), x]));
        const groups = {}; for (const v of voices) for (const [g, names] of Object.entries(v.breed.groups)) (groups[g] ||= []).push(...names.map((n) => key(v, n)));
        const card = {short: kit.title, voices: [{}], dials: voices.flatMap((v) => v.dials.map((d) => ({...d, name: key(v, d.name)}))),
            breed: {groups, locked: ["Machine"], list: {}, steps: join((v) => Object.entries(v.breed.steps)), still: join((v) => Object.entries(v.breed.still)), reach: join((v) => Object.entries(v.breed.reach))}};
        const desks = new Map(voices.map((v) => [v.voice, this.desk({def: v.def, card: v})])), split = (n) => n.split(".");
        const bredOf = (v) => [...bredDials(v), v.breed.level[0]], full = (v, set) => { const mine = part(v, set); return Object.fromEntries(v.dials.map((d) => [d.name, mine[d.name] ?? desks.get(v.voice).get(d.name)])); };
        const whole = () => join((v) => bredOf(v).map((n) => [n, desks.get(v.voice).get(n)]));
        const setAll = (all, words) => {
            p.edit(`${words[0].toLowerCase()} of ${kit.title}`, () => { for (const [k, x] of Object.entries(all)) { const [name, n] = split(k), v = voices.find((y) => y.voice === name), own = (piece.defaults[v.def] || {})[n], c = p.controlsOf(v.def); if (own !== undefined && Math.abs(x - own) < 1e-6) delete c[n]; else c[n] = x; } for (const v of voices) p.tidyControls(v.def); });
            for (const [k, x] of Object.entries(all)) { const [name, n] = split(k); p.live(voices.find((y) => y.voice === name).def, n, x); }
            this.say(...words);
        };
        const hearAll = async (sets) => {
            const jobs = sets.flatMap((s) => voices.map((v) => ({def: v.def, set: full(v, s), takes: v.breed.takes || 1}))), k = (j) => `${j.def}|0|${JSON.stringify(j.set)}`, need = jobs.filter((j) => !heard.has(k(j)));
            const got = await this.played(need.map((j) => ({def: j.def, args: j.set, takes: j.takes})), 0.8, 40);
            if (!got) return null;
            need.forEach((j, i) => { if (got[i]) heard.set(k(j), got[i]); });
            return sets.map((_, i) => voices.map((_, n) => heard.get(k(jobs[i * voices.length + n])) || null));
        };
        const all = (set) => voices.map((v) => heard.get(`${v.def}|0|${JSON.stringify(full(v, set))}`));
        return breedBox(card, `${kit.key}*`, p, {get: (n) => { const [v, d] = split(n); return desks.get(v).get(d); }, setAll, say: (a, b) => this.say(a, b)}, null, {
            draw: () => this.refresh(), alone: true, now: whole(),
            picture: (set, from) => kitPicture(all(set), from && all(from)),
            words: (set, from) => { const b = all(from), list = all(set).map((as, i) => [voices[i], (changes(as, b[i])[0] || ["", 0])]).filter(([, x]) => x[1] >= 1).sort((x, y) => y[1][1] - x[1][1]); return list.length ? list.slice(0, 3).map(([v, x]) => `${v.code || v.title} ${x[0]}`) : ["nearly the same"]; },
            hear: () => this.beat(kit, voices),
            breed: async (now, mind) => {
                const opts = {stray: mind.stray, locked: mind.locked, n: 6}, sets = mind.mate ? children(card, now, mind.mate.set, opts) : relatives(card, now, opts);
                if (!sets.length) return [];
                const all = await hearAll([now, ...sets]); this.unheard = !all;
                if (!all) return sets;
                const base = all.shift();
                // Each drum as loud as the parent's; one that came out dumb is the parent's.
                return sets.map((set, i) => {
                    const kid = {...set};
                    voices.forEach((v, n) => {
                        const as = all[i][n], from = base[n], mine = part(v, set);
                        if (!as || as.silent) { if (from && !from.silent) Object.assign(kid, Object.fromEntries(bredOf(v).map((d) => [key(v, d), now[key(v, d)]]))); return; }
                        if (!from || from.silent) return;
                        const even = levelled(v, mine, from.loud - as.loud);
                        kid[key(v, v.breed.level[0])] = even.set[v.breed.level[0]];
                        this.recall(v.def, 0, full(v, kid), {...as, loud: as.loud + even.done, frames: as.frames.map((f) => f.map((x) => x * 10 ** (even.done / 10)))});
                    });
                    return kid;
                });
            },
            mates: (e, mind) => this.findMate(e, mind, kit.title, this.kitGroups(kit, (k) => join((v) => { const base = this.valuesOf(v.def, v), set = k.set[v.voice] || {}; return bredOf(v).map((n) => [n, set[n] ?? base[n]]); }))),
            note: () => this.unheard ? "The engine could not play them, so their loudness is unchecked" : "",
        });
    }
    // The kit heard, where the track is not playing: the open section's first bar, or one drum after another.
    beat(kit, voices) {
        const p = this.ctx.panel, engine = this.ctx.engine; if (engine.playing) return;
        const beat = p.piece().beat, notes = voices.flatMap((v) => p.steps.notes(v.def, v.stem)).filter((n) => n[0] < 4);
        const list = notes.length ? notes.map((n) => [n, n[0] * beat]) : voices.map((v, i) => [[0, v.def, v.stem, {amp: 1}, null, null], i * 0.22]);
        for (const [n, at] of list) engine.audition(n, at);
    }
}
