// engine.js — plays a studio session through SuperSonic (scsynth as WebAssembly), the engine Playnode plays
// tracks with. Unlike the site's player it adds nothing of its own between the notes and the track's mixer
// strips, echo, reverb and master.
//
// Notes are sent a little ahead of when they are due, stamped with their time. The song is the session's
// sections in order (track.js); one can be looped. Dials change the notes to come and those sounding.
import {entries, entryInfo, entryEvents, entryAuto, removedOf, AUTO_STEP, synthDefaults, renameSynth} from "./track.js";
import {groupLevel, groupSend, groupOver, groupFor, isGroupKey, GROUP_SENDS} from "./rows.js";
import {lockCurves} from "./locks.js";
import {MIX, RETURN_OF, LOOPS, placed, sounds, settings, curveOf} from "./fx.js";
import {returnDials, returnValue, returnMessage} from "./returns.js";

import {warpOf, stretched} from "./tempo.js";
import {scopeAt} from "./listen.js";
import {withKin, kinOf} from "./breed.js";
import {tuned, tuneHz, follows} from "./tuning.js";
const LOOKAHEAD = 0.25;
const TICK_MS = 25;
// The mix, a pair for each stem and each return track, and last the pair the Meters tab hears. A browser gives no more than
// 32, enough for 14 of them; with more, each has one channel that carries its left and right in turn (scope.scd), enough for 28.
export const OUTPUTS = 32;
const METER_OUT = OUTPUTS - 2, METER_NODES = 1040; // What the Meters tab hears when it is not the mix (`meterOf`), and the nodes that put it there.
const PAIRS = METER_OUT / 2 - 1, SHARED = METER_OUT - 2;
const UNUSED_BUS = 900;
const SCOPE_BUS = 904; // The stems' own pairs, when they share channels: 904 to 963.
const FX_GROUP = 1100, FX_NODES = 1101; // The channels' effects: their group in the mixer's, and their nodes, up to 1999.
const LOOP_BUS = 896; // An echo's or a reverb's four buses go down from here.
const NOISY = new Set(["vinyl", "tape"]); // Those with a noise of their own, which stops when the track does.
const FX_BASE = 3, TAP_BUS = 964; // The group of a base with effects of its own, and the keys' buses.
const GAIN_NODES = {echo: 1090, verb: 1091}; // What stands before the echo and the reverb for their level.
const GROUPS_NODE = 1094, GROUP_BUS = 760, GROUPS = 19, NOWHERE = 798; // The groups' effects, after the strips, and a pair of buses for each group.
const SPARE_NODE = 1092, MASTER_GAIN = 1093; // The master's fader is after its last stage.
const FIRST_NODE = 2000;
const KEYS_BUSES = [[1700, 184], [3950, 3690]]; // Where the notes of the Haar and the Girn keep what they share: keys cut off by Stop are no longer down. From, how many.
const PROBE_GROUP = 1098, SCOPE_BUFS = 1030; // (and the buffers its pictures are read from, past the 1024 that tracks have: 1030 to 1059)
// What each of them keeps for a pair of buses: from, how much a pair (the Girn, the Haar).
const PAIR_KEEPS = [[4000, 40], [1700, 4]];

// K-weighting for loudness (ITU-R BS.1770), as two of the browser's own filters.
function kFilters(ctx) {
    const shelf = ctx.createBiquadFilter(), hp = ctx.createBiquadFilter();
    shelf.type = "highshelf"; shelf.frequency.value = 1682; shelf.gain.value = 4; hp.type = "highpass"; hp.frequency.value = 38.1; hp.Q.value = 20 * Math.log10(0.5);
    return [shelf, hp];
}

let superSonicPromise = null;
function loadSuperSonic() {
    if (!superSonicPromise) {
        superSonicPromise = new Promise((resolve, reject) => {
            window.addEventListener("supersonic-loaded", () => resolve(window.__SuperSonic), {once: true});
            const s = document.createElement("script");
            s.type = "module";
            s.textContent = `import {SuperSonic} from "/supersonic/supersonic.js"; window.__SuperSonic = SuperSonic; window.dispatchEvent(new Event("supersonic-loaded"));`;
            s.onerror = reject;
            document.head.appendChild(s);
        });
    }
    return superSonicPromise;
}

// The samples of a WAV file of 32-bit floats, as scsynth writes a buffer.
function wavFloats(bytes) {
    const v = new DataView(bytes);
    let bits = 32;
    for (let at = 12; at + 8 <= v.byteLength;) {
        const name = String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3)), size = v.getUint32(at + 4, true);
        if (name === "fmt ") bits = v.getUint16(at + 22, true);
        if (name === "data" && bits === 16) return Float32Array.from(new Int16Array(bytes.slice(at + 8, at + 8 + size - (size % 2))), (x) => x / 32768);
        if (name === "data") return new Float32Array(bytes.slice(at + 8, at + 8 + Math.min(size, v.byteLength - at - 8) - (Math.min(size, v.byteLength - at - 8) % 4)));
        at += 8 + size + (size % 2);
    }
    throw new Error("A table's file is not a WAV file");
}

export class Engine {
    constructor() {
        this.curved = new Set(); // The effects' settings that a curve moves in the section playing: `id.setting`.
        this.listeners = new Set();
        this.refused = 0;
        this.playing = false;
        this.paused = null; // Where it was paused, {entry, beat}, until it plays on or is stopped.
        this.loop = false;
        this.solo = new Set();
        this.live = new Map(); // node ID -> {def, at}
        this.nextNode = FIRST_NODE;
        this.fxMeters = new Map(); // An effect's node -> what it last reported.
    }

    on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
    emit(type) { this.listeners.forEach((fn) => fn(type)); }

    // A browser lets a page sound only once it has been clicked or a key pressed: called for each of those until it runs
    // (`awake`). Until then a track can be open and edited; it goes to the engine when that is up.
    wake() {
        if (!this.ctx) {
            const ctx = this.ctx = new AudioContext({latencyHint: "interactive", sampleRate: 48000});
            this.awake = new Promise((resolve) => {
                const see = () => { if (ctx.state === "running") { ctx.removeEventListener("statechange", see); resolve(); } };
                ctx.addEventListener("statechange", see);
                see();
            });
        }
        if (this.ctx.state !== "running") this.ctx.resume().catch(() => {}); // Not awaited: it waits for the click itself.
    }

    // Up, with the open track in it. One start however many ask; one that failed can be tried again.
    boot() {
        if (!this.booting) this.booting = this.bringUp().catch((e) => { this.booting = null; throw e; });
        return this.booting;
    }

    async bringUp() {
        if (!this.sonic) await this.bootSonic();
        if (this.piece && !this.ready) await this.sendTrack();
    }

    async bootSonic() {
        this.wake();
        const loading = loadSuperSonic(); // Fetched meanwhile.
        await this.awake;
        const SuperSonic = await loading, ctx = this.ctx;
        const sonic = new SuperSonic({
            baseURL: "/supersonic/", coreBaseURL: "/supersonic-core/", audioContext: ctx, autoConnect: false,
            scsynthOptions: {numOutputBusChannels: OUTPUTS, numInputBusChannels: 0, numAudioBusChannels: 4096, realTimeMemorySize: 65536, numBuffers: 1060},
            // Room for the sounds themselves, apart from the notes' memory above: left alone it holds about 16 MB, which a track with 50
            // SynthDefs fills, and the engine refuses the rest. This holds over 76.
            memory: {memArenaSize: 192 * 1048576},
        });
        sonic.on("error", (e) => console.error("Synth engine error:", e));
        // The desk reports what its overload, glue compressor and limiter take off.
        this.reduction = null;
        sonic.on("in", (msg) => {
            if (msg && msg[0] === "/desk") this.reduction = {desk: msg[3], glue: msg[4], limiter: msg[5], at: performance.now()};
            else if (msg && msg[0] === "/fx") this.fxMeters.set(msg[1], {a: msg[3], b: msg[4], c: msg[5], at: performance.now()});
            else if (msg && msg[0] === "/probe") { const x = this.probing && this.probing.get(msg[2]); if (x) x.push(msg.slice(3)); }
            else if (msg && msg[0] === "/b_setn") { const k = `${msg[1]}|${msg[2]}`, f = this.asked && this.asked.get(k); if (f) { this.asked.delete(k); f(msg.slice(4)); } }
            else if (msg && msg[0] === "/fail" && msg[1] === "/d_recv") { this.refused++; console.error("The engine refused a sound:", msg[2]); this.emit("refused"); }
            // A note that has ended by itself is no longer ours to turn or to stop.
            else if (msg && msg[0] === "/n_end") this.live.delete(msg[1]);
        });
        await sonic.init();
        sonic.send("/notify", 1);
        await sonic.sync();
        this.sonic = sonic;
        this.osc = SuperSonic.osc;
        this.splitter = ctx.createChannelSplitter(OUTPUTS);
        sonic.node.connect(this.splitter);
        const mix = ctx.createChannelMerger(2);
        this.splitter.connect(mix, 0, 0);
        this.splitter.connect(mix, 1, 1);
        this.output = ctx.createGain();
        mix.connect(this.output);
        this.output.connect(ctx.destination);
        // An analyser on every output channel: the mix is 0 and 1, stem i is 2 + 2i and 3 + 2i.
        this.analysers = [];
        for (let ch = 0; ch < OUTPUTS; ch++) {
            const a = ctx.createAnalyser();
            a.fftSize = 2048;
            a.smoothingTimeConstant = 0.6;
            this.splitter.connect(a, ch);
            this.analysers.push(a);
        }
        // For the meters (main.js, "Meters"), of the mix or whatever is chosen there: K-weighted for loudness (ITU-R BS.1770: a shelf of +4 dB above
        // about 1.5 kHz and a high-pass at 38 Hz), left and right apart, and in mono at a fine resolution for
        // the spectrum and the spectrogram.
        this.meterIn = [0, 1].map((ch) => { const g = ctx.createGain(); this.splitter.connect(g, ch); return g; });
        this.meterFrom = 0; // The first of the two channels it hears.
        this.kWeighted = [0, 1].map((ch) => {
            const [shelf, hp] = kFilters(ctx), a = ctx.createAnalyser(); a.fftSize = 4096;
            this.meterIn[ch].connect(shelf); shelf.connect(hp); hp.connect(a);
            return a;
        });
        const mono = ctx.createGain(); mono.gain.value = 0.5;
        for (const g of this.meterIn) g.connect(mono);
        this.fine = ctx.createAnalyser(); this.fine.fftSize = 16384; this.fine.smoothingTimeConstant = 0.7;
        this.fine.minDecibels = -100; this.fine.maxDecibels = 0;
        mono.connect(this.fine);
        // The mix's own, always, for a channel to be shown against, and a record.
        const mixed = ctx.createGain(); mixed.gain.value = 0.5; this.splitter.connect(mixed, 0); this.splitter.connect(mixed, 1);
        this.fineMix = ctx.createAnalyser(); this.fineMix.fftSize = 16384; this.fineMix.smoothingTimeConstant = 0.7; mixed.connect(this.fineMix);
        this.kMix = [0, 1].map((ch) => {
            const [shelf, hp] = kFilters(ctx), a = ctx.createAnalyser(); a.fftSize = 4096;
            this.splitter.connect(shelf, ch); shelf.connect(hp); hp.connect(a);
            return a;
        });
        const src = `setInterval(() => postMessage(0), ${TICK_MS});`;
        this.ticker = new Worker(URL.createObjectURL(new Blob([src], {type: "text/javascript"})));
        this.ticker.onmessage = () => this.tick();
    }

    now() { return this.osc.ntpNow(); }

    async load(piece, studio) {
        // What the page needs of it comes without the engine, which may not be up yet (`boot` sends it then).
        const defs = await Promise.all(piece.defs.map(async (name) => {
            const r = await fetch(`${piece.files}synthdefs/${name}.scsyndef`);
            if (!r.ok) throw new Error(`Could not load the synth ${name}`);
            return r.arrayBuffer();
        }));
        piece.defs.forEach((name, i) => { piece.defaults[name] = synthDefaults(defs[i]); });
        await this.stopNow();
        this.ready = false;
        this.piece = piece;
        this.studio = studio;
        this.defs = defs;
        this.patches = new Map();
        this.stale = [...(this.stale || []), ...(this.tables ? this.tables.keys() : [])];     // the last track's tables go
        this.tables = new Map();
        this.position = {entry: 0, start: null};
        if (this.sonic) await this.sendTrack();
    }

    // The open track to the engine, one at a time.
    sendTrack() {
        this.sending = (this.sending || Promise.resolve()).catch(() => {}).then(() => this.sendNow());
        return this.sending;
    }

    // Sounds to the engine, no faster than it takes them in: its queue holds 1 MB, and what does not fit is dropped without a word. A track
    // with many machines has more than that, and its last sounds were never there to play.
    async sendDefs(all) {
        let sent = 0;
        for (const bytes of all) {
            if (sent && sent + bytes.byteLength > 300000) { await this.sonic.sync(); sent = 0; }
            await this.sonic.loadSynthDef(bytes); sent += bytes.byteLength;
        }
        await this.sonic.sync();
    }

    async sendNow() {
        const {sonic, piece} = this;
        sonic.send("/g_freeAll", 0);
        this.fx = null;
        this.refused = 0; // Sounds the engine would not take.
        await this.sendDefs([...(this.effectDefs || []), ...this.defs]);
        for (const n of this.stale || []) sonic.send("/b_free", n);
        this.stale = [];
        await this.loadBuffers(piece);
        for (const t of this.tables.values()) await this.sendTable(t);
        await sonic.sync();
        sonic.send("/g_new", 1, 0, 0);
        const returns = Object.values(piece.returns);
        this.shared = piece.stems.length + returns.length > PAIRS;
        const room = this.shared ? SHARED : PAIRS, stems = Math.min(piece.stems.length, room);
        const outBus = (v) => {
            const stem = v / 2 - 1; // As the export numbers them; past the last is the effects' pair.
            if (this.shared) return stem < stems ? SCOPE_BUS + stem * 2 : UNUSED_BUS;
            return v + 1 >= METER_OUT ? UNUSED_BUS : v;
        };
        // The return tracks each have a pair of their own after the stems', for their meters, where there is room.
        returns.forEach((r, i) => { const n = piece.stems.length + i; r.pair = n < room ? n + 1 : null; r.out = n >= room ? UNUSED_BUS : this.shared ? SCOPE_BUS + n * 2 : 2 + n * 2; });
        for (const m of piece.fx) {
            const back = m[0] === "/s_new" && returns.find((r) => r.node === m[2]);
            const msg = m.map((v, i) => (m[i - 1] === "stemOut" ? (back ? back.out : outBus(v)) : v));
            sonic.send(...msg);
            for (const r of Object.values(piece.returns)) if (m[0] === "/s_new" && m[2] === r.node) r.message = msg; // (to put it back after a machine has had its place)
        }
        // Their level is a synth of its own, unless the track under this one has it already.
        const gains = Object.entries(piece.returns).filter(([which, r]) => !r.gain || r.gain.node === GAIN_NODES[which]);
        {
            const r = await fetch("/synths/send_gain.scsyndef");
            if (!r.ok) throw new Error("Could not load the synth for the returns' and the master's level");
            await sonic.loadSynthDef(await r.arrayBuffer());
            if (piece.masterNode !== null) sonic.send("/s_new", "send_gain", MASTER_GAIN, 3, piece.masterNode, "bus", 0);
            for (const [which, r] of gains) {
                r.gain = {node: GAIN_NODES[which], level: 1};
                sonic.send("/s_new", "send_gain", r.gain.node, 2, r.first, "bus", r.bus);
            }
        }
        if (this.shared) {
            const r = await fetch("/synths/stemScope.scsyndef");
            if (!r.ok) throw new Error("Could not load the scopes' synth");
            await sonic.loadSynthDef(await r.arrayBuffer());
            for (let i = 0; i < Math.min(stems + returns.length, room); i++) sonic.send("/s_new", "stemScope", 1000 + i, 1, 0, "in", SCOPE_BUS + i * 2, "out", 2 + i);
        }
        await this.sendDefs(this.patches.values());
        await sonic.sync();
        if (this.piece !== piece) return; // Another was opened meanwhile, and is next.
        this.ready = true;
        this.meterNodes = 0; // (they went with the last track)
        const tick = await fetch("/synths/studioClick.scsyndef"); // The metronome's (record.js).
        if (tick.ok) await sonic.loadSynthDef(await tick.arrayBuffer());
        this.watched = null;
        this.meterOf(this.metered);
        this.applyMix();
        this.syncEffects();
        this.emit("load");
    }

    // What the track's voices read from buffers (measured tables): the messages
    // sends before anything plays, and the samples of its sound files. The last track's go first.
    async loadBuffers(piece) {
        const sonic = this.sonic;
        for (const b of this.buffers || []) sonic.send("/b_free", b);
        this.buffers = new Set(piece.load.map((m) => m[1]));
        await sonic.sync();
        let sent = 0;
        const send = async (...m) => { sonic.send(...m); if (++sent % 50 === 0) await sonic.sync(); };
        const files = await Promise.all(piece.load.map(async (m) => {
            if (m[0] !== "/b_file") return null;
            const r = await fetch(piece.files + m[2]);
            if (!r.ok) throw new Error(`Could not load the table ${m[2]}`);
            return new Float32Array(await r.arrayBuffer());
        }));
        for (const [i, m] of piece.load.entries()) {
            if (!files[i]) { await send(...m); continue; }
            await send("/b_alloc", m[1], m[3], m[4]);
            for (let k = 0; k < files[i].length; k += 2000) {
                const part = files[i].subarray(k, k + 2000);
                await send("/b_setn", m[1], k, part.length, ...part);
            }
        }
    }

    // The tables a sound reads (sounds.js), [{n, url, frames, channels}]: each a float WAV, fetched
    // once and sent again with the track. `n` is the buffer's number in this track, its own and the sound's shift.
    async loadTables(list) {
        const piece = this.piece;
        for (const t of list) {
            const had = this.tables.get(t.n);
            if (had && had.url === t.url) continue;
            const r = await fetch(t.url);
            if (!r.ok) throw new Error(`Could not load the table ${t.n}`);
            const data = wavFloats(await r.arrayBuffer());
            if (this.piece !== piece) return; // Another track was opened meanwhile.
            const table = {n: t.n, url: t.url, frames: t.frames, channels: t.channels, data};
            this.tables.set(t.n, table);
            if (this.ready) { await this.sendTable(table); await this.sonic.sync(); }
        }
    }
    async sendTable(t) {
        const sonic = this.sonic;
        sonic.send("/b_alloc", t.n, t.frames, t.channels);
        for (let k = 0, sent = 0; k < t.data.length; k += 2000) {
            const part = t.data.subarray(k, k + 2000);
            sonic.send("/b_setn", t.n, k, part.length, ...part);
            if (++sent % 50 === 0) await sonic.sync();
        }
    }

    // ---- the mixer ----
    stripValues(stem) {
        const strip = this.piece.strips.find((s) => s && s.stem === stem);
        const m = (this.studio.mix || {})[stem] || {};
        const v = {};
        for (const k of ["level", "echo", "verb", "duck", "lp"]) v[k] = m[k] ?? strip.args[k] ?? 0;
        v.mute = !!m.mute;
        return v;
    }

    applyMix(deskToo = false) {
        if (!this.ready) return;
        // After an undo, a desk dial no longer set goes back to the track's own value.
        const own = this.piece.defaults.master || {};
        if (deskToo && this.piece.masterNode !== null && own.push !== undefined) {
            this.sonic.send("/n_set", this.piece.masterNode, "push", own.push, "makeup", own.makeup);
        }
        // The rack's desk (its master stage) has dials of its own, saved as "desk".
        const desk = this.studio.desk || {};
        if (this.piece.masterNode !== null && Object.keys(desk).length) {
            this.sonic.send("/n_set", this.piece.masterNode, ...Object.entries(desk).flat());
        }
        this.applyReturns();
        if (this.piece.masterNode !== null) this.sonic.send("/n_set", MASTER_GAIN, "level", (this.studio.master || {}).level ?? 1);
        const removed = removedOf(this.studio);
        for (const strip of this.piece.strips) {
            if (!strip) continue;
            const v = this.stripValues(strip.stem);
            const over = groupOver(this.studio, strip.stem);
            const heard = !v.mute && !removed.has(strip.stem) && (this.solo.size === 0 || this.solo.has(strip.stem));
            this.sonic.send("/n_set", strip.node, "level", heard ? v.level * (over === null ? groupLevel(this.studio.rows, strip.stem) : 1) : 0, "echo", (v.echo + groupSend(this.studio.rows, strip.stem, "echo")) * (over ?? 1), "verb", (v.verb + groupSend(this.studio.rows, strip.stem, "verb")) * (over ?? 1),
                "duck", v.duck, "lp", v.lp);
        }
        this.syncGroups();
    }

    // The dials as they are.
    get controls() { return this.studio.controls || {}; }

    // The echo's and the reverb's own dials, all of them each time: one no longer set goes back to the track's own.
    applyReturns() {
        for (const which of Object.keys(this.piece.returns)) for (const [k] of returnDials(this.piece, which)) {
            this.sonic.send("/n_set", ...returnMessage(this.piece, which, k, returnValue(this.piece, this.studio, which, k)));
        }
    }

    // ---- the effects on the channels ----
    async loadEffects(spec, defs) {
        this.effectSpec = spec;
        this.effectDefs = defs;
        if (!this.ready) return; // They go with the track.
        await this.sendDefs(defs);
        await this.sonic.sync();
        this.syncEffects();
    }
    // Makes what plays agree with the session: a setting that changed is sent to its node, and a channel whose effects were
    // added, taken away or moved has its chain made again.
    syncEffects() {
        if (!this.ready || !this.effectDefs) return;
        const {sonic, piece} = this, here = new Set(piece.stems), first = piece.stems[0];
        const want = Object.entries(this.studio.effects || {}).filter(([stem, list]) => (isGroupKey(stem) ? (groupFor(this.studio.rows, stem) || {rows: []}).rows.some((s) => here.has(s)) : stem === MIX ? piece.masterNode !== null : stem in RETURN_OF ? !!piece.returns[RETURN_OF[stem]] : here.has(stem)) && list.length);
        if (!this.fx) {
            if (!want.length && !Object.keys(RETURN_OF).some((s) => placed(this.studio, s))) return;
            this.fx = {chains: new Map(), taps: new Set(), node: FX_NODES, places: new Map()};
            // At the head of the mixer's group, after the base's own effects if it has some.
            const own = piece.fx.some((m) => m[0] === "/g_new" && m[1] === FX_BASE);
            sonic.send("/g_new", FX_GROUP, own ? 3 : 0, own ? FX_BASE : 2);
        }
        const fx = this.fx, node = () => { const n = fx.node; fx.node = n >= 1999 ? FX_NODES : n + 1; return [...fx.chains.values()].some((c) => c.nodes.some((x) => x.node === n)) || fx.tapNodes?.has(n) ? node() : n; };
        const back = (stem) => piece.returns[RETURN_OF[stem]];
        const busOf = (stem) => isGroupKey(stem) ? this.groupPlace(stem).bus : stem in RETURN_OF ? back(stem).bus : piece.strips.find((s) => s && s.stem === stem).args.in, tapOf = (stem) => TAP_BUS + 2 * piece.stems.indexOf(stem);
        // A channel listened to, copied before any effect of its own; the strips' ducking hears the first one so too.
        const tap = (stem) => {
            if (fx.taps.has(stem)) return;
            const n = node();
            fx.taps.add(stem); (fx.tapNodes = fx.tapNodes || new Set()).add(n);
            sonic.send("/s_new", "fx_tap", n, 0, FX_GROUP, "bus", busOf(stem), "to", tapOf(stem));
        };
        const has = new Set(want.map(([stem]) => stem));
        for (const [stem, chain] of fx.chains) if (!has.has(stem)) { chain.nodes.forEach((x) => this.dropEffect(x.node)); fx.chains.delete(stem); }
        const groups = new Set([...has].filter(isGroupKey));
        for (const [key, g] of fx.groups || []) if (!groups.has(key)) { fx.groups.delete(key); sonic.send("/n_free", g.node); }
        if (has.has(first) && !fx.taps.has(first)) tap(first);
        if (fx.taps.has(first) && !fx.kick) { fx.kick = true; for (const s of piece.strips) if (s) sonic.send("/n_set", s.node, "kickBus", tapOf(first)); }
        // The mixer's own echo or reverb gives up its place to a machine, and has it back when the machine goes. (Where the track
        // under this session has a machine there, it stays, and those of the session come after it.)
        for (const stem of Object.keys(RETURN_OF)) {
            const r = back(stem), is = r && r.own && placed(this.studio, stem), was = fx.places.get(stem);
            const open = is && sounds(this.studio, stem) ? 1 : 0;
            // Another synth in the same place, which an empty group keeps meanwhile.
            const stand = (def, ...args) => {
                sonic.send("/g_new", SPARE_NODE, 2, r.node);
                sonic.send("/n_free", r.node);
                sonic.send("/s_new", def, r.node, 3, SPARE_NODE, ...args);
                sonic.send("/n_free", SPARE_NODE);
            };
            if (is && was === undefined) {
                const a = r.args, out = r.message[r.message.indexOf("stemOut") + 1];
                stand("fx_return", "in", a.in, "out", a.out, "stemOut", out, "open", open);
            } else if (is && was !== open) sonic.send("/n_set", r.node, "open", open);
            else if (!is && was !== undefined) {
                stand(r.message[1], ...r.message.slice(5));
            }
            if (is) fx.places.set(stem, open); else if (was !== undefined) { fx.places.delete(stem); this.applyReturns(); }
        }
        for (const [stem, list] of want) {
            const shape = JSON.stringify(list.map((d) => [d.type, d.id])), all = list.map((d) => {
                const key = d.key && here.has(d.key) && piece.stems.indexOf(d.key) < 30 ? d.key : null;
                if (key) tap(key);
                return {...settings(this.effectSpec, d), ...(d.type === "echo" ? {beat: piece.beat} : {}), ...(stem in RETURN_OF && LOOPS.has(d.type) ? {send: 1} : {}), ...(LOOPS.has(d.type) || NOISY.has(d.type) ? {run: this.playing && !(d.type === "vinyl" && this.ended) ? 1 : 0} : {}), on: d.off ? 0 : 1, keyed: key ? 1 : 0, key: key ? tapOf(key) : 0};
            });
            const was = fx.chains.get(stem);
            if (was && was.shape === shape) {
                was.nodes.forEach((x, i) => {
                    const send = Object.entries(all[i]).filter(([k, v]) => x.values[k] !== v && !(this.playing && this.curved.has(`${x.id}.${k}`))); // (a curve has the say while it plays)
                    if (send.length) sonic.send("/n_set", x.node, ...send.flat());
                    Object.assign(x.values, Object.fromEntries(send));
                });
                continue;
            }
            if (was) was.nodes.forEach((x) => this.dropEffect(x.node));
            const mix = stem === MIX, bus = mix ? piece.fx.find((m) => m[0] === "/s_new" && m[1] === "master") : null;
            fx.chains.delete(stem);
            const nodes = [];
            fx.chains.set(stem, {shape, nodes});
            // Four buses for each effect that goes round to do it by, clear of those in use.
            const loop = (n) => { const used = new Set([...fx.chains.values()].flatMap((c) => c.nodes.flatMap((x) => x.loop ? Array.from({length: x.loops}, (_, i) => x.loop + 4 * i) : []))), taken = (b) => Array.from({length: n}, (_, i) => b + 4 * i).some((x) => used.has(x)); let b = LOOP_BUS - 4 * (n - 1); while (taken(b) && b > 800) b -= 4; return b; };
            list.forEach((d, i) => {
                const n = node();
                const loops = 1, bus4 = LOOPS.has(d.type) ? loop(loops) : undefined;
                // The mix's stand just before its last stage, the echo's and the reverb's just before those.
                const before = isGroupKey(stem) ? this.groupPlace(stem).node : mix ? piece.masterNode : stem in RETURN_OF ? back(stem).node : null;
                sonic.send("/s_new", "fx_" + d.type, n, before === null ? 1 : 2, before ?? FX_GROUP, "bus", mix ? bus[bus.indexOf("in") + 1] : busOf(stem), "report", 30, ...(bus4 ? ["loop", bus4] : []), ...Object.entries(all[i]).flat());
                nodes.push({node: n, id: d.id, values: {...all[i]}, loop: bus4, loops});
            });
        }
        this.syncGroups();
        // Not playing, a gate is open, so that the keyboard is heard through it.
        if (!this.playing) for (const {nodes} of fx.chains.values()) for (const x of nodes) if (x.values.open !== undefined && x.values.open !== 1) { x.values.open = 1; sonic.send("/n_set", x.node, "open", 1); }
    }
    // Where a group with effects is added together: a bus, and at the end of its effects the node that passes it on to the mix.
    groupPlace(key) {
        const fx = this.fx, {sonic, piece} = this, all = fx.groups = fx.groups || new Map();
        if (all.has(key)) return all.get(key);
        const strips = piece.strips.filter(Boolean), master = piece.fx.find((m) => m[0] === "/s_new" && m[1] === "master");
        if (!all.size && !fx.grouped) { fx.grouped = true; sonic.send("/g_new", GROUPS_NODE, 3, strips[strips.length - 1].node); }
        const used = new Set([...all.values()].map((g) => g.bus)), bus = Array.from({length: GROUPS}, (_, i) => GROUP_BUS + 2 * i).find((b) => !used.has(b)) ?? GROUP_BUS;
        const g = {bus, node: this.nextNode++, open: null};
        all.set(key, g);
        sonic.send("/s_new", "fx_return", g.node, 1, GROUPS_NODE, "in", bus, "out", master ? master[master.indexOf("in") + 1] : strips[0].args.out, "stemOut", NOWHERE, "open", 0);
        return g;
    }
    // Every strip into its group's sum, or into the mix; and the groups' levels, which come after their effects.
    syncGroups() {
        const fx = this.fx, {sonic, piece} = this;
        if (!this.ready || !fx || !fx.grouped) return;
        const to = new Map();
        for (const [key, g] of fx.groups) {
            const r = groupFor(this.studio.rows, key), open = r ? r.level ?? 1 : 0;
            for (const s of r ? r.rows : []) to.set(s, g.bus);
            if (g.open !== open) { g.open = open; sonic.send("/n_set", g.node, "open", open); }
        }
        fx.outs = fx.outs || new Map();
        for (const s of piece.strips) if (s) { const out = to.get(s.stem) ?? s.args.out; if ((fx.outs.get(s.stem) ?? s.args.out) !== out) { fx.outs.set(s.stem, out); sonic.send("/n_set", s.node, "out", out); } }
    }
    // A curve's message to an effect: `value`, or without one the setting itself. Its node is looked up only now, since the chain may have been made again.
    effectSet(id, param, value) {
        const x = this.fx && [...this.fx.chains.values()].flatMap((c) => c.nodes).find((n) => n.id === id);
        if (!x) return null;
        const c = curveOf(this.effectSpec, this.studio, `fx.${id}.${param}`);
        const v = value ?? (c ? c.own : Object.values(this.studio.effects || {}).flat().find((d) => d.id === id)?.set?.[param] ?? 0.25); // (0.25: the Threap's `step` as it comes, the one other thing sent)
        x.values[param] = v;
        return ["/n_set", x.node, param, v];
    }
    dropEffect(node) { this.sonic.send("/n_free", node); this.fxMeters.delete(node); }
    // What an effect last said of itself: `a` what a compressor takes off in dB, or how far an EQ's key has moved it (0 to 1);
    // `b` the level it hears, in dB.
    effectMeter(stem, id) {
        const chain = this.fx && this.fx.chains.get(stem), x = chain && chain.nodes.find((n) => n.id === id), m = x && this.fxMeters.get(x.node);
        return m && performance.now() - m.at < 500 ? m : null;
    }
    // What the Meters tab hears: the mix (null), or channels and return tracks ("(echo)") added together, each as it leaves
    // its strip, before the desk. They are copied to a pair of outputs of their own by the small synth that stands in for the
    // echo or the reverb (fx_return), whose second way out goes nowhere.
    meterOf(names) {
        this.metered = names;
        if (!this.ready) return;
        const {sonic, piece} = this, pairs = (names || []).map((n) => n in RETURN_OF ? piece.returns[RETURN_OF[n]]?.pair : piece.stems.indexOf(n) + 1).filter((p) => p && p <= (this.shared ? SHARED : PAIRS));
        for (let i = 0; i < this.meterNodes; i++) sonic.send("/n_free", METER_NODES + i);
        this.meterNodes = names ? pairs.length : 0;
        if (names) pairs.forEach((p, i) => sonic.send("/s_new", "fx_return", METER_NODES + i, 1, 0, "in", this.shared ? SCOPE_BUS + (p - 1) * 2 : p * 2, "out", METER_OUT, "stemOut", UNUSED_BUS));
        const from = names ? METER_OUT : 0;
        if (from === this.meterFrom) return;
        this.meterIn.forEach((g, ch) => { this.splitter.disconnect(g); this.splitter.connect(g, from + ch); });
        this.meterFrom = from;
    }
    // The last n samples of a stem (or the mix), left and right together, for its spectrum. They are listened to from the
    // first time they are asked for.
    samples(stem, n) {
        if (!this.splitter || !this.piece || !this.playing) return null;
        const pair = stem === MIX ? 0 : this.piece.stems.indexOf(stem) + 1, one = this.shared && pair > 0, from = one ? pair + 1 : pair * 2;
        if (from >= METER_OUT || (pair === 0 && stem !== MIX)) return null;
        this.taps = this.taps || new Map();
        const get = (ch) => {
            if (!this.taps.has(ch)) { const a = this.ctx.createAnalyser(); a.fftSize = n; this.splitter.connect(a, ch); this.taps.set(ch, a); }
            const x = new Float32Array(n); this.taps.get(ch).getFloatTimeDomainData(x); return x;
        };
        const l = get(from);
        if (one) { for (let i = 0; i + 1 < n; i += 2) l[i] = l[i + 1] = (l[i] + l[i + 1]) / 2; return l; } // Left and right in turn.
        const r = get(from + 1);
        for (let i = 0; i < n; i++) l[i] = (l[i] + r[i]) / 2;
        return l;
    }

    // ---- the sounds a channel is given in place of its own (sounds.js), each `renamed` to its name on that channel ----
    async loadPatch(def, url, renamed = false) {
        const piece = this.piece, r = await fetch(url);
        if (!r.ok) throw new Error(`Could not load the sound ${def}`);
        let bytes = await r.arrayBuffer();
        if (this.piece !== piece) return; // Another track was opened meanwhile.
        if (renamed) bytes = renameSynth(bytes, def);
        this.piece.defaults[def] = synthDefaults(bytes);
        this.patches.set(def, bytes);
        if (!this.ready) return; // It goes with the track.
        await this.sonic.loadSynthDef(bytes);
        await this.sonic.sync();
    }

    // ---- dials: a control set on every note of a synth ----
    setControl(def, control, value) {
        // value null: the notes' own values again (only the notes to come; sounding ones keep what they have).
        if (value === null) return;
        for (const [id, node] of this.live) {
            if (node.def === def && !(node.kin && control in node.kin)) this.sonic.send("/n_set", id, control, value);
        }
    }

    // The track's tuning has changed: what sounds now moves with it (keys held, and notes begun in the last few seconds).
    retune() {
        const now = this.ready ? this.now() : 0, t = this.studio && this.studio.tuning;
        for (const [id, n] of this.live) if (typeof n.hz === "number" && (n.down || n.at > now - 12) && (n.tuned || t)) { n.tuned = true; this.sonic.send("/n_set", id, "freq", follows(t, n.def, n.stem) ? tuneHz(t, n.hz) : n.hz); }
    }

    // What goes with every note of a synth: the length of a beat, for one that keeps time by it.
    kept(def) { return (this.piece.defaults[def] || {}).beatsec !== undefined ? {beatsec: this.piece.beat} : {}; }

    // ---- auditioning: one note now, outside the song (putting a note in, clicking one) ----
    async audition(note, after = 0) {
        if (!this.ready) return;
        if (this.ctx.state !== "running") await this.ctx.resume();
        const [, def, stem, args, length, place] = note;
        const all = tuned(this.studio.tuning, def, stem, withKin(this.studio, def, {...args, ...this.kept(def)}, this.controls[def]));
        if (stem !== null) { const strip = this.piece.strips.find((x) => x && x.stem === stem); if (strip) all.out = strip.args.in;
            this.past(strip, all);
        }
        delete all.chance; delete all.cond; delete all.micro; delete all.ratchet; delete all.ratchetTo;
        const id = this.nextNode++;
        const [action, target] = place || [0, 1];
        if (all.noteLen === undefined && (this.piece.defaults[def] || {}).noteLen !== undefined) all.noteLen = Math.min(2, (length ?? 0.25) * this.piece.beat);
        const at = this.now() + 0.03 + after;
        const synth = def, sent = all;
        this.sonic.sendOSC(this.osc.encodeBundle(at, [["/s_new", synth, id, action, target, ...Object.entries(sent).flat()]]));
        // Let a held note go after its length (or a quarter of a beat); notes that end by themselves ignore this.
        const beats = length !== null && length !== undefined ? length : 0.25;
        this.sonic.sendOSC(this.osc.encodeBundle(at + Math.min(2, beats * this.piece.beat), [["/n_set", id, "gate", 0]]));
    }

    // An instrument that is off has a silent channel: it is heard past it, at the channel's level.
    past(strip, all) {
        if (strip && removedOf(this.studio).has(strip.stem)) { all.out = strip.args.out; all.amp = (all.amp ?? 1) * this.stripValues(strip.stem).level; }
    }

    // What sounds are like, without anyone hearing them: each is played into a pair of buses that nothing reads but its probe,
    // `many` at a time. `jobs`: [{def, args}]; `held` and `long`: seconds until it is let go, and listened to. For each what the probe said
    // (listen.js), or null for all of it where they could not be played. A job with `scope` is also drawn: `wave` on what is said of it is then a
    // piece of the sound itself, {hz, sr, y} for `scope.hz`, or with `scope.whole` how far the hit reaches up and down as it goes, {up, down}.
    async overhear(jobs, held, long, many) {
        const mine = (this.overhearing || Promise.resolve()).catch(() => {}).then(() => this.overhearNow(jobs, held, long, many));
        this.overhearing = mine.catch(() => {}); return mine;
    }
    // What the pictures are recorded with, and into: a second of sound each. Kept for as long as the engine is.
    async readyScopes() {
        if (this.scopes === this.sonic) return;
        for (const name of ["studioScope", "studioHit"]) { const r = await fetch(`/synths/${name}.scsyndef`); if (!r.ok) throw new Error(`No ${name}`); await this.sonic.loadSynthDef(await r.arrayBuffer()); }
        for (let i = 0; i < 30; i++) this.sonic.send("/b_alloc", SCOPE_BUFS + i, Math.ceil(this.ctx.sampleRate * 1.05), 1);
        this.scopes = this.sonic;
    }
    // `n` values of a buffer from `from`, or null where they do not come.
    async readBuffer(buf, from, n) {
        const all = []; this.asked ||= new Map();
        for (let k = 0; k < n; k += 1800) {
            const some = Math.min(1800, n - k), key = `${buf}|${from + k}`;
            const got = await new Promise((yes) => { const late = setTimeout(() => { this.asked.delete(key); yes(null); }, 300); this.asked.set(key, (x) => { clearTimeout(late); yes(x); }); this.sonic.send("/b_getn", buf, from + k, some); });
            if (!got) return null;
            all.push(...got);
        }
        return all;
    }
    async scoped(buf, scope, at, long) {
        const sr = this.ctx.sampleRate;
        if (scope.whole) { const y = await this.readBuffer(buf, 0, 2 * Math.floor(sr / 256 * long)); return y && {up: y.filter((_, i) => i % 2 === 0), down: y.filter((_, i) => i % 2 === 1)}; }
        const n = Math.min(Math.ceil(4 * sr / scope.hz) + 2, 9000), y = await this.readBuffer(buf, Math.max(0, Math.min(Math.round(at * sr), Math.floor(sr * Math.min(long, 1)) - n)), n);
        return y && {hz: scope.hz, sr, y};
    }
    async overhearNow(jobs, held, long, many) {
        const piece = this.piece, out = [];
        try {
            await this.boot();
            if (!this.ready || this.piece !== piece) return null;
            if (this.ctx.state !== "running") await this.ctx.resume();
            if (!this.probeDef) { const r = await fetch("/synths/studioProbe.scsyndef"); if (!r.ok) return null; this.probeDef = await r.arrayBuffer(); }
            await this.sonic.loadSynthDef(this.probeDef);
            if (jobs.some((j) => j.scope)) await this.readyScopes();
            await this.sonic.sync();
        } catch (e) { console.error("The breeder's listening:", e); return null; }
        // Pairs no channel has. What the machines keep for each pair is told by its number.
        const used = Math.max(...piece.strips.filter(Boolean).map((s) => (s.args.in - 64) / 2)) + 3, pairs = [];
        for (let k = 29; k > used; k--) pairs.push(k);
        if (many > 16) for (let k = 89; k > Math.max(45, used); k--) pairs.push(k);
        const size = Math.min(many, pairs.length); if (!size) return null;
        for (let from = 0; from < jobs.length; from += size) {
            if (!this.ready || this.piece !== piece) return null;
            const some = jobs.slice(from, from + size), said = this.probing = new Map(some.map((_, i) => [i, []])), at = this.now() + 0.06, ids = some.map(() => this.nextNode++);
            this.sonic.send("/g_new", PROBE_GROUP, 1, 0);
            some.forEach(({def, args, scope}, i) => {
                const all = {...this.kept(def), amp: 1, ...args, out: 64 + pairs[i] * 2};
                if ((piece.defaults[def] || {}).noteLen !== undefined) all.noteLen = held;
                const synth = def, sent = all;
                this.sonic.sendOSC(this.osc.encodeBundle(at, [["/s_new", synth, ids[i], 0, PROBE_GROUP, ...Object.entries(sent).flat()], ["/s_new", "studioProbe", this.nextNode++, 1, PROBE_GROUP, "in", all.out, "id", i],
                    ...(scope && i < 30 ? [["/s_new", scope.whole ? "studioHit" : "studioScope", this.nextNode++, 1, PROBE_GROUP, "in", all.out, "buf", SCOPE_BUFS + i]] : [])]));
                this.sonic.sendOSC(this.osc.encodeBundle(at + held, [["/n_set", ids[i], "gate", 0]]));
            });
            await new Promise((r) => setTimeout(r, (at - this.now() + long) * 1000 + 40));
            if (!this.ready || this.piece !== piece) return null;
            this.sonic.send("/n_free", PROBE_GROUP);
            for (const k of pairs.slice(0, some.length)) for (const [base, each] of PAIR_KEEPS) this.sonic.send("/c_fill", base + k * each, each, 0);
            this.probing = null;
            const need = Math.floor(long * 20) - 2;
            const heard = some.map((_, i) => { const f = said.get(i); return f.length >= need * 0.6 ? f.slice(1, need) : null; }); // (the first is said before there is any sound)
            for (const [i, {scope}] of some.entries()) if (scope && i < 30 && heard[i]) heard[i].wave = await this.scoped(SCOPE_BUFS + i, scope, scopeAt(heard[i]), long);
            out.push(...heard);
        }
        return out;
    }

    // A key held down on the keyboard (keys.js): sounds until it is let go. The node, for `lift`.
    press(def, stem, args, place) {
        if (!this.ready) return null;
        if (this.ctx.state !== "running") this.ctx.resume();
        const strip = this.piece.strips.find((x) => x && x.stem === stem), id = this.nextNode++;
        const all = {...args, ...this.kept(def), ...(this.controls[def] || {}), ...(strip ? {out: strip.args.in} : {})}, [action, target] = place || [0, 1];
        if (all.noteLen === undefined && (this.piece.defaults[def] || {}).noteLen !== undefined) all.noteLen = 2;
        this.past(strip, all);
        this.live.set(id, {def, at: this.now(), len: 0, stem, hz: all.freq, down: true});
        const synth = def, sent = tuned(this.studio.tuning, def, stem, all);
        this.sonic.send("/s_new", synth, id, action, target, ...Object.entries(sent).flat());
        return id;
    }
    // The metronome's tick at a moment, higher on a bar's first beat.
    click(at, first) { if (this.ready) this.sonic.sendOSC(this.osc.encodeBundle(at, [["/s_new", "studioClick", this.nextNode++, 1, 0, "tone", first ? 1600 : 1000]])); }
    lift(id) { if (id !== null && this.live.delete(id)) this.sonic.send("/n_set", id, "gate", 0); }

    // ---- the transport ----
    songEntries() {
        return entries(this.piece, this.studio).map((e, i) => ({entry: e, index: i, ...entryInfo(this.piece, e)}));
    }

    playable(from) {
        // The next section that is on, starting at `from` and going round.
        const list = this.songEntries();
        for (let k = 0; k < list.length; k++) {
            const e = list[(from + k) % list.length];
            if (!e.off) return e.index;
        }
        return null;
    }

    // From a section, `beat` beats into it.
    // `wait` seconds from now, while it is counted in.
    async play(from = 0, beat = 0, wait = 0) {
        const turn = this.turn = {}; // Stop, or Play again, while the engine is still starting calls this one off.
        await this.boot();
        if (this.ctx.state !== "running") await this.ctx.resume();
        if (this.turn !== turn || !this.ready) return;
        if (this.playing) this.stopNow();
        await this.stopping;   // a stop still under way would free the notes about to start
        if (this.turn !== turn) return;
        const index = this.playable(from);
        if (index === null) { this.turn = null; return; }
        this.playing = true;
        this.syncEffects(); // An effect that goes round may ring for ever only while the track plays: after Stop it dies away.
        this.paused = null;
        this.queue = [];
        this.position = {entry: index, start: null}; // Not where it last played, which would be shown until this begins.
        this.before = null;
        this.startEntry(index, this.now() + 0.1 + wait, index === from ? beat : 0);
        this.emit("play");
    }

    // Stopped where it is, to be played on from there.
    pause() {
        if (!this.playing) return;
        const {entry, beat} = this.heard();
        this.turn = null;
        this.stopNow();
        this.paused = {entry, beat};
        this.emit("pause");
    }

    jump(index) {
        // Go to a section on the next bar line. Not playing, the page says where Play starts.
        if (!this.playing) { this.paused = null; return; }
        const p = this.position, beat = Math.ceil(this.beatAt(p, this.now() + 0.05) / 4 - 1e-9) * 4, at = this.timeAt(p, beat);
        this.pendingJump = {index, at};
    }

    // When a beat of a section being played falls, and which beat falls at a time (`p` is `position`, or `before`).
    timeAt(p, beat) { const t = beat * this.piece.beat; return p.start + (p.warp ? p.warp.out(t) : t); }
    beatAt(p, time) { const t = time - p.start; return (p.warp ? p.warp.back(t) : t) / this.piece.beat; }

    // A section, its beat `skip` falling at the time `begin`.
    startEntry(index, begin, skip = 0) {
        const list = this.songEntries();
        const e = list[index];
        if (skip >= e.bars * 4) skip = 0;
        const at = begin - skip * this.piece.beat; // When its first beat falls, or would have.
        if (this.position.start) this.before = this.position; // Still heard until this one begins.
        this.position = {entry: index, start: at, length: e.bars * this.piece.barLength, skip};
        this.ending = false;
        this.ids = new Map();
        // Automation: each curve gets a control bus, stepped every 1/32 beat, and the section's notes of its synth
        // have the control tied to it (as Buses from 2000, a fresh one each time.
        const maps = this.maps = {};
        this.curved = new Set();
        const stepAt = (i) => at + i * AUTO_STEP * this.piece.beat;
        for (const a of entryAuto(this.piece, {...e.entry, auto: lockCurves(this.piece, this.studio, e.entry, e.entry.auto, removedOf(this.studio))}, (key) => key.startsWith("fx.") && !!curveOf(this.effectSpec, this.studio, key)?.log)) {
            // A strip's or the desk's control: sent straight to its node, and put back to its set value at the end.
            if (a.def === "mix" || a.def === "desk") {
                const strip = a.def === "mix" ? this.piece.strips.find((x) => x && x.stem === a.control) : null;
                const node = a.def === "mix" ? strip && strip.node : this.piece.masterNode;
                const param = a.def === "mix" ? a.param : a.control;
                if (node === null || node === undefined || !param) continue;
                const stem = a.def === "mix" ? a.control : null;
                a.values.forEach((v, i) => this.queue.push({at: stepAt(i), msgs: [{type: "nset", node, param, value: v, stem}], ids: this.ids}));
                const rest = a.def === "mix" ? this.stripValues(stem)[param]
                    : ((this.studio.desk || {})[param] ?? (this.piece.defaults.master || {})[param]);
                this.queue.push({at: at + e.bars * this.piece.barLength, msgs: [{type: "nset", node, param, value: rest, stem}], ids: this.ids});
                continue;
            }
            // An effect's setting, in the same way. A Threap whose tape is held to the tempo is let go while its repeat rate has a curve.
            if (a.def === "fx") {
                const c = curveOf(this.effectSpec, this.studio, a.key);
                if (!c) continue;
                const send = (at, param, value) => { this.curved.add(`${a.control}.${param}`); this.queue.push({at, msgs: [{type: "fxset", id: a.control, param, value}], ids: this.ids}); };
                const free = c.d.type === "echo" && a.param === "rate", last = at + e.bars * this.piece.barLength;
                if (free) { send(at, "step", 0); send(last, "step"); }
                a.values.forEach((v, i) => send(stepAt(i), a.param, Math.min(c.p[2], Math.max(c.p[1], v))));
                send(last, a.param);
                continue;
            }
            // The echo's or the reverb's own dial, in the same way.
            if (this.piece.returns[a.def]) {
                const set = (at, v) => { const [node, param, value] = returnMessage(this.piece, a.def, a.control, v); this.queue.push({at, msgs: [{type: "nset", node, param, value}], ids: this.ids}); };
                if (!returnDials(this.piece, a.def).some(([k]) => k === a.control)) continue;
                a.values.forEach((v, i) => set(stepAt(i), v));
                set(at + e.bars * this.piece.barLength, returnValue(this.piece, this.studio, a.def, a.control));
                continue;
            }
            const bus = this.nextBus = (this.nextBus && this.nextBus < 3900 ? this.nextBus + 1 : 2000);
            (maps[a.def] = maps[a.def] || {})[a.control] = "c" + bus;
            a.values.forEach((v, i) => this.queue.push({at: at + i * AUTO_STEP * this.piece.beat, msgs: [{type: "cset", bus, value: v}], ids: this.ids}));
        }
        let events = entryEvents(this.piece, e.entry, removedOf(this.studio), this.studio.controls, this.studio.timing, this.studio.dice, this.studio.riffs);
        if (skip) {
            events = this.eventsFrom(events, skip * this.piece.beat);
            // Of each curve, the last value passed over holds from here.
            const last = new Map();
            this.queue = this.queue.filter((q) => {
                if (q.at >= begin || q.ids !== this.ids) return true;
                const m = q.msgs[0];
                last.set(m.type === "cset" ? m.bus : `${m.id ?? m.node} ${m.param}`, {...q, at: begin});
                return false;
            });
            this.queue.push(...last.values());
        }
        for (const ev of events) this.queue.push({at: at + ev.time, msgs: ev.msgs, ids: this.ids, maps});
        // Its tempo moves: all of that, worked out at the track's own, is stretched.
        const warp = this.position.warp = warpOf(this.piece, e.entry);
        if (warp) {
            const start = begin - warp.out(skip * this.piece.beat);
            for (const q of this.queue) if (q.ids === this.ids) { q.msgs = stretched(q.msgs, warp, q.at - at); q.at = start + warp.out(q.at - at); }
            Object.assign(this.position, {start, length: warp.out(e.bars * this.piece.barLength)});
        }
        this.queue.sort((a, b) => a.at - b.at);
        this.emit("position");
    }

    // While it plays: what is still to come of this section, read again from the notes as they are now, so that a sound or
    // a pattern being tried is heard at once and not from the next section. What sounds already ends as it would have.
    again() {
        if (!this.playing || !this.position.start) return;
        const e = this.songEntries()[this.position.entry], sent = this.sent || 0;
        if (!e) return;
        const at = this.position.start, was = this.ids, ids = this.ids = new Map();
        this.queue = this.queue.filter((q) => q.ids !== was || q.msgs.every((m) => m.type !== "new" && (m.type !== "set" || was.has(m.id))));
        const from = Math.max(sent, this.timeAt(this.position, this.position.skip || 0) - 1e-6), warp = this.position.warp;
        for (const ev of entryEvents(this.piece, e.entry, removedOf(this.studio), this.studio.controls, this.studio.timing, this.studio.dice, this.studio.riffs)) {
            const t = at + (warp ? warp.out(ev.time) : ev.time);
            if (t > from) this.queue.push({at: t, msgs: warp ? stretched(ev.msgs, warp, ev.time) : ev.msgs, ids, maps: this.maps});
        }
        this.queue.sort((a, b) => a.at - b.at);
    }

    // A section's events from `time` seconds into it. A note still held there is started again at that point, as its
    // slides had left it, and so is a long layer that says its length (`len`), for what is left of it.
    eventsFrom(events, time) {
        const sounding = new Map(), rest = [];
        for (const ev of events) {
            if (ev.time >= time - 1e-6) { rest.push(ev); continue; }
            for (const m of ev.msgs) {
                if (m.type === "new") sounding.set(m.id, {time: ev.time, m: {...m, args: {...m.args}}});
                else if (m.type === "set" && sounding.has(m.id)) {
                    if (m.args.gate === 0) sounding.delete(m.id); else Object.assign(sounding.get(m.id).m.args, m.args);
                }
            }
        }
        const letGo = new Set(rest.flatMap((ev) => ev.msgs.filter((m) => m.type === "set" && m.args.gate === 0).map((m) => m.id)));
        const again = [];
        for (const [id, n] of sounding) {
            const left = typeof n.m.args.len === "number" ? n.time + n.m.args.len - time : 0;
            if (!letGo.has(id)) { if (n.m.args.len > 1 && left > 0.1) n.m.args.len = left; else continue; }
            // A word goes on from where it had got to (words.js).
            if (n.m.args.wordAt !== undefined) { n.m.args.wordAt += time - n.time; n.m.args.noteAt += time - n.time; }
            again.push({time, msgs: [n.m]});
        }
        return [...again, ...rest];
    }

    // The song has played to its end, and only what rings on is left.
    get ended() { return this.playing && !!this.ending && this.now() >= this.position.start + this.position.length; }

    tick() {
        if (!this.playing || !this.piece) return;
        const now = this.now();
        const end = this.position.start + this.position.length;
        // A jump lands on its bar line; the section's own end otherwise.
        if (this.pendingJump && this.pendingJump.at <= now + LOOKAHEAD) {
            const {index, at} = this.pendingJump;
            this.pendingJump = null;
            this.queue = this.queue.filter((q) => q.at < at || q.msgs.every((m) => m.type === "set"));
            this.release(at);
            for (const k of this.curved) { const [id, param] = k.split("."); this.queue.push({at, msgs: [{type: "fxset", id, param}], ids: this.ids}); }
            this.startEntry(index, at);
        } else if (end <= now + LOOKAHEAD) {
            const list = this.songEntries();
            const next = this.loop ? this.playable(this.position.entry) : list.findIndex((e, i) => i > this.position.entry && !e.off);
            if (next === null) this.stop();
            else if (next >= 0) this.startEntry(next, Math.max(end, now));
            else {
                this.ending = true;
                if (now > end + 2) { this.stop(); this.emit("end"); return; }
            }
        }
        // The needle leaves the record with the last beat: no crackle under what rings on.
        if (this.lifted !== this.ended) { this.lifted = this.ended; this.syncEffects(); }
        const until = this.sent = now + LOOKAHEAD;
        const packets = [];
        while (this.queue.length && this.queue[0].at <= until) {
            const q = this.queue.shift();
            const out = q.msgs.map((m) => this.toPacket(m, q)).filter(Boolean);
            if (out.length) this.sonic.sendOSC(this.osc.encodeBundle(Math.max(q.at, now), out));
        }
        // Forget nodes that must have ended long ago (self-ending notes do not tell us).
        if (this.live.size > 4000) {
            for (const [id, node] of this.live) if (node.at < now - 30) this.live.delete(id);
        }
    }

    toPacket(m, q) {
        if (m.type === "new") {
            const id = this.nextNode++;
            if (this.nextNode > 60000000) this.nextNode = FIRST_NODE;
            q.ids.set(m.id, id);
            const stem = this.piece.busToStem[m.args.out], raw = {...withKin(this.studio, m.def, {...m.args, ...this.kept(m.def)}, this.controls[m.def]), ...((q.maps || {})[m.def] || {})};
            // A list value (landslip's desk weights) goes as a JavaScript array, which SuperSonic sends
            // as an OSC array, as Playnode's player does.
            const args = tuned(this.studio.tuning, m.def, stem, raw), synth = m.def, sent = args, flat = Object.entries(sent).flat();
            this.live.set(id, {def: m.def, stem, hz: raw.freq, at: q.at, len: typeof args.len === "number" ? args.len : 0, kin: m.args.lock ? {...kinOf(this.studio, m.def, m.args), ...m.args.lock} : kinOf(this.studio, m.def, m.args)});
            return ["/s_new", synth, id, m.action, m.target, ...flat];
        }
        if (m.type === "cset") return ["/c_set", m.bus, m.value];
        if (m.type === "fxset") return this.effectSet(m.id, m.param, m.value);
        if (m.type === "nset") {
            // A muted stem, or one left out by solo, stays silent whatever its level curve says.
            let v = m.value;
            if (m.stem && m.param === "level") {
                const muted = this.stripValues(m.stem).mute || removedOf(this.studio).has(m.stem), heard = this.solo.size === 0 || this.solo.has(m.stem);
                v = muted || !heard ? 0 : groupOver(this.studio, m.stem) === null ? v * groupLevel(this.studio.rows, m.stem) : v;
            } else if (m.stem && GROUP_SENDS.includes(m.param)) v = (v + groupSend(this.studio.rows, m.stem, m.param)) * (groupOver(this.studio, m.stem) ?? 1);
            return ["/n_set", m.node, m.param, v];
        }
        if (m.type === "set") {
            const id = q.ids.get(m.id);
            if (id === undefined) return null;
            const flat = [];
            const node = this.live.get(id), set = node && typeof m.args.freq === "number" ? tuned(this.studio.tuning, node.def, node.stem, m.args) : m.args;
            if (set !== m.args) node.hz = m.args.freq;
            for (const [k, v] of Object.entries(set)) flat.push(k, v);
            if (m.args.gate === 0) this.live.delete(id);
            return ["/n_set", id, ...flat];
        }
        return null;
    }

    release(at) {
        // Let go of every held note at `at` (a jump cuts the section it leaves).
        // A long layer with no gate (a drone, a layer that widens a whole section) would run on under the next section,
        // and once more for every jump: one that says its length is freed at the jump, any other if it is still there a
        // second later. Short hits ring out.
        const packets = [], left = [];
        for (const [id, node] of this.live) {
            if (node.at >= at) continue;
            if ((this.piece.defaults[node.def] || {}).gate !== undefined) packets.push(["/n_set", id, "gate", 0]);
            else if (node.len > 2 && node.at + node.len > at + 0.1) { packets.push(["/n_free", id]); this.live.delete(id); }
            else left.push(id);
        }
        if (packets.length) this.sonic.sendOSC(this.osc.encodeBundle(at, packets));
        setTimeout(() => {
            for (const id of left) if (this.live.has(id)) { this.sonic.send("/n_free", id); this.live.delete(id); }
        }, Math.max(0, at - this.now() + 1) * 1000);
    }

    stopNow() {
        this.paused = null;
        if (!this.sonic) return;
        this.playing = false;
        this.ending = false;
        this.pendingJump = null;
        this.queue = [];
        this.live.clear();
        // Drop what is still queued, then free what sounds. The purge has to finish first: it took the free with it,
        // and a long note (a drone, an echo of its own) went on after Stop and was doubled at the next Play.
        this.stopping = (async () => { await this.sonic.purge(); this.sonic.send("/g_freeAll", 1); this.syncEffects(); for (const [from, n] of KEYS_BUSES) this.sonic.send("/c_fill", from, n, 0); await this.sonic.sync(); })()
            .catch((e) => console.error("Stop:", e));
        return this.stopping;
    }

    stop() {
        this.turn = null;
        this.stopNow();
        this.emit("stop");
    }

    // Where the music is: the section heard and how far into it, in beats.
    heard() {
        if (!this.playing || !this.position.start) return {entry: this.position.entry, beat: null};
        // The next section is made ready a little before the last one ends.
        const now = this.now(), p = this.before && now < this.position.start ? this.before : this.position;
        return {entry: p.entry, beat: Math.max(p.skip, this.beatAt(p, now))};
    }

    // Peak and the last samples of the mix (0) or of a stem (from 1), for meters and scopes.
    read(pair, buffer) {
        if (this.shared && pair > 0) {
            if (pair > SHARED) return null;
            const a = this.analysers[pair + 1];
            a.getFloatTimeDomainData(buffer.l);
            // Left and right in turn (which comes first cannot be told, and does not matter here), each held for two.
            for (let i = 0; i + 1 < buffer.l.length; i += 2) {
                buffer.r[i] = buffer.r[i + 1] = buffer.l[i + 1];
                buffer.l[i + 1] = buffer.l[i];
            }
        } else {
            if (pair > PAIRS) return null;
            const [l, r] = [this.analysers[pair * 2], this.analysers[pair * 2 + 1]];
            l.getFloatTimeDomainData(buffer.l);
            r.getFloatTimeDomainData(buffer.r);
        }
        let peak = 0;
        for (let i = 0; i < buffer.l.length; i++) {
            const a = Math.abs(buffer.l[i]), b = Math.abs(buffer.r[i]);
            if (a > peak) peak = a;
            if (b > peak) peak = b;
        }
        return peak;
    }
}
