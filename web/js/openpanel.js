// openpanel.js — the panels that open beside the button they came from, one at a time: other sounds, presets, chords, variations.
import {movable, placeAt, resizable} from "./float.js";
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
let open = null;
export function closePanel() { if (open) open(); }

// The octave switcher of the finders: how many octaves the notes are from where they were when the finder opened.
export function octaveSwitch(value, set) {
    const box = el("span", "octaves"), down = el("button", "small", "−"), up = el("button", "small", "+"), said = el("span", "oct-now");
    const show = (v) => { value = v; said.textContent = v > 0 ? `+${v}` : v < 0 ? `−${-v}` : "0"; down.disabled = v <= -4; up.disabled = v >= 4; };
    for (const [b, d, word] of [[down, -1, "down"], [up, 1, "up"]]) {
        b.type = "button"; b.title = `The notes an octave ${word}`; b.setAttribute("aria-label", b.title);
        b.addEventListener("click", () => { show(value + d); set(value); });
    }
    box.append(el("span", "dim", "Octave"), down, said, up);
    box.show = show;
    show(value);
    return box;
}

// A panel beside the button that opened it, one at a time.
export function openPanel(box, anchor, above = false) {
    closePanel();
    // While the pointer or the keys are in it they are the panel's, not the page's.
    box.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Escape") closePanel(); });
    for (const type of ["pointerdown", "wheel", "contextmenu"]) box.addEventListener(type, (e) => e.stopPropagation());
    // A press anywhere outside it closes it, and then does whatever it would have done.
    // (Not a press in a question it has asked, in a menu, or on the keyboard: a sound is tried while it is played.)
    const outside = (e) => { if (!box.contains(e.target) && !(e.target.closest && e.target.closest("#dialog, .dialog-box, .menu, .menu-back, .key-window, .opens-keys"))) closePanel(); };
    open = () => { open = null; box.remove(); window.removeEventListener("resize", resized); window.removeEventListener("pointerdown", outside, true); };
    const resized = () => { const r = box.getBoundingClientRect(); placeAt(box, r.left, r.top); };
    window.addEventListener("resize", resized);
    window.addEventListener("pointerdown", outside, true);
    document.body.append(box);
    // Where it was last dragged to, or else beside the button, kept inside the window: above it where there is no room below.
    const r = anchor.getBoundingClientRect(), beside = () => {
        const w = box.offsetWidth, h = box.offsetHeight;
        box.style.left = Math.max(4, Math.min(r.right + 8, innerWidth - w - 4)) + "px";
        if (above && r.top - h - 6 >= 4) { box.style.left = Math.max(4, Math.min(r.left, innerWidth - w - 4)) + "px"; box.style.top = r.top - h - 6 + "px"; } // Clear of the notes under it.
        else box.style.top = Math.max(4, Math.min(r.top, innerHeight - h - 4)) + "px";
    };
    const kind = ["preset-finder", "sound-finder", "auto-picker", "vary", "chord-panel"].find((c) => box.classList.contains(c)) || "pattern-finder";
    if (kind !== "vary" && kind !== "chord-panel") resizable(box, kind); // Those with a long list.
    movable(box, box.querySelector(".pf-head"), kind, beside);
    // A panel that grows after it is open (a tab with more rows) is moved up, so that none of it is below the window.
    box.fit = () => { const now = box.getBoundingClientRect(); if (now.bottom > innerHeight - 4) box.style.top = Math.max(4, innerHeight - now.height - 4) + "px"; };
}
