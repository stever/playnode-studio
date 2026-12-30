// heldkeys.js — what a key held on the keyboard plays, for any sound whose arpeggio or sequencer is on (arp.js).
import {stepsOf, stepNote} from "./arp.js";

// Which step is heard so many beats into a run.
const stepIn = (beats, step) => Math.floor(beats / step + 1e-6);
// Keys held on the keyboard, of a sound that plays them a step at a time. `ctx`: {engine, piece(), studio(), play(note, after)}.
export class HeldKeys {
    constructor(ctx) { this.ctx = ctx; this.runs = new Map(); this.count = 0; }
    steps(def) { const s = this.ctx.studio(); return stepsOf(this.ctx.piece(), def, s.controls, s.riffs); }
    // The key's name, for `lift`, or null: this sound plays its keys as they are.
    press(def, stem, args, place) {
        if (args.freq === undefined || !this.ctx.engine.ready || !this.steps(def)) return null;
        const at = `${def}|${stem}`, id = `held${this.count++}`, run = this.runs.get(at) || {def, keys: new Map(), k: 0, start: null};
        run.keys.set(id, [this.count, def, stem, {...args}, null, place ?? null]);
        if (!this.runs.has(at)) { this.runs.set(at, run); if (!this.timer) this.timer = setInterval(() => this.tick(), 25); this.tick(); }
        return id;
    }
    lift(id) {
        for (const [at, run] of this.runs) if (run.keys.delete(id)) { if (!run.keys.size) this.runs.delete(at); if (!this.runs.size) { clearInterval(this.timer); this.timer = null; } return true; }
        return false;
    }
    // The step heard now of the keys held of a sound, or -1. (`audition` plays a note 0.03 s after it is asked to.)
    at(def, stem) {
        const run = this.runs.get(`${def}|${stem}`), steps = run && run.start !== null ? this.steps(def) : null;
        const beats = steps ? (this.ctx.engine.now() - 0.03 - run.start) / this.ctx.piece().beat : -1;
        return beats < 0 ? -1 : stepIn(beats, steps.step);
    }
    tick() {
        const e = this.ctx.engine, beat = this.ctx.piece().beat, now = e.now();
        for (const [at, run] of this.runs) {
            const steps = this.steps(run.def);
            if (!steps) { this.runs.delete(at); continue; }
            if (run.start === null) run.start = now;
            for (;;) {
                const t = run.start + run.k * steps.step * beat - now;
                if (t > 0.09) break;
                const step = steps.at([...run.keys.values()], run.k++);
                if (step && t > -0.1) this.ctx.play(stepNote(step, 0), Math.max(0, t));
            }
        }
    }
}
