// panelgirn.js — the Girn's panel in the Instrument tab, for an instrument whose card says "face": "girn".
// The dials, presets and parts behind it are face.js's, which the Haar's panel shares; its sequencer is riff.js's.
import {SYNCED_NAMES, syncedAt, clockAt} from "./arp.js";
import {el, icon, PULSE, SAW, TRI, UP, GATE, deskOf} from "./face.js";
import {showMenu} from "./menu.js";
import {riffOf, putRiff, drawRiff} from "./riff.js";

// The colours its case comes in. Kept in studio.json's "looks", by the sound's name; it changes nothing that is heard. The first is
// the default.
const CASES = [["blue", "Blue", "#4b7696"], ["grey", "Grey", "#6a675a"], ["red", "Red", "#a8383a"], ["black", "Black", "#323231"], ["moss", "Moss", "#47694c"], ["plum", "Plum", "#6e4873"]];
const NARROW = "M2,10V2H7V10H20V2";

export function drawGirn(face, def, ctx, change) {
    const desk = deskOf(face, def, ctx), {dial, get, set, setAll, slide, turn, flick, rotary, key, push, semis, part, pair, side} = desk, frames = [];

    // ---- the sound, from left to right as it goes ----
    const beat = el("i", {className: "pn-beat", title: "The LFO, coming round (8 times a second at most here)"});
    beat.style.animationDuration = `${1 / Math.min(8, clockAt(get("rate")))}s`;
    const pace = (x) => get("arp") > 0.5 && get("arpSync") > 0.5 ? SYNCED_NAMES[syncedAt(x)] : `${clockAt(x).toFixed(x < 4 ? 2 : 1)} Hz`;
    // The line on a cap: green for what makes the sound, orange for what shapes it, yellow for a switch.
    const green = {mark: "green"}, rate = slide("rate", "RATE", {long: "LFO rate", format: pace, ...green}); rate.querySelector("label").append(beat);
    const lfo = part("MODULATOR", "lfo", rate, rotary("lfoWave", "WAVE FORM", [[0, "", TRI], [1, "", PULSE], [2, "RND"], [3, "NOISE"]], "LFO wave"));
    const vco = part("VCO", "vco", slide("vib", "MOD", {long: "VCO mod"}), rotary("range", "RANGE", [[0, "16′"], [1, "8′"], [2, "4′"], [3, "2′"]]),
        pair(slide("pw", "WIDTH", {long: "Pulse width"}), flick("pwmMode", icon(PULSE), [[0, "LFO", TRI], [1, "MAN"], [2, "ENV", UP]], {long: "Pulse width by"})));
    const mixer = part("SOURCE MIXER", "mixer", slide("pulse", icon(PULSE), {long: "Pulse", ...green}), slide("saw", icon(SAW), {long: "Saw", ...green}),
        pair(slide("sub", "SUB", {long: "Sub oscillator", ...green}), flick("subMode", "", [[0, "1 OCT", PULSE], [1, "2 OCT", PULSE], [2, "2 OCT", NARROW]], {long: "Sub oscillator"})), slide("noise", "NOISE", {long: "Noise", ...green}));
    const vcf = part("VCF", "vcf", slide("cutoff", "FREQ", {long: "VCF frequency"}), slide("res", "RES", {long: "VCF resonance"}), slide("env", "ENV", {long: "VCF envelope"}), slide("mod", "MOD", {long: "VCF mod"}), slide("kybd", "KYBD", {long: "VCF keyboard"}));
    const vca = part("VCA", "vca", flick("vcaGate", "", [[0, "ENV", UP], [1, "GATE", GATE]], {long: "VCA by"}));
    const env = part("ENV", "env", flick("gateMode", "", [[0, "GATE + TRIG"], [1, "GATE"], [2, "LFO"]], {long: "Envelope from"}), slide("attack", "A", {long: "Attack"}), slide("decay", "D", {long: "Decay"}), slide("sus", "S", {long: "Sustain"}), slide("rel", "R", {long: "Release"}));

    // ---- what is played: the pitch, the arpeggio, the sequencer ----
    const cents = (x) => `${x > 0 ? "+" : ""}${Math.round(x * 50)} ct`;
    const pitch = part("CONTROLS", "pitch", el("div", {className: "pn-row"}, turn("tune", "TUNE", {long: "Tune", format: cents}), turn("volume", "VOLUME", {long: "Volume"}), turn("porta", "PORTAMENTO", {long: "Portamento time"})),
        el("div", {className: "pn-row"}, flick("transpose", "TRANSPOSE", [[-1, "L"], [0, "M"], [1, "H"]], {long: "Transpose", cls: "across"}), semis("keyShift", "KEY", "Key transpose"), flick("portaMode", "", [[0, "OFF"], [1, "AUTO"], [2, "ON"]], {long: "Portamento", cls: "across"})));
    const on = get("arp") > 0.5, mode = Math.round(get("arpMode")), rest = (s) => { const r = riffOf(s, def); if (r && r.on) putRiff(s, def, {...r, on: false}); };
    const way = (m, name) => push(on && mode === m, name, `${dial.arp.hint}: ${name.toLowerCase()}. Press it again to turn it off`, () => { const off = on && mode === m; setAll(off ? {arp: 0} : {arp: 1, arpMode: m}, "Arpeggio", off ? null : rest); }, `arp${m}`);
    const synced = get("arpSync") > 0.5;
    const arp = part("ARPEGGIO", "arp", el("div", {className: "pn-row"}, way(2, "DOWN"), way(1, "U & D"), way(0, "UP")), push(synced, "SYNC", dial.arpSync.hint, () => set("arpSync", synced ? 0 : 1, "Arpeggio sync"), "arpSync"));

    const now = (ctx.studio().looks || {})[def] || CASES[0][0];
    const paint = (id) => ctx.edit(`${id} case of ${def}`, () => {
        const s = ctx.studio(), looks = {...s.looks}; // The first is what it has with nothing kept.
        if (id === CASES[0][0]) delete looks[def]; else looks[def] = id;
        if (Object.keys(looks).length) s.looks = looks; else delete s.looks;
    });
    const cases = key(false, "CASE COLOUR", "Choose the colour of the case", (e, b) => {
        const r = b.getBoundingClientRect();
        showMenu({preventDefault() {}, stopPropagation() {}, clientX: r.left, clientY: r.bottom + 4}, CASES.map(([id, label, colour]) => ({label, colour, on: id === now, run: () => { if (id !== now) paint(id); }})));
    }, null, "wide case");
    cases.setAttribute("aria-haspopup", "menu");

    const box = el("section", {className: `face-panel girn ${now}`, ariaLabel: `${face.short}: its panel`}, side("The Girn", "Bass and lead synth", () => face.patches, change, el("div", {className: "pn-row"}, cases)),
        el("div", {className: "pn-main"}, el("div", {className: "pn-line"}, lfo, vco, mixer, vcf, vca, env), el("div", {className: "pn-line"}, pitch, arp, drawRiff(def, ctx, desk, (fn) => frames.push(fn)))));
    box.style.setProperty("--a", (CASES.find((c) => c[0] === now) || CASES[0])[2]);
    box.frame = () => { for (const fn of frames) fn(); };
    return box;
}
