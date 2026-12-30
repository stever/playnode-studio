// float.js — a panel over the page that is dragged by its head and opens where it was last left (the finders of
// patterns and sounds, Vary, Chords, the keyboard). Places are kept in this browser, one for each kind of panel.
// The finders are resized by their edges and corners as well, and their sizes kept in the same way.
const KEY = "studio.places", EDGE = 4;
const SIZES = "studio.sizes", LEAST = [340, 280];
const read = (key = KEY) => { try { return JSON.parse(localStorage.getItem(key) || "{}"); } catch (e) { return {}; } };
const write = (kind, at, key = KEY) => { const all = read(key); if (at) all[kind] = at; else delete all[kind]; try { localStorage.setItem(key, JSON.stringify(all)); } catch (e) { /* not kept */ } };

// While an edge is dragged Escape calls `back`, once, which stops the drag and puts the size back. Called at the press; until
// the button is let go Escape does nothing else, so that a key held down does not go on to close what was being resized.
let held = false;
export const resizing = () => held;
export function escapable(back) {
    const key = (e) => {
        if (e.key !== "Escape") return;
        e.preventDefault(); e.stopImmediatePropagation();
        if (back) back();
        back = null;
    };
    const end = () => {
        held = false;
        window.removeEventListener("keydown", key, true);
        for (const t of ["pointerup", "pointercancel"]) window.removeEventListener(t, end, true);
    };
    held = true;
    window.addEventListener("keydown", key, true);
    for (const t of ["pointerup", "pointercancel"]) window.addEventListener(t, end, true);
}

// Puts a panel somewhere, all of it inside the window.
export function placeAt(box, x, y) {
    box.style.left = Math.round(Math.max(EDGE, Math.min(x, innerWidth - box.offsetWidth - EDGE))) + "px";
    box.style.top = Math.round(Math.max(EDGE, Math.min(y, innerHeight - box.offsetHeight - EDGE))) + "px";
}

// Puts a panel over the others that are open. (Menus and dialogs stay above them all.)
const toFront = (box) => { for (const b of document.querySelectorAll(".floating.front")) if (b !== box) b.classList.remove("front"); box.classList.add("front"); };

// A press anywhere in `box` brings it to the front, as opening it does. `head` drags it; `home()` puts it where it opens by itself: when it has no place of its own, and on a double click of the head.
export function movable(box, head, kind, home) {
    box.classList.add("floating"); toFront(box);
    box.addEventListener("pointerdown", () => toFront(box), true);
    head.classList.add("drag-head");
    head.title = "Drag to move it; it opens here next time. Double click to put it back where it opens by itself";
    const free = (e) => !e.target.closest("button, input, select, a, .ju-keys");
    head.addEventListener("pointerdown", (e) => {
        if (e.button !== 0 || !free(e)) return;
        const r = box.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
        let moved = false;
        const move = (ev) => {
            if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 3) return;
            moved = true; head.classList.add("dragging");
            placeAt(box, ev.clientX - dx, ev.clientY - dy);
        };
        const up = () => {
            for (const t of ["pointerup", "pointercancel"]) window.removeEventListener(t, up, true);
            window.removeEventListener("pointermove", move, true);
            head.classList.remove("dragging");
            if (moved) { const at = box.getBoundingClientRect(); write(kind, [at.left, at.top]); }
        };
        window.addEventListener("pointermove", move, true);
        for (const t of ["pointerup", "pointercancel"]) window.addEventListener(t, up, true);
    });
    // The computer's keys stay with whatever had them.
    head.addEventListener("mousedown", (e) => { if (free(e)) e.preventDefault(); });
    head.addEventListener("dblclick", (e) => { if (free(e)) { write(kind, null); home(); } });
    const put = () => { const at = read()[kind]; if (Array.isArray(at) && at.every(isFinite)) placeAt(box, ...at); else home(); };
    put();
    return put;
}

// The edges and corners of `box` resize it; a double click on one gives it back its usual size. Called before movable(),
// so that a panel is placed at the size it has. The stylesheet keeps a size from another day inside a smaller window.
export function resizable(box, kind) {
    const size = (at) => { box.classList.toggle("sized", !!at); box.style.width = at ? at[0] + "px" : ""; box.style.height = at ? at[1] + "px" : ""; };
    for (const side of ["n", "s", "e", "w", "ne", "nw", "se", "sw"]) {
        const grip = document.createElement("div");
        grip.className = `grip grip-${side}`; grip.title = "Drag to resize it; it opens at this size next time. Double click for its usual size";
        grip.addEventListener("pointerdown", (e) => {
            if (e.button !== 0) return;
            const r = box.getBoundingClientRect(), x = side.slice(-1), y = side[0];
            const clamp = (v, lo, hi) => Math.round(Math.max(lo, Math.min(v, hi)));
            const {width, height, left, top} = box.style, sized = box.classList.contains("sized");
            let moved = false;
            const move = (ev) => {
                const mx = ev.clientX - e.clientX, my = ev.clientY - e.clientY;
                if (!moved && Math.hypot(mx, my) < 3) return;
                moved = true;
                // The edge across from the one held stays where it is.
                const w = x === "e" ? clamp(r.width + mx, LEAST[0], innerWidth - EDGE - r.left) : x === "w" ? clamp(r.width - mx, LEAST[0], r.right - EDGE) : r.width;
                const h = y === "s" ? clamp(r.height + my, LEAST[1], innerHeight - EDGE - r.top) : y === "n" ? clamp(r.height - my, LEAST[1], r.bottom - EDGE) : r.height;
                size([w, h]);
                placeAt(box, x === "w" ? r.right - w : r.left, y === "n" ? r.bottom - h : r.top);
            };
            const stop = () => {
                for (const t of ["pointerup", "pointercancel"]) window.removeEventListener(t, up, true);
                window.removeEventListener("pointermove", move, true);
            };
            const up = () => {
                stop();
                if (!moved) return;
                const at = box.getBoundingClientRect(); write(kind, [at.width, at.height], SIZES);
                if (read()[kind]) write(kind, [at.left, at.top]); // One that opens beside its button still does.
            };
            window.addEventListener("pointermove", move, true);
            for (const t of ["pointerup", "pointercancel"]) window.addEventListener(t, up, true);
            escapable(() => { stop(); Object.assign(box.style, {width, height, left, top}); box.classList.toggle("sized", sized); });
        });
        grip.addEventListener("mousedown", (e) => e.preventDefault()); // The computer's keys stay where they were.
        grip.addEventListener("dblclick", () => { write(kind, null, SIZES); size(null); const r = box.getBoundingClientRect(); placeAt(box, r.left, r.top); });
        box.append(grip);
    }
    const at = read(SIZES)[kind]; if (Array.isArray(at) && at.length === 2 && at.every(isFinite)) size(at);
}
