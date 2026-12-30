// export.js — a track as audio, from its first section to the end of what rings on: worked out as fast as the machine can, and not
// played. It is another engine beside the one that is heard, on an audio context that stops at every step to be given the notes of the next.
import {Engine} from "./engine.js";
import {warpOf} from "./tempo.js";

const RATE = 48000, BLOCK = 128 / RATE;
const READY = 30, TAIL = 20;             // seconds at most: for the sounds to be taken in before it begins, and for what rings on after it
const STEP = BLOCK * 32;                 // how far it goes at a time while it plays; the notes are sent further ahead than that (engine.js, LOOKAHEAD)
const QUIET = 10 ** (-80 / 20), FADE = 0.05;

class Silent extends Engine {
    constructor(ctx) { super(); this.ctx = ctx; this.awake = Promise.resolve(); }
    wake() {}                              // (no click is needed for what is not heard)
    now() { return this.sonic.clock.now(); }
}
const soon = () => new Promise((done) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); done(); }; c.port2.postMessage(0); });
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

// `from` is the engine that is heard, with the track in it. Mutes count and solos do not. `progress(0 to 1)`; `stopped()`: whether to give up.
// {channels: [left, right], rate, seconds}, or null if it was given up.
export async function renderTrack(from, {progress = () => {}, stopped = () => false} = {}) {
    const song = from.songEntries().filter((e) => !e.off);
    if (!song.length) throw new Error("Every section is off.");
    const piece = structuredClone(from.piece), studio = structuredClone(from.studio);
    const length = (e) => { const s = e.bars * piece.barLength, warp = warpOf(piece, e.entry); return warp ? warp.out(s) : s; };
    const whole = song.reduce((n, e) => n + length(e), 0);
    const ctx = new OfflineAudioContext(2, Math.ceil((READY + whole + TAIL + 1) / BLOCK) * 128, RATE), engine = new Silent(ctx);
    // It is stopped and let go on from here only: the synth engine would start any context it finds stopped.
    const stopAt = ctx.suspend.bind(ctx), goOn = ctx.resume.bind(ctx); ctx.suspend = ctx.resume = async () => {};
    let begin = null, done = false, failed = null, end = 0, at = BLOCK;
    const load = (async () => {
        await ctx.audioWorklet.addModule("/js/steadyclock.js");
        await engine.load(piece, studio);
        engine.effectSpec = from.effectSpec; engine.effectDefs = from.effectDefs;
        engine.patches = new Map(from.patches); engine.tables = new Map(from.tables);
        await engine.boot();
        engine.ticker.terminate();
        await engine.sonic.clock.settled();
        await engine.sonic.sync();
        if (engine.refused) throw new Error("The engine would not take one of the track's sounds.");
    })().then(() => { done = true; }, (e) => { failed = e; });

    const between = async () => {
        if (failed || stopped()) return;
        if (!done) { await pause(0); if (ctx.currentTime > READY - 1) failed = new Error("The engine did not get ready in time."); return; }
        const now = engine.now();
        if (begin === null) {
            engine.playing = true; engine.queue = []; engine.before = null; engine.position = {entry: song[0].index, start: null};
            engine.syncEffects();
            const start = Math.ceil((ctx.currentTime + 0.2) / BLOCK) * BLOCK; // on a block, in the context's own time
            engine.offset = now - ctx.currentTime;
            engine.startEntry(song[0].index, start + engine.offset);
            begin = start;
        }
        if (engine.lifted) return; // It has played, and what goes round for ever while it plays has been let die away (tick).
        engine.tick();
        end = engine.position.start + engine.position.length - engine.offset;
        progress(Math.max(0, Math.min(1, (ctx.currentTime - begin) / whole)));
        await (ctx.currentTime % 1 < STEP ? pause(0) : soon()); // The page is let draw now and then.
    };
    const step = () => stopAt(at).then(async () => {
        try { await between(); } catch (e) { failed ||= e; }
        const over = failed || stopped() || (engine.lifted && ctx.currentTime >= end + TAIL);
        // Over, the engine is taken away, and the rest of the context, which cannot be cut short, goes by at once.
        if (over) { if (engine.ticker) engine.ticker.terminate(); try { if (engine.sonic) await engine.sonic.destroy(); } catch (e) { console.warn(e); } }
        else {
            at = ctx.currentTime + (!done ? BLOCK * 2 : engine.lifted ? Math.max(BLOCK, Math.ceil((end + TAIL - ctx.currentTime) / BLOCK) * BLOCK) : STEP);
            if (at < ctx.length / RATE) step();
        }
        goOn();
    });
    step();
    const buffer = await ctx.startRendering();
    if (!failed && !stopped()) await load;
    if (failed) throw failed;
    if (stopped()) return null;
    const channels = [0, 1].map((c) => buffer.getChannelData(c)), first = Math.round(begin * RATE), last = Math.round(end * RATE);
    let stop = Math.min(channels[0].length, last + TAIL * RATE);
    while (stop > last && Math.abs(channels[0][stop - 1]) < QUIET && Math.abs(channels[1][stop - 1]) < QUIET) stop--;
    const out = channels.map((c) => c.slice(first, stop)), n = Math.min(out[0].length, FADE * RATE);
    if (stop > last) for (const c of out) for (let i = 0; i < n; i++) c[c.length - 1 - i] *= i / n;
    return {channels: out, rate: RATE, seconds: out[0].length / RATE};
}

// The same as a WAV file of 24 bits, and how many samples were past full scale and so were cut.
export function wavOf({channels, rate}) {
    const n = channels[0].length, size = n * channels.length * 3, v = new DataView(new ArrayBuffer(44 + size + (size % 2)));
    const word = (at, s) => { for (let i = 0; i < 4; i++) v.setUint8(at + i, s.charCodeAt(i)); };
    word(0, "RIFF"); v.setUint32(4, v.byteLength - 8, true); word(8, "WAVE"); word(12, "fmt "); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, channels.length, true); v.setUint32(24, rate, true); v.setUint32(28, rate * channels.length * 3, true);
    v.setUint16(32, channels.length * 3, true); v.setUint16(34, 24, true); word(36, "data"); v.setUint32(40, size, true);
    let at = 44, cut = 0;
    for (let i = 0; i < n; i++) for (const c of channels) {
        const x = Math.round(c[i] * 8388608), y = Math.max(-8388608, Math.min(8388607, x));
        if (Math.abs(c[i]) > 1) cut++;
        v.setUint16(at, y & 0xffff, true); v.setInt8(at + 2, y >> 16);
        at += 3;
    }
    return {bytes: v.buffer, cut};
}
