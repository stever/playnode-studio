// changes.js — what a studio version has changed from the track it is laid over: a list, each with a way to put it
// back. For a track opened with its own sounds, where a mute or a turned dial left behind is easily missed.
const say = (v) => typeof v === "number" ? String(Math.round(v * 100) / 100) : String(v);
import {tidyCurves} from "./fx.js";
import {returnName, nameReturn, channelName, nameChannel, nameOf, Name} from "./fx.js";
import {RETURNS, setReturn} from "./returns.js";
import {setTiming, swingText} from "./timing.js";
import {tuningText} from "./tuning.js";

const STRIP = {level: "level", duck: "duck", lp: "low-pass"};

// [{text, back(studio)}], each `back` taking that change out of a studio.json.
export function changesOf(piece, studio) {
    const called = (k) => k in RETURNS ? returnName(studio, k) : STRIP[k] || k, name = (stem) => channelName(studio, stem);
    const out = [];
    const drop = (part, key, control) => (s) => {
        delete s[part][key][control];
        if (!Object.keys(s[part][key]).length) delete s[part][key];
        if (!Object.keys(s[part]).length) delete s[part];
    };
    // (The sounds of a machine with a panel are turned on and off there: paneldunt.js.)
    const kit = piece.kitStems || new Set();
    for (const stem of (studio.removed || []).filter((x) => !kit.has(x))) out.push({text: `${name(stem)} is deleted`,
        back: (s) => { s.removed = s.removed.filter((x) => x !== stem); if (!s.removed.length) delete s.removed; }});
    for (const [stem, m] of Object.entries(studio.mix || {})) for (const [k, v] of Object.entries(m)) {
        const strip = piece.strips.find((x) => x && x.stem === stem);
        const own = strip && strip.args[k];
        out.push({text: k === "mute" ? `${name(stem)} is muted` : `${name(stem)}: ${called(k)} ${say(v)}` + (own !== undefined ? ` (was ${say(own)})` : ""), back: drop("mix", stem, k)});
    }
    (Array.isArray(studio.rows) ? studio.rows : []).forEach((r, i) => {
        if (r && typeof r.level === "number" && r.level !== 1) out.push({text: `Group ${r.name}: level ${say(r.level)}`, back: (s) => { delete s.rows[i].level; }});
        for (const k of ["echo", "verb"]) if (r && typeof r[k] === "number" && r[k]) out.push({text: `Group ${r.name}: ${called(k)} ${say(r[k])}`, back: (s) => { delete s.rows[i][k]; }});
    });
    // (The mods of a machine with a panel, which a kit sets all at once, are one line for each sound.)
    const mods = piece.kitMods || {}, modded = Object.entries(studio.controls || {}).map(([def, c]) => [def, Object.keys(c).filter((k) => mods[def] && mods[def].has(k))]).filter(([, ks]) => ks.length);
    for (const [def, ks] of modded) out.push({text: `${def}: its kit or mods (${ks.length} settings)`, back: (s) => { for (const k of ks) drop("controls", def, k)(s); }});
    for (const [def, c] of Object.entries(studio.controls || {})) for (const [k, v] of Object.entries(c)) {
        if (mods[def] && mods[def].has(k)) continue;
        const title = (piece.ui[def] || {}).title;
        out.push({text: `${title && title !== def ? `${title} (${def})` : def}: ${k} set to ${say(v)} on every note`, back: drop("controls", def, k)});
    }
    for (const [k, v] of Object.entries(studio.desk || {})) out.push({text: `Desk: ${k} ${say(v)}`,
        back: (s) => { delete s.desk[k]; if (!Object.keys(s.desk).length) delete s.desk; }});
    for (const [which, dials] of Object.entries(studio.returns || {})) for (const [k, v] of Object.entries(dials)) {
        const d = RETURNS[which].dials[k];
        out.push({text: `${returnName(studio, which)}: ${d ? d.label.toLowerCase() : k} ${d && d.format ? d.format(v) : say(v)}`, back: (s) => setReturn(s, which, k)});
    }
    for (const which of Object.keys(RETURNS)) if (((studio.returnTracks || {})[which] || {}).name) out.push({text: `The return ${RETURNS[which].title} is called ${returnName(studio, which)}`, back: (s) => nameReturn(s, which)});
    for (const [stem, called] of Object.entries(studio.names || {})) out.push({text: `The channel ${stem} is called ${called}`, back: (s) => nameChannel(s, stem)});
    for (const [def, r] of Object.entries(studio.riffs || {})) out.push({text: `${def}: a sequence of ${r.steps.length} steps${r.on ? "" : " (off)"}`, back: (s) => { delete s.riffs[def]; if (!Object.keys(s.riffs).length) delete s.riffs; }});
    if (studio.master) out.push({text: `Master: level ${say(studio.master.level)}`, back: (s) => { delete s.master; }});
    if (studio.tuning) out.push({text: `Tuning: ${tuningText(studio.tuning)}`, back: (s) => { delete s.tuning; }});
    const timing = studio.timing || {};
    if (timing.swing) out.push({text: `Swing ${swingText(timing.swing)}`, back: (s) => setTiming(s, null, "swing")});
    for (const [stem, t] of Object.entries(timing.channels || {})) {
        if (t.swing !== undefined) out.push({text: `${name(stem)}: swing of its own, ${swingText(t.swing)}`, back: (s) => setTiming(s, stem, "swing")});
        if (t.late) out.push({text: `${name(stem)}: ${Math.abs(Math.round(t.late))} ms ${t.late < 0 ? "early" : "late"}`, back: (s) => setTiming(s, stem, "late")});
    }
    const secs = studio.sections;
    if (secs) {
        const inOrder = secs.length === piece.sections.length && secs.every((e, i) => e.from === i);
        if (!inOrder) out.push({text: "Sections moved, copied, added or taken out (putting this back restores every section, with its notes)", back: (s) => { delete s.sections; }});
        secs.forEach((e, i) => {
            const own = piece.sections[e.from];
            if (!own) return;
            const what = [];
            if (e.notes) what.push("notes edited");
            if (e.clips && e.clips.length) what.push("clips made or repeated");
            if (e.auto && Object.keys(e.auto).length) what.push("automation");
            if (e.lilt) what.push(`a ${e.lilt.kind}'s lilt`);
            if (e.name !== undefined && e.name !== own.name) what.push(`renamed from “${own.name}”`);
            if (e.bars !== undefined && e.bars !== own.bars) what.push(`${e.bars} bars (was ${own.bars})`);
            if (e.off) what.push("off");
            if (what.length) out.push({text: `Section ${i + 1}, ${e.name ?? own.name}: ${what.join(", ")}`, back: (s) => { s.sections[i] = {from: e.from, ...(e.id ? {id: e.id} : {})}; }});
        });
    }
    for (const [stem, list] of Object.entries(studio.effects || {})) for (const d of list) out.push({text: `${stem.startsWith("(") ? Name(nameOf(studio, stem)) : name(stem)}: ${{eq: "an EQ", comp: "a compressor", echo: "The Threap", hall: "The Kirk"}[d.type] || d.type}${d.key ? ` listening to ${name(d.key)}` : ""}${d.off ? " (off)" : ""}`,
        back: (s) => { s.effects[stem] = s.effects[stem].filter((x) => x.id !== d.id); if (!s.effects[stem].length) delete s.effects[stem]; if (!Object.keys(s.effects).length) delete s.effects; tidyCurves(s); }});
    return out;
}

export class Changes {
    constructor(box, ctx) {
        this.box = box;
        this.ctx = ctx; // {piece(), studio(), edit(label, fn)}
        box.addEventListener("click", (e) => { if (e.target === box) this.hide(); });
        box.addEventListener("keydown", (e) => { if (e.key === "Escape") this.hide(); });
    }
    hide() { this.box.hidden = true; }
    show() {
        const list = changesOf(this.ctx.piece(), this.ctx.studio());
        this.box.innerHTML = `<div class="dialog-box changes-box"><div class="c-title"></div><div class="c-list"></div>
            <div class="dialog-buttons"><button class="c-all danger">Put everything back</button><button class="c-close primary">Close</button></div></div>`;
        this.box.querySelector(".c-title").textContent = list.length ? "Changed from the original track:" : "Nothing is changed: this plays as the original track.";
        const el = this.box.querySelector(".c-list");
        for (const c of list) {
            const row = document.createElement("div"), b = document.createElement("button");
            row.className = "c-row";
            row.innerHTML = "<span></span>";
            row.firstChild.textContent = c.text;
            b.textContent = "Put back";
            b.addEventListener("click", () => { this.ctx.edit("Put back: " + c.text, c.back); this.show(); });
            row.appendChild(b);
            el.appendChild(row);
        }
        const all = this.box.querySelector(".c-all"), close = this.box.querySelector(".c-close");
        all.disabled = !list.length;
        all.title = "Undo brings the changes back";
        all.addEventListener("click", () => {
            this.ctx.edit("Put everything back", (s) => { const kit = this.ctx.piece().kitStems || new Set(), off = (s.removed || []).filter((x) => kit.has(x)); for (const k of ["removed", "mix", "controls", "desk", "returns", "returnTracks", "names", "master", "timing", "sections", "patches", "sounds", "effects", "presets", "riffs"]) delete s[k]; for (const r of s.rows || []) if (r && typeof r === "object") for (const k of ["level", "echo", "verb"]) delete r[k]; if (off.length) s.removed = off; });
            this.show();
        });
        close.addEventListener("click", () => this.hide());
        this.box.hidden = false;
        close.focus();
    }
}
