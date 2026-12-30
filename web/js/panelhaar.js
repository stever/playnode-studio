// panelhaar.js — the Haar's panel in the Instrument tab, for an instrument whose card says "face": "haar".
// The dials, presets and parts behind it are face.js's, which the Girn's panel shares.
import {SYNCED_NAMES, syncedAt, hzAt} from "./arp.js";
import {el, icon, PULSE, SAW, TRI, UP, DOWN, GATE, deskOf} from "./face.js";

// The panel. `ctx` is what face.js asks for; `change` opens the finder of other sounds, given the button.
export function drawHaar(face, def, ctx, change) {
    const {dial, get, set, usePatch, slide, turn, flick, key, push, onOff, semis, part, pair, side, patch} = deskOf(face, def, ctx);

    // ---- the sound, from left to right as it goes ----
    const lfo = part("LFO", "lfo", slide("rate", "RATE", {long: "LFO rate"}), slide("delay", "DELAY", {long: "LFO delay"}),
        el("div", {className: "pn-stack"}, flick("lfoMan", "TRIG", [[0, "AUTO"], [1, "MAN"]], {long: "LFO trigger"}), push(get("lfoOn") > 0.5, "", `${dial.lfoOn.hint}. It stays down until pressed again`, () => set("lfoOn", get("lfoOn") > 0.5 ? 0 : 1, "LFO trig"), "lfoOn", "cream")));
    lfo.querySelector('[data-dial="lfoOn"]').setAttribute("aria-label", "LFO trig");
    const dco = part("DCO", "dco", slide("dcoLfo", "LFO", {long: "DCO LFO"}), pair(slide("pwm", "PWM", {long: "Pulse width"}), flick("pwmMode", "", [[0, "LFO", TRI], [1, "MAN"], [2, "ENV", UP]], {long: "Pulse width by"})),
        el("div", {className: "pn-keys"}, onOff("pulse", icon(PULSE), "Pulse", "cream"), onOff("saw", icon(SAW), "Saw", "yellow"), onOff("subOn", "SUB", "Sub oscillator", "orange")), slide("sub", "SUB", {long: "Sub oscillator level"}), slide("noise", "NOISE", {long: "Noise"}));
    const hpf = part("HPF", "hpf", slide("hpf", "FREQ", {long: "High-pass", step: 1, lines: 3, marks: ["3", "", "0"], format: (x) => ["Off", "250", "555", "1170"][Math.round(x)]}));
    const vcf = part("VCF", "vcf", slide("cutoff", "FREQ", {long: "VCF frequency"}), slide("res", "RES", {long: "VCF resonance"}), pair(flick("envInvert", "", [[0, "", UP], [1, "", DOWN]], {long: "VCF envelope, upright or upside down"}), slide("env", "ENV", {long: "VCF envelope"})),
        slide("mod", "LFO", {long: "VCF LFO"}), slide("kybd", "KYBD", {long: "VCF keyboard"}));
    const vca = part("VCA", "vca", flick("vcaGate", "", [[0, "ENV", UP], [1, "GATE", GATE]], {long: "VCA by"}), slide("vca", "LEVEL", {long: "Level", marks: ["+", "0", "−"], format: (x) => (x > 0 ? "+" : "") + x.toFixed(1)}));
    const env = part("ENV", "env", slide("attack", "A", {long: "Attack"}), slide("decay", "D", {long: "Decay"}), slide("sus", "S", {long: "Sustain"}), slide("rel", "R", {long: "Release"}));

    // ---- what is played, and the chorus it goes out through ----
    const pitch = part("TRANSPOSE", "blue pitch", turn("tune", "TUNE", {long: "Tune", format: (x) => `${x > 0 ? "+" : ""}${Math.round(x * 100)} ct`}), flick("oct", "OCTAVE", [[1, "UP"], [0, "NORMAL"], [-1, "DOWN"]], {long: "Octave"}), semis("transpose", "KEY", "Key transpose"));
    const pace = (x) => get("arpSync") > 0.5 ? SYNCED_NAMES[syncedAt(x)] : `${hzAt(x).toFixed(1)} Hz`;
    const arp = part("ARPEGGIO", "blue arp", onOff("arp", "ON/OFF", "Arpeggio", "orange"), onOff("arpSync", "SYNC", "Arpeggio sync", "cream"),
        flick("arpMode", "MODE", [[0, "UP"], [1, "U & D"], [2, "DOWN"]], {long: "Arpeggio mode"}), flick("arpRange", "RANGE", [[3, "3"], [2, "2"], [1, "1"]], {long: "Arpeggio range"}), slide("arpRate", "RATE", {long: "Arpeggio rate", format: pace}));
    // Off lets both go; I and II are each pressed on or off, and both together are the third chorus.
    const ch = Math.round(get("chorus"));
    const chorus = part("CHORUS", "chorus", el("div", {className: "pn-keys"}, ...[["cream", 0, "OFF"], ["yellow", 1, "I"], ["orange", 2, "II"]].map(([c, bit, name]) => push(bit ? ch & bit : ch === 0, name, bit ? `Chorus ${name}, on or off. I and II together are a third, a fast shiver` : "No chorus", () => set("chorus", bit ? ch ^ bit : 0, "Chorus"), `chorus${bit}`, c))));

    // ---- the memory: eight banks of eight presets, and pages of those where there are more ----
    const group = patch.group ? patch.group.patches : face.patches, pageOf = (p) => p.n.slice(0, -2), bankOf = (p) => p.n.at(-2), pages = [...new Set(group.map(pageOf))], page = pageOf(patch);
    const find = (pg, b, k) => group.find((p) => p.n === pg + b + k), inBank = (pg, b) => group.filter((p) => pageOf(p) === pg && bankOf(p) === b);
    const press = (pg, b) => { const here = inBank(pg, b); usePatch(find(pg, b, patch.n.at(-1)) || here[here.length - 1] || group.find((p) => pageOf(p) === pg)); };
    const cell = (text, on, title, run) => { const b = key(on, text, title, run || (() => {})); b.disabled = !run; return b; };
    const memory = part("MEMORY", "blue memory", el("div", {className: "pn-digits", title: "Bank and preset number", textContent: `${patch.n.at(-2)}.${patch.n.at(-1)}`}), el("div", {className: "pn-cells"},
        pages.length > 1 && el("div", {className: "pn-row"}, el("label", {textContent: "PAGE"}), ...pages.map((pg) => cell(pg, pg === page, `Banks ${pg}: presets ${pg}11 to ${pg}88 of ${patch.group.title}`, () => press(pg, bankOf(patch))))),
        el("div", {className: "pn-row banks"}, el("label", {textContent: "BANK"}), ...[..."12345678"].map((b) => { const here = inBank(page, b); return cell(b, b === bankOf(patch), here.length ? `Bank ${page}${b}: ${here.map((p) => p.name).join(", ")}` : "Empty", here.length && (() => press(page, b))); })),
        el("div", {className: "pn-row"}, el("label", {textContent: "PATCH"}), ...[..."12345678"].map((k) => { const p = find(page, bankOf(patch), k); return cell(k, p === patch, p ? `${p.n} ${p.name}` : "Empty", p && (() => usePatch(p))); }))));

    return el("section", {className: "face-panel haar", ariaLabel: `${face.short}: its panel`}, side("The Haar", "Poly synth with chorus", () => group, change),
        el("div", {className: "pn-main"}, el("div", {className: "pn-line"}, lfo, dco, hpf, vcf, vca, env), el("div", {className: "pn-line"}, pitch, arp, chorus, memory)));
}
