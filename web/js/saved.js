// saved.js — presets that have been saved, to use in any track: an instrument's sound, a whole kit, a row of effects. They are
// kept in presets/saved.json by the studio's server, one list; this holds what goes into one and what comes out, and the menu of them
// ("Presets" above the Instrument and Effects tabs). Those of an instrument with a panel are also a group in its own finder (presets.js).
// The ones an instrument came with are in that menu too, and can be taken out of it (the list's "removed") and brought back.
//   {"id", "kind": "sound" | "kit" | "chain", "of": the instrument, "ofTitle", "name", "set" | "parts" | "list"}
import {showMenu} from "./menu.js";
import {riffOf, putRiff} from "./riff.js";
import {tidyCurves, chainOf} from "./fx.js";
import {patchNow} from "./face.js";
import {PLAIN, kitNow, useKit} from "./paneldunt.js";

const copy = (x) => JSON.parse(JSON.stringify(x)), near = (a, b) => Math.abs(a - b) < 1e-6;
const plain = (title) => title.replace(/^The /, ""); // "Save this Dunt"
const tidy = (v) => Math.round(v * 1e6) / 1e6;

// Which instrument a sound of this track is: {of, title, def, base, kit: {of, title, suffix, voices}}. `face` is its panel's card. A second one of an
// instrument has a number after its name, which is left out, so that a preset fits either.
export function soundOf(def, piece, catalogue, face, studio) {
    if (face) return {of: face.id, title: face.short || face.title, def};
    const from = (studio.sounds || []).find((s) => s.name === def && s.id && s.voice);
    if (from) return {of: `${from.id}/${from.voice}`, title: def, def};
    for (const m of catalogue || []) for (const v of m.voices) {
        const suffix = def.slice(v.def.length);
        if (!def.startsWith(v.def) || !/^\d*$/.test(suffix)) continue;
        const kit = m.voices.length > 1 && {of: m.id, title: plain(m.title), suffix, voices: m.voices.map((x) => x.def).filter((d) => piece.defaults[d + suffix])};
        return {of: `${m.id}/${v.def}`, title: kit ? `${plain(m.title)}: ${v.title || v.def}` : plain(m.title), def, base: v.def, kit};
    }
    return {of: `def:${def}`, title: (piece.ui[def] || {}).title || def, def};
}
// A sound's dials as they are now, all of them, so that it is the same where another track's own settings differ.
export function dialsNow(def, names, piece, studio) {
    const own = piece.defaults[def] || {}, set = (studio.controls || {})[def] || {}, out = {};
    for (const n of new Set([...names, ...Object.keys(set)])) if (own[n] !== undefined || set[n] !== undefined) out[n] = tidy(set[n] ?? own[n]);
    return out;
}
// Puts such a set on a sound; what this one has no dial for is left out. The dials that changed: [[name, value]].
export function putDials(def, set, piece, studio) {
    const own = piece.defaults[def] || {}, was = {...((studio.controls || {})[def] || {})}, now = {};
    for (const [n, v] of Object.entries(set)) if (own[n] !== undefined && !near(v, own[n])) now[n] = v;
    const all = studio.controls || (studio.controls = {});
    if (Object.keys(now).length) all[def] = now; else delete all[def];
    if (!Object.keys(all).length) delete studio.controls;
    return [...new Set([...Object.keys(was), ...Object.keys(set)])].filter((n) => own[n] !== undefined && !near(was[n] ?? own[n], now[n] ?? own[n])).map((n) => [n, now[n] ?? own[n]]);
}
// A row of effects without what is only this track's: their ids, and the channels they listen to, but for the kick, which any track has.
export const chainOut = (list, kick) => list.map(({type, set, off, key}) => ({type, ...(set ? {set: copy(set)} : {}), ...(off ? {off} : {}), ...(key ? {key: key === kick ? "(kick)" : key} : {})}));
export const chainIn = (list, spec, kick, channels) => list.filter((d) => spec[d.type]).map(({key, ...d}) => {
    const to = key === "(kick)" ? kick : channels.includes(key) ? key : null;
    return {...copy(d), id: "f" + Math.random().toString(36).slice(2, 8), ...(to ? {key: to} : {})};
});
// The presets of an instrument with a panel: those it came with, less the ones taken out, and the saved ones as a group. It always has one.
export function groupSaved(card, list, removed) {
    if (!card.own) return;
    const mine = list.filter((p) => p.kind === "sound" && p.of === card.id);
    let left = card.own.patches.filter((p) => !removed.includes(`${card.id}/${p.id}`)); if (!left.length && !mine.length) left = card.own.patches.slice(0, 1);
    card.patches = left; card.groups = left.length ? [{...card.own, patches: left}] : []; for (const g of card.groups) for (const p of left) p.group = g;
    if (!mine.length) return;
    const group = {id: "saved", title: "Saved by you", patches: []}, banks = card.face === "haar";
    group.patches = mine.map((p, i) => ({n: banks ? `${mine.length > 64 ? "ABCDEFGH"[Math.floor(i / 64)] : ""}${((i % 64) >> 3) + 1}${(i & 7) + 1}` : String(i + 1).padStart(3, "0"), name: p.name, set: p.set, riff: p.riff, about: "Saved by you", brief: "Saved by you", id: `saved/${p.id}`, group}));
    card.groups.push(group); card.patches = card.patches.concat(group.patches);
}

// `ctx`: {api, ask, say(text), piece(), studio(), catalogue(), where() "device" or "effects", sounds() [{def, face, names}], kit() a machine whose panel is
//   shown, or null, effects, edit(label, fn), live(def, dial, value), again(), drawn()}.
export class Saved {
    constructor(ctx) { this.ctx = ctx; this.list = []; this.removed = []; this.problem = null; }
    async load() {
        try { this.take(await this.ctx.api("/api/presets")); this.problem = null; }
        catch (e) { this.problem = /not found/i.test(e.message) ? "The studio cannot keep presets." : e.message; }
        this.regroup();
    }
    take({list, removed}) { this.list = list; this.removed = removed || []; }
    regroup() {
        for (const m of this.ctx.catalogue() || []) {
            if (m.face) groupSaved(m, this.list, this.removed);
            else if (m.kits) { m.allKits ||= m.kits; m.kits = m.allKits.filter((k) => !this.removed.includes(`${m.id}/${k.name}`)); }
        }
    }
    async save(kind, of, ofTitle, suggest, what) {
        const name = ((await this.ctx.ask(`Name of this preset, for ${ofTitle}:`, {input: suggest, ok: "Save"})) || "").trim().slice(0, 80);
        if (!name) return;
        const old = this.list.find((p) => p.kind === kind && p.of === of && p.name.toLowerCase() === name.toLowerCase());
        if (old && !await this.ctx.ask(`There is already one called “${old.name}”. Put this in its place? Undo does not bring the old one back.`, {ok: "Replace it", no: "Keep the old one"})) return;
        const p = {id: old ? old.id : "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), kind, of, ofTitle, name, ...what};
        await this.send({save: p}, `Saved “${name}”. It is under Presets in every track.`);
    }
    async send(body, text) {
        try { this.take(await this.ctx.api("/api/presets", body)); this.regroup(); this.ctx.drawn(); this.ctx.say(text); }
        catch (e) { this.ctx.say(/not found|no such track/i.test(e.message) ? "The studio cannot keep presets." : e.message); }
    }
    async drop(p) { if (await this.ctx.ask(`Delete the preset “${p.name}”? The tracks that use it keep their sound. Undo does not bring it back.`, {ok: "Delete it", no: "Keep it"})) await this.send({delete: p.id}, `Deleted “${p.name}”.`); }

    async leave(key, name, title) { if (await this.ctx.ask(`Take out the preset “${name}”? The tracks that use it keep their sound. It came with ${title}, so Presets can bring it back.`, {ok: "Take it out", no: "Keep it"})) await this.send({remove: key}, `Took out “${name}”. Presets can bring it back.`); }

    useSounds(p, pairs) { // pairs: [[def, set]]
        const {ctx} = this; let moved = [];
        ctx.edit(`Preset ${p.name}`, (s) => {
            for (const [def, set] of pairs) {
                moved.push(...putDials(def, set, ctx.piece(), s).map((x) => [def, ...x]));
                if (p.kind === "sound" && p.riff) putRiff(s, def, p.riff);
                if (p.kind === "sound" && s.presets) { delete s.presets[def]; if (!Object.keys(s.presets).length) delete s.presets; }
                if (p.kind === "sound" && ctx.sounds().some((x) => x.def === def && x.face)) (s.presets || (s.presets = {}))[def] = p.own ? p.id : `saved/${p.id}`;
            }
        });
        for (const x of moved) ctx.live(...x);
        ctx.again();
    }
    useChain(p, stem) {
        const fx = this.ctx.effects;
        fx.edit(`Effects ${p.name} on ${fx.name(stem)}`, (s) => {
            const list = chainIn(p.list, fx.ctx.spec(), fx.kick(stem), fx.keys(stem)), all = s.effects || (s.effects = {});
            if (list.length) all[stem] = list; else delete all[stem];
            tidyCurves(s);
        });
        fx.draw();
    }

    items(at) {
        const {ctx} = this, gone = [], back = new Map(), out = [];
        // `gone`: what "Delete a preset" lists. `back`: the instruments with some taken out, id -> title.
        const offer = (list, use, on) => { for (const p of list) { gone.push({label: p.name, key: "Saved by you", danger: true, run: () => this.drop(p)}); out.push({label: p.name, key: ctx.where() === "effects" ? "" : "Saved by you", on: !!on && on(p), run: () => use(p)}); } }, of = (kind, key) => this.list.filter((p) => p.kind === kind && p.of === key).sort((a, b) => a.name.localeCompare(b.name));
        if (this.problem) return [{label: this.problem, off: true, run() {}}];
        if (ctx.where() === "effects") {
            const fx = ctx.effects, stem = fx.stem, list = chainOf(ctx.studio(), stem);
            if (!fx.ctx.spec()) return [];
            out.push({label: `Save these effects…`, off: !list.length, run: () => this.save("chain", "effects", "a row of effects", `${fx.name(stem)} effects`, {list: chainOut(list, fx.kick(stem))})}, null);
            offer(of("chain", "effects"), (p) => this.useChain(p, stem));
        } else {
            const kits = new Map();
            for (const s of ctx.sounds()) {
                const w = soundOf(s.def, ctx.piece(), ctx.catalogue(), s.face, ctx.studio());
                if (w.kit) kits.set(w.kit.of + w.kit.suffix, w.kit);
                if (s.kitOnly) continue;
                out.push({label: `Save this ${w.title}…`, run: () => this.save("sound", w.of, w.title, s.name || w.title, {set: dialsNow(s.def, s.names, ctx.piece(), ctx.studio()), ...(riffOf(ctx.studio(), s.def) ? {riff: copy(riffOf(ctx.studio(), s.def))} : {})})}, null);
                const saved = of("sound", w.of), use = (p) => this.useSounds(p, [[s.def, p.set]]);
                if (s.face) {
                    const card = s.face, own = card.patches.filter((p) => p.group.id === "own"), get = (n) => ((ctx.studio().controls || {})[s.def] || {})[n] ?? (ctx.piece().defaults[s.def] || {})[n];
                    const now = patchNow(card, get, (ctx.studio().presets || {})[s.def]), on = now.changed ? null : now.patch.id;
                    for (const p of own) {
                        out.push({label: p.name, key: p.kind || "", on: p.id === on, run: () => use({name: p.name, kind: "sound", id: p.id, set: p.set, riff: p.riff, own: true})});
                        gone.push({label: p.name, key: card.patches.length > 1 ? p.kind || "" : "The only one", danger: true, off: card.patches.length < 2, run: () => this.leave(`${card.id}/${p.id}`, p.name, card.title)});
                    }
                    if (own.length < card.own.patches.length) back.set(card.id, card.title);
                    if (own.length && saved.length) out.push(null);
                    offer(saved, use, (p) => `saved/${p.id}` === on);
                } else offer(saved, use);
                out.push(null);
            }
            for (const k of kits.values()) {
                out.push({label: `Save the whole ${k.title}…`, run: () => this.save("kit", k.of, `the ${k.title}`, k.title, {parts: Object.fromEntries(k.voices.map((d) => [d, dialsNow(d + k.suffix, ctx.names(d + k.suffix), ctx.piece(), ctx.studio())]))})}, null);
                const kit = ctx.kits().find((x) => x.key === k.of + k.suffix), card = ctx.catalogue().find((m) => m.id === k.of);
                if (kit) {
                    const now = kitNow(kit, ctx.piece(), ctx.studio()), title = (x) => x.name.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
                    for (const x of [PLAIN, ...kit.kits]) out.push({label: title(x), key: "Kit", on: x === now.kit && !now.changed, run: () => { useKit(kit, x, ctx.panel()); ctx.again(); }});
                    for (const x of kit.kits) gone.push({label: title(x), key: "Kit", danger: true, run: () => this.leave(`${k.of}/${x.name}`, title(x), card.title)});
                    if (kit.kits.length < card.allKits.length) back.set(card.id, card.title);
                    if (of("kit", k.of).length) out.push(null);
                }
                offer(of("kit", k.of), (p) => this.useSounds(p, k.voices.filter((d) => p.parts[d]).map((d) => [d + k.suffix, p.parts[d]]))); out.push(null);
            }
        }
        out.push(null);
        if (gone.length) out.push({label: "Delete a preset", key: "▸", run: () => showMenu(at, gone)});
        for (const [id, title] of back) out.push({label: `Bring back the ones ${title} came with`, run: () => this.send({restore: id}, `${title} has all the presets it came with again.`)});
        return out;
    }
    menu(b) {
        const r = b.getBoundingClientRect(), at = {clientX: r.left, clientY: r.bottom + 2, preventDefault() {}, stopPropagation() {}}, items = this.items(at);
        b.blur(); showMenu(at, items.length ? items : [{label: "Choose a channel first", off: true, run() {}}]);
    }
}
