// knob.js — a dial: drag up and down (shift for fine), press and wheel, or double click to put it back.
// knob({label, min, max, value, set, fallback, onInput, onChange, onReset}) returns an element.
// `set` is whether the session sets a value (drawn lit); unset, it shows `fallback` (the synth's own).

// `step`: it stops at whole steps of this, unless shift is held.
// `cap`: drawn as a drum machine's, a cap of this colour in a black skirt with marks round it (paneldunt.js).
// `log`: turned by ratios, not by steps (a pitch, a time).
export function knob({label, min, max, value, set = true, fallback, onInput, onChange, onReset, format, log = false, step = 0, cap = null}) {
    const el = document.createElement("div");
    el.className = cap ? "knob capped" : "knob";
    el.innerHTML = `<svg viewBox="0 0 40 40">${cap ? cappedFace(cap) : `<path class="track" d=""/><path class="arc" d=""/><line class="needle" x1="20" y1="20" x2="20" y2="7"/>`}</svg>
        <div class="knob-value"></div><div class="knob-label"></div>`;
    el.querySelector(".knob-label").textContent = label;
    const arc = el.querySelector(".arc"), track = el.querySelector(".track"), needle = el.querySelector(".needle"), turn = el.querySelector(".turn");
    const out = el.querySelector(".knob-value");
    let v = set ? value : (fallback ?? min);
    let isSet = set;
    const fmt = format || ((x) => Math.abs(x) >= 100 ? x.toFixed(0) : Math.abs(x) >= 10 ? x.toFixed(1) : x.toFixed(2));
    const A0 = -135, A1 = 135;
    const polar = (a, r) => [20 + r * Math.sin(a * Math.PI / 180), 20 - r * Math.cos(a * Math.PI / 180)];
    const path = (a, b, r) => {
        const [x0, y0] = polar(a, r), [x1, y1] = polar(b, r);
        return `M${x0},${y0} A${r},${r} 0 ${b - a > 180 ? 1 : 0} 1 ${x1},${y1}`;
    };
    if (!cap) track.setAttribute("d", path(A0, A1, 15));
    const place = (x) => log ? Math.log(x / min) / Math.log(max / min) : (x - min) / (max - min); // 0 to 1, how far round it stands
    const at = (f) => { f = Math.min(1, Math.max(0, f)); return log ? min * (max / min) ** f : min + f * (max - min); };
    function draw() {
        const f = max > min ? Math.min(1, Math.max(0, place(v))) : 0;
        const a = A0 + f * (A1 - A0);
        if (cap) turn.setAttribute("transform", `rotate(${a} 20 20)`);
        else {
            arc.setAttribute("d", f > 0.002 ? path(A0, a, 15) : "");
            const [x, y] = polar(a, 13);
            needle.setAttribute("x2", x); needle.setAttribute("y2", y);
        }
        out.textContent = fmt(v);
        el.classList.toggle("unset", !isSet);
    }
    draw();
    let startY = 0, startV = 0, moved = false;
    function move(e) {
        const dy = startY - e.clientY;
        let nv = at(place(startV) + dy / (e.shiftKey ? 600 : 150));
        if (step && !e.shiftKey) nv = at(place(Math.round(nv / step) * step));
        if (nv !== v || !isSet) { v = nv; isSet = true; moved = true; draw(); onInput && onInput(v); }
    }
    function up() {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        el.classList.remove("dragging");
        if (moved) onChange && onChange(v);
    }
    el.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        startY = e.clientY; startV = v; moved = false;
        el.classList.add("dragging");
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
    });
    let armed = false; // The wheel turns it only once it has been pressed, until the pointer leaves.
    el.addEventListener("pointerdown", () => { armed = true; });
    el.addEventListener("pointerleave", () => { armed = false; });
    el.addEventListener("wheel", (e) => {
        if (!armed) return; // Scrolling past a dial must not turn it.
        e.preventDefault();
        v = step && !e.shiftKey ? at(place((Math.round(v / step) - Math.sign(e.deltaY)) * step)) : at(place(v) - Math.sign(e.deltaY) / (e.shiftKey ? 400 : 60));
        isSet = true; draw(); onInput && onInput(v);
        clearTimeout(el._wheel); el._wheel = setTimeout(() => onChange && onChange(v), 400);
    }, {passive: false});
    el.addEventListener("dblclick", () => {
        isSet = false; v = fallback ?? min; draw(); onReset && onReset();
    });
    el.title = `${label}: drag, or press it and use the wheel (shift for fine). Double click puts it back.`;
    el.update = (nv, nset) => { v = nset ? nv : (fallback ?? min); isSet = nset; draw(); };
    return el;
}

// Eleven marks, 0 to 10, then the skirt, and the cap with its pointer.
function cappedFace(cap) {
    const mark = (i) => { const a = (-135 + i * 27) * Math.PI / 180, at = (r) => [20 + r * Math.sin(a), 20 - r * Math.cos(a)].map((v) => v.toFixed(2)), [x1, y1] = at(15.5), [x2, y2] = at(i % 5 ? 18 : 19.3); return `<line class="mark" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`; };
    return `${[...Array(11).keys()].map(mark).join("")}<circle class="skirt" cx="20" cy="20" r="13"/><g class="turn"><line class="notch" x1="20" y1="7.6" x2="20" y2="11"/><circle class="cap" cx="20" cy="20" r="8.6" fill="${cap}"/><line class="point" x1="20" y1="19" x2="20" y2="11.6"/></g><ellipse class="shine" cx="20" cy="16.4" rx="5.6" ry="3.2"/>`;
}

// fader({min, max, value, title, step, onInput, onChange, onReset}): an upright slider with the knob's gestures. `step`: it stops only at whole steps of this.
export function fader({min, max, value, title, step = 0, onInput, onChange, onReset}) {
    const el = document.createElement("div");
    el.className = "fader";
    el.innerHTML = `<div class="fader-slot"><div class="fader-cap"></div></div>`;
    el.title = `${title}: drag, or press it and use the wheel (shift for fine). Double click puts it back.`;
    const cap = el.querySelector(".fader-cap"), slot = el.querySelector(".fader-slot");
    let v = value;
    const draw = () => { cap.style.bottom = `${Math.min(1, Math.max(0, (v - min) / (max - min))) * 100}%`; };
    const set = (nv) => { nv = Math.min(max, Math.max(min, step ? Math.round(nv / step) * step : nv)); if (nv === v) return false; v = nv; draw(); onInput(v); return true; };
    draw();
    el.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const y = e.clientY, v0 = v, h = slot.clientHeight * (slot.currentCSSZoom || 1); // (a panel may be drawn larger or smaller: panels.js)
        let moved = false;
        const move = (ev) => { if (set(v0 + (y - ev.clientY) / h * (max - min) * (ev.shiftKey ? 0.2 : 1))) moved = true; };
        const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); if (moved) onChange(v); };
        window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
    });
    let armed = false; // The wheel turns it only once it has been pressed, until the pointer leaves.
    el.addEventListener("pointerdown", () => { armed = true; });
    el.addEventListener("pointerleave", () => { armed = false; });
    el.addEventListener("wheel", (e) => {
        if (!armed) return;
        e.preventDefault();
        set(v - Math.sign(e.deltaY) * (step || (max - min) / (e.shiftKey ? 400 : 60)));
        clearTimeout(el._wheel); el._wheel = setTimeout(() => onChange(v), 400);
    }, {passive: false});
    el.addEventListener("dblclick", () => onReset());
    el.update = (nv) => { v = nv; draw(); };
    return el;
}
