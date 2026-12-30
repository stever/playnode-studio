// main.js — the studio's page: the transport, the timeline (timeline.js) with a head for each stem's
// row (scope, meter, mute, solo, level), and under it the sounds' dials, the note editor, the mixer and the meters. Every change is an edit of studio.json, kept
// for undo and saved by itself.
import {renderTrack, wavOf} from "./export.js";
import {scaleOf} from "./chords.js";
import {Engine} from "./engine.js";
import {readPiece, entries, entryInfo, entryNotes, swapSounds, readNotes, removedOf, autoValue} from "./track.js";
import {knob, fader} from "./knob.js";
import {Timeline} from "./timeline.js";
import {NoteEditor} from "./editor.js";
import {showMenu} from "./menu.js";
import {repeats, repeatedTo, resized, copied, pasted, q} from "./clips.js";
import {setTiming, swingOf, lateOf, swingText, MOST_SWING, MOST_LATE} from "./timing.js";
import {GROUP_SENDS, readRows, inOrder, moveRows, groupRows, ungroupRows, isGroup, shapeOf, groupKey} from "./rows.js";
import {Instruments} from "./instruments.js";
import {Trial, choices, showSoundFinder} from "./sounds.js";
import {roleOf, pitchOf} from "./parts.js";
import {History, HistoryPanel} from "./history.js";
import {Finder} from "./finder.js";
import {Changes, changesOf} from "./changes.js";
import {Notepad, tagSections, tagGroups} from "./notepad.js";
import {sayWords, toWords, isWord} from "./words.js";
import {Effects} from "./effects.js";
import {MIX, isShared, tidyGroups, returnName, nameReturn, channelName, nameChannel, curveOf} from "./fx.js";
import {kitsOf, drawPanel, voiceTitle, dialAbout, COLOUR, drumKeys} from "./paneldunt.js";
import {faceOf} from "./face.js";
import {drawHaar} from "./panelhaar.js";
import {drawGirn} from "./panelgirn.js";
import {Breeder} from "./breeder.js";
import {Tuner} from "./tuner.js";
import {tuningText} from "./tuning.js";
import {LILTS, beatsOf, setLilt} from "./lilt.js";
import {PRESETS, paceOf, byHand, setPace, takeOff, phrasesOfAll} from "./pace.js";
import {HeldKeys} from "./heldkeys.js";
import {groupPatches} from "./presets.js";
import {Saved} from "./saved.js";
import {Keys} from "./keys.js";
import {Recorder} from "./record.js";
import {TEMPO, secondsOf} from "./tempo.js";
import {fitPanels} from "./panels.js";
import {escapable} from "./float.js";
import {RETURNS, returnDials, returnValue, setReturn} from "./returns.js";

const $ = (s) => document.querySelector(s);
const engine = new Engine();
const COLOURS = ["#e8774a", "#e5b94e", "#9ccc65", "#4db6ac", "#4fc3f7", "#7986cb", "#ba68c8", "#f06292", "#a1887f", "#90a4ae",
    "#ff8a65", "#dce775", "#81c784", "#64b5f6", "#ce93d8"];

const state = {track: null, version: null, piece: null, studio: null, chosen: 0, stem: null,
    picked: null, // the clips chosen in the chosen section, [{stem, from, bars, loop}] in bars; null for the whole section
    anchor: null, // the clip a Shift+click's range starts from: the last one pressed without Shift
    copied: null, // the clips copied (clips.js, `copied`), and where from: {track, version, id of the section, from, bars, parts}
    pasteAt: null, // where they would go: {id of a section, bar}, the bar counted from its start; null for the start of what is chosen
    catalogue: null, kit: null, // the machines there are to have; and the key of the one whose panel is shown whatever channel is chosen (paneldunt.js)
    pending: null, saveTimer: null};
window.studio = {state, engine}; // For looking at from the console, and for the tests.

// What is going on with the track's file, beside Undo. Saved is how it should be, and says nothing.
function status(text) {
    const el = $("#saved"), failed = text.startsWith("Not saved");
    el.textContent = text;
    el.title = text === "Saved" ? "" : text; // All of it: a narrow window has room for a dot only.
    el.classList.toggle("quiet", text === "Saved");
    el.classList.toggle("failed", failed);
}

// ---- the server ----
async function api(path, body) {
    const r = await fetch(path, body ? {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)} : {});
    const data = await r.json().catch(() => ({error: r.statusText}));
    if (!r.ok) throw new Error(data.error || r.statusText);
    return data;
}

// ---- dialogs, in the page (a browser's own would stop the page) ----
// Escape is Cancel, and so is a press outside it where nothing can be typed. `no`: what Cancel is called; it then has the focus,
// so that Enter does not say yes to something that loses work.
function ask(text, {input = null, ok = "OK", no = null} = {}) {
    return new Promise((resolve) => {
        $("#dialog-text").textContent = text;
        const inp = $("#dialog-input");
        inp.hidden = input === null;
        if (input !== null) inp.value = input;
        $("#dialog-ok").textContent = ok; $("#dialog-cancel").textContent = no || "Cancel";
        $("#dialog").hidden = false;
        if (no) $("#dialog-cancel").focus();
        if (input !== null) setTimeout(() => { inp.focus(); inp.select(); }, 0);
        const key = (e) => { if (e.key !== "Escape" || e.repeat) return; e.preventDefault(); e.stopPropagation(); done(null); };
        window.addEventListener("keydown", key, true);
        $("#dialog").onpointerdown = (e) => { if (e.target === e.currentTarget && input === null) done(null); };
        const done = (v) => { $("#dialog").hidden = true; window.removeEventListener("keydown", key, true); $("#dialog").onpointerdown = null; $("#dialog-ok").onclick = $("#dialog-cancel").onclick = inp.onkeydown = null; resolve(v); };
        $("#dialog-ok").onclick = () => done(input !== null ? inp.value : true);
        $("#dialog-cancel").onclick = () => done(null);
        inp.onkeydown = (e) => { if (e.key === "Enter") done(inp.value); };
    });
}

// ---- edits, undo and saving ----
const steps = new History(api); // Every state the track has been in (history.js).
window.studio.steps = steps;
function begin() { if (!state.pending) state.pending = JSON.stringify(state.studio); }
function cancel() { state.pending = null; }
function commit(label) {
    if (state.pending === null) return;
    tagSections(state.studio.sections); tagGroups(state.studio.rows); tidyGroups(state.studio);
    sayWords(state.piece, state.studio, null);
    if (state.pending !== JSON.stringify(state.studio)) {
        steps.add(label, JSON.stringify(state.studio));
        scheduleSave();
    }
    state.pending = null;
    changed();
}
function edit(label, fn) { begin(); fn(state.studio); commit(label); }

function restore(json) {
    // A step of the history is a whole studio.json.
    const s = JSON.parse(json);
    tagSections(s.sections, songEntries()); tagGroups(s.rows, state.studio.rows);
    for (const k of Object.keys(state.studio)) delete state.studio[k];
    Object.assign(state.studio, s);
    lateOff();
    toWords(state.studio);
    engine.applyMix(true);
    scheduleSave();
    changed();
    soundsChanged();
}

// ---- other sounds for a channel (sounds.js) ----
let bank = null; // Every voice there is to choose from, built by the server the first time it is asked for.
function soundBank() { return bank ||= api("/api/sounds").then((list) => { bank.list = list; return list; }).catch((e) => { bank = null; throw e; }); }
// The sounds this track has been given, loaded where they are not yet, with their dials and their pitch.
async function loadSounds() {
    const piece = state.piece, mark = (s) => s.name;
    const want = (state.studio.sounds || []).filter((s) => s.id && !(piece.given || (piece.given = new Set())).has(mark(s)));
    if (!want.length) return false;
    const list = await soundBank();
    for (const s of want) {
        const v = list.find((x) => x.id === s.id && x.voice === s.voice);
        if (!v) throw new Error(`There is no sound called ${s.voice} in ${s.id} any more.`);
        await engine.loadPatch(s.name, v.url, true);
        piece.given.add(mark(s));
        piece.ui[s.name] = {title: v.title, controls: v.controls, stem: s.stem};
        if (v.pitch) piece.pitch[s.name] = v.pitch;
        if (v.range) piece.pitchRange[s.name] = v.range;
    }
    return true;
}
async function soundsChanged() {
    try { if (await loadSounds()) { changed(); engine.again(); } } catch (e) { console.error(e); await tell(e.message); }
}
async function findSound(anchor, key) {
    const piece = state.piece, sound = piece && piece.sounds.find((s) => s.key === key);
    if (!sound) return;
    let list;
    const was = $("#saved").textContent;
    try { status("Reading the sounds…"); list = await soundBank(); } catch (e) { return tell(e.message); } finally { if ($("#saved").textContent === "Reading the sounds…") status(was); }
    if (state.piece !== piece) return;
    const label = (def) => (piece.ui[def] || {}).title || def;
    const trial = new Trial({piece: () => state.piece, bank: () => bank.list || list}, sound);
    const entry = (state.studio.sounds || []).find((s) => s.name === sound.def && s.stem === sound.stem);
    const all = choices(piece, state.studio, sound, list), pitched = editor.pitched(key);
    const now = entry && entry.id ? list.find((v) => v.id === entry.id && v.voice === entry.voice) : list.find((v) => v.voice === sound.def);
    // A section written out as notes loses the changes its notes make as they sound.
    const lost = songEntries().map((e) => entryNotes(piece, e)).filter((r) => r.lost && r.notes.some((n) => n[1] === sound.def && n[2] === sound.stem)).reduce((a, r) => a + r.lost, 0);
    let turn = Promise.resolve(), latest = 0;
    trying = trial;
    showSoundFinder(anchor, {title: `${label(sound.def)}${shown(sound.stem) !== label(sound.def) ? " → " + shown(sound.stem) : ""}`, role: roleOf(now ? now.voice : sound.def, sound.stem).role,
        warn: lost ? `Another sound here drops ${lost} change${lost > 1 ? "s" : ""} that notes of these sections make while they sound (slides). “As it was” does not bring those back; Undo does.` : "",
        tab: now ? (now.pitch ? "synths" : "drums") : pitched ? "synths" : "drums",
        list: all, on: now ? now.key : null, keys: {play: playPause},
        octave: !!pitchOf(trial.mine(state.studio).flat(), piece.pitch[sound.def], piece.defaults[sound.def] || {}),
        pick: (c, o) => { const mine = ++latest; return turn = turn.catch(() => {}).then(() => mine === latest && state.piece === piece ? give(trial, c, piece, o) : null); }});
}
async function give(trial, choice, piece, octave) {
    // The new synth first, so that no note is sent to one the engine does not have.
    const before = trial.lane, high = trial.octave, next = JSON.parse(JSON.stringify(state.studio));
    const name = trial.put(next, choice, octave), from = `${before.def}|${before.stem}`, to = `${name}|${before.stem}`;
    begin();
    for (const k of Object.keys(state.studio)) delete state.studio[k];
    Object.assign(state.studio, next);
    try { await loadSounds(); } catch (e) { const s = JSON.parse(state.pending); for (const k of Object.keys(state.studio)) delete state.studio[k]; Object.assign(state.studio, s); cancel(); trial.lane = before; trial.octave = high; throw e; }
    if (state.piece !== piece) return;
    editor.renamed(from, to);
    const by = trial.octave - high;
    if (by) editor.follow(to, by);
    commit(by && octave !== null ? `Octave ${by > 0 ? "up" : "down"}: ${shown(before.stem)}` : choice ? `Sound of ${shown(before.stem)}: ${choice.title}` : `Sound of ${shown(before.stem)}: as it was`);
    engine.again();
    if (!engine.playing) editor.hearFirst(to);
    return trial.octave;
}
// For the menus: one for each sound of a channel that plays.
function changeSoundItems(e, stems) {
    if (stems.length !== 1) return [];
    const at = {getBoundingClientRect: () => ({right: e.clientX, top: e.clientY})}, all = state.piece.sounds.filter((s) => s.stem === stems[0]);
    const played = new Set(songEntries().flatMap((x) => readNotes(state.piece, x).map((n) => n[1] + "|" + n[2]))), some = all.filter((s) => played.has(s.key)), list = (some.length ? some : all).slice(0, 8);
    return list.map((s) => ({label: list.length > 1 ? `Change sound of ${(state.piece.ui[s.def] || {}).title || s.def}…` : "Change sound…", run: () => findSound(at, s.key)}));
}

// To another step: one after the other, as a state may have to be fetched. `which` is worked out when its turn comes.
let going = Promise.resolve();
function goTo(which) { return going = going.then(() => goNow(which())).catch(async (e) => { console.error(e); status(""); await ask(`Could not go to that step. ${e.message}`); }); }
async function goNow(id) {
    if (!id || !state.piece || id === steps.head) return;
    const from = steps.head, {track, version} = state, to = await steps.state(id);
    if (steps.head !== from || state.track !== track || state.version !== version) return; // Something was changed meanwhile.
    const studio = JSON.parse(to.text);
    tagSections(studio.sections, songEntries()); tagGroups(studio.rows, state.studio.rows);
    state.pasteAt = null; // A paste undone can be made again in the same place.
    const has = (s) => JSON.stringify(s.instruments || []);
    const machines = state.machines && JSON.stringify(to.machines) !== JSON.stringify(state.machines);
    if (!machines && has(studio) === has(state.studio)) { steps.go(id); restore(to.text); return; }
    // The track's instruments were others then: the server puts them back, and the track is read again.
    engine.stop();
    await save();
    status("Changing instruments…");
    state.opening = (state.opening || 0) + 1;   // the server writes the track's files here: not a change made outside
    try {
        await api("/api/instruments", {track, version, studio, node: id, machines: to.machines});
        await tryOpen(track, version, state.chosen);
    } finally { state.opening--; }
}
// (What is being recorded is a step first, or it would be lost from under the recorder.)
const undo = () => { recorder.write(); return goTo(() => steps.last?.parent); }, redo = () => goTo(() => steps.next?.id);

function scheduleSave() {
    status("Unsaved");
    state.unsaved = true;
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(save, 700);
}
let padTimer = null;
const unsent = new Map(); // The notes (notepad.js) typed in since they were last saved: key -> text.
function writeNote(key, text) {
    unsent.set(key, text);
    status("Unsaved");
    // A section or group without an id in the file: it is written with the note, or the note would not be found again.
    if (/^(section|group)-/.test(key) && !state.idsSaved) scheduleSave();
    clearTimeout(padTimer);
    padTimer = setTimeout(async () => { if (await saveNotes() && !state.unsaved) status("Saved"); }, 700);
}
let padSending = null;
async function saveNotes(now = false) {
    // One after the other, so that an older text never comes last; `now`, as the page is left, there is no waiting.
    clearTimeout(padTimer);
    while (padSending && !now) await padSending;
    if (!state.track || !unsent.size) return true;
    const notes = Object.fromEntries(unsent), body = {track: state.track, version: state.version, notes};
    unsent.clear();
    let ok = true;
    const sending = padSending = api("/api/notes", body).catch((e) => {
        ok = false;
        for (const [k, t] of Object.entries(notes)) if (!unsent.has(k)) unsent.set(k, t);
        status("Not saved: " + e.message);
    });
    await sending;
    if (padSending === sending) padSending = null;
    return ok;
}
async function save(now = false) {
    clearTimeout(state.saveTimer);
    if (!state.track) return;
    // Not over a change made outside the page: that is loaded instead (below). Leaving the page, there is no waiting to look.
    if (!now && await strayed()) return loadOutside(true);
    const pad = saveNotes(now);
    state.unsaved = false;
    const known = state.known;
    try {
        const {history, done} = steps.toSend();
        state.saving = true; state.known = JSON.stringify(state.studio);
        await api("/api/save", {track: state.track, version: state.version, studio: state.studio, history});
        done();
        state.idsSaved = true;
        if (await pad) status("Saved");
    } catch (e) { state.unsaved = true; state.known = known; status("Not saved: " + e.message); }
    finally { state.saving = false; }
}

// ---- a change made outside the page: by another program, or by hand ----
// The track's studio.json is looked at every few seconds, when the window is come back to and before every save. Where
// it is no longer what this page last loaded or saved (`state.known`, compared as values, since the server writes the
// numbers its own way), the track is loaded again: the server makes what it finds a step of the history, so Undo takes
// it back. A change of one's own not yet saved (the last 0.7 s) is lost then, and the page says so.
async function strayed() {
    if (!state.track || state.saving || state.loadingOutside || state.opening) return false;
    const track = state.track, version = state.version;
    try {
        const r = await fetch(`/tracks/${encodeURIComponent(track)}/${encodeURIComponent(version)}/studio.json`, {cache: "no-store"});
        if (r.status === 404) return await followName(track);
        const text = await r.text();
        if (track !== state.track || version !== state.version || state.saving || state.opening || text === state.diskText) return false;
        if (JSON.stringify(JSON.parse(text)) !== state.known) return true;
        state.diskText = text;
    } catch (e) { /* the server is away, or the file is being written: looked at again next time */ }
    return false;
}
// Renamed elsewhere while it is open here: the page goes on under the new name, and what is not yet
// saved is saved there. Never a change to load, so it answers false.
async function followName(track) {
    const now = (await api(`/api/moved?track=${encodeURIComponent(track)}`)).track;
    if (now && track === state.track) {
        named(now);
        status(state.unsaved ? "Unsaved" : `Renamed ${now}`);
        if (state.unsaved) scheduleSave();
        await loadTracks();
    }
    return false;
}
function named(track) {
    state.track = steps.track = track;
    history.replaceState(null, "", `#${track}/${state.version}`);
    document.title = `${track} · ${state.version} · Playnode Studio`;
    nameTrack();
    notepad.track = `${track}/${state.version}`;
}
// The track's name in the header, which opens the menu of what is done to the whole track.
function nameTrack() {
    const name = state.track ? `${state.track} · ${state.version}` : "Playnode Studio";
    $("#picker .name").textContent = name;
    $("#picker").title = state.track ? `${name}: open another, its instruments, history and name (Ctrl+K finds a track)` : "Open a track, or make one (Ctrl+K finds one)";
}
async function loadOutside(lost = false) {
    if (state.loadingOutside || !state.track) return;
    state.loadingOutside = true;
    try {
        clearTimeout(state.saveTimer);
        state.unsaved = false;
        await open(state.track, state.version, state.chosen);
        status("Changed outside the studio: loaded again");
        if (lost) await tell("The track was changed outside the studio just as you changed it here. It has been loaded again as it is in its files, so your last change here is not in it. Undo takes the outside change back.");
    } catch (e) { status("Changed outside the studio, and not loaded again: " + e.message); }
    finally { state.loadingOutside = false; }
}
async function watchOutside() { if (!document.hidden && await strayed()) await loadOutside(state.unsaved); }
setInterval(watchOutside, 4000);
window.addEventListener("focus", watchOutside);

// Left or refreshed just after a change: it is still saved.
window.addEventListener("pagehide", () => { if ($("#saved").textContent === "Unsaved") save(true); });

function changed() {
    markCurves();
    if (state.piece) swapSounds(state.piece, state.studio);
    leaveRemoved();
    // On a track with sounds of its own: how much is changed from it.
    const n = state.piece && !state.machines ? changesOf(state.piece, state.studio).length : 0;
    $("#changes").hidden = !n;
    $("#changes").textContent = `${n} change${n === 1 ? "" : "s"}…`;
    timeline.draw();
    engine.syncEffects();
    engine.retune();
    drawMixer();
    drawDevice();
    editor.refresh();
    notepad.refresh();
    $("#undo").disabled = !steps.last;
    $("#redo").disabled = !steps.next;
    $("#undo").title = steps.last ? `Undo: ${steps.last.label} (Ctrl+Z)` : "Nothing to undo";
    $("#redo").title = steps.next ? `Redo: ${steps.next.label} (Ctrl+Shift+Z)` : "Nothing to redo";
    $("#history").disabled = !state.piece;
    stepList.draw();
}

// ---- finding a track ----
async function loadTracks() { state.tracks = await api("/api/tracks"); }
async function tell(text) { status(""); await ask(text); }

// Open a track, saying so if it cannot be: it used to fail without a word.
async function tryOpen(track, version, chosen) {
    try { await open(track, version, chosen); return true; }
    catch (e) { console.error(e); await tell(`Could not open ${track}. ${e.message}`); return false; }
}
async function newTrack() {
    if (!state.tracks) await loadTracks();
    const made = await instruments.create();
    if (!made) return;
    await loadTracks();
    await tryOpen(made.track, made.version);
}
const finder = new Finder({box: $("#finder"), tracks: () => state.tracks, open: tryOpen});
async function findTrack() { await loadTracks(); finder.show(); }
const under = (b) => { const r = b.getBoundingClientRect(); return {preventDefault() {}, stopPropagation() {}, clientX: r.left, clientY: r.bottom + 2}; };
function trackMenu() {
    // Those that are buttons of their own, kept out of sight (index.html, #track-actions): pressed from here by their names.
    const of = (...ids) => ids.map((x) => $(x)).map((b) => !b.hidden && {label: b.textContent, off: b.disabled || !state.piece, on: b.classList.contains("on"), danger: b.classList.contains("danger"), run: () => b.click()});
    showMenu(under($("#picker")), [{label: "Open…", key: "Ctrl+K", run: findTrack}, {label: "New…", run: () => newTrack()}, null,
        ...of("#instruments", "#changes", "#history"), null, ...of("#audio"), null, ...of("#rename", "#delete")]);
}
$("#picker").addEventListener("click", trackMenu);
// The studio's own menu. In the app it stands in for a menu bar, and asks the window for what a page cannot do (app/preload.cjs).
if (window.studioApp && window.studioApp.platform === "darwin") {
    document.documentElement.classList.add("mac-window");
    // Also when the page is made larger or smaller, which is a resize to it.
    const bar = () => window.studioApp.ask("bar");
    bar(); window.addEventListener("resize", bar);
}
let ownVersion = "";
fetch("/api/about").then((r) => r.json()).then((a) => { ownVersion = a.version; }).catch(() => { /* the menu goes without */ });
$("#burger").addEventListener("click", () => {
    const own = window.studioApp, ask = (what) => () => own.ask(what), key = (k) => own && own.platform !== "darwin" ? k : "", visit = (to) => () => window.open(to, "_blank", "noopener");
    const full = own ? ask("full") : () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    showMenu(under($("#burger")), [{label: "New track…", run: () => newTrack()}, {label: "Open track…", key: "Ctrl+K", run: findTrack}, own && {label: "Show tracks' folder", run: ask("folder")}, null,
        own && {label: "Larger", key: key("Ctrl++"), run: ask("larger")}, own && {label: "Smaller", key: key("Ctrl+-"), run: ask("smaller")}, own && {label: "Actual size", key: key("Ctrl+0"), run: ask("actual")},
        {label: "Full screen", key: key("F11"), run: full}, null,
        {label: "Playnode website", run: visit("https://playnode.net")}, {label: "Source code", run: visit("https://github.com/stever/playnode-studio")}, ownVersion && {label: `Version ${ownVersion}`, run: visit("https://github.com/stever/playnode-studio/releases")}, null, own && {label: "Quit", key: own.platform === "linux" ? "Ctrl+Q" : "", run: ask("quit")}]);
});

// A sound that a machine with a panel was given after this track had it is off until it is turned on: nothing in the track
// names it. (Marked in memory, and kept with the next edit.)
function lateOff() {
    const x = state.studio;
    for (const v of kits().flatMap((k) => k.voices.filter((q) => q.late))) {
        const named = removedOf(x).has(v.stem) || (x.mix || {})[v.stem] || (x.rows || []).some((r) => r === v.stem || (r.rows || []).includes(v.stem)) || (x.sections || []).some((q) => (q.notes || []).some((n) => n[2] === v.stem));
        if (!named) x.removed = [...(x.removed || []), v.stem];
    }
}
// ---- what is chosen in each track, kept in this browser: the section, the clips in it, the channel and the panel shown ----
const CHOSEN = "studio.chosen";
function chosenKept() { try { return JSON.parse(localStorage.getItem(CHOSEN)) || {}; } catch (e) { return {}; } }
function keepChosen() {
    if (!state.piece) return;
    const all = chosenKept();
    all[`${state.track}/${state.version}`] = {section: state.chosen, id: songEntries()[state.chosen]?.id, stem: state.stem, kit: state.kit, picked: state.picked};
    try { localStorage.setItem(CHOSEN, JSON.stringify(all)); } catch (e) { /* not kept */ }
}
window.addEventListener("pagehide", keepChosen);
// On opening a track: as it was left, as far as the track still has it. `chosen` is a section asked for, or null.
function chooseAsLeft(chosen) {
    const was = chosenKept()[`${state.track}/${state.version}`] || {}, list = songEntries(), {piece} = state;
    const found = was.id ? list.findIndex((e) => e.id === was.id) : -1, left = found >= 0 ? found : was.section || 0;
    state.chosen = Math.max(0, Math.min(chosen ?? left, list.length - 1));
    state.stem = piece.stems.includes(was.stem) ? was.stem : piece.stems[0];
    state.kit = kits().some((k) => k.key === was.kit) ? was.kit : null;
    const picked = state.chosen === left ? (was.picked || []).filter((c) => piece.stems.includes(c.stem)) : [];
    state.picked = picked.length ? picked : null;   // (trimmed to what the section holds when it is drawn: `settle`)
    state.anchor = picked[0] || null;
}
async function open(track, version, chosen = null) {
    state.opening = (state.opening || 0) + 1;   // `strayed` does not look meanwhile
    try { return await openTrack(track, version, chosen); }
    finally { state.opening--; }
}
async function openTrack(track, version, chosen = null) {
    keepChosen();
    engine.stop();
    if (unsent.size && !await saveNotes()) throw new Error("The notes of the track that is open could not be saved.");
    status("Loading…");
    const session = await api(`/api/session?track=${encodeURIComponent(track)}&version=${encodeURIComponent(version)}`);
    const bundle = await (await fetch(session.files + "bundle.json")).json();
    const piece = readPiece(bundle, session.files);
    if (!state.catalogue) {
        state.catalogue = await api("/api/machines");
        for (const m of state.catalogue) if (m.face) groupPatches(m);
        saved.regroup();
    }
    piece.kitStems = new Set(kitsOf(piece, session.studio, session.machines, state.catalogue).flatMap((k) => k.stems));
    piece.kitMods = Object.fromEntries(kitsOf(piece, session.studio, session.machines, state.catalogue).flatMap((k) => k.voices.map((v) => [v.def, new Set(v.dials.filter((d) => d.mod).map((d) => d.name))])));
    state.kit = null;
    state.track = track; state.version = version; state.piece = piece; state.studio = session.studio;
    state.known = JSON.stringify(session.studio); state.diskText = null;   // what its file holds, for `strayed`
    state.base = session.base;
    state.idsSaved = !state.studio.sections || state.studio.sections.every((s) => s.id);
    if ((state.studio.rows || []).some((r) => r && isGroup(r) && !r.id)) state.idsSaved = false;
    state.unsaved = false;
    tagSections(state.studio.sections); tagGroups(state.studio.rows);
    steps.open(track, version, session.history, JSON.stringify(session.studio), session.machines);
    toWords(state.studio); // Kept with the next edit.
    state.machines = session.machines;
    lateOff();
    $("#instruments").hidden = false;
    $("#instruments").title = "The machines this track has: add one, take one out, or give its notes to another";
    state.from = "clip"; state.pasteAt = null;
    chooseAsLeft(chosen);
    await engine.load(piece, state.studio);
    location.hash = `${track}/${version}`;
    document.title = `${track} · ${version} · Playnode Studio`;
    nameTrack();
    $("#bpm").textContent = `${piece.bpm} BPM`;
    status("Saved");
    buildMixer();
    notepad.load(session.notes, `${track}/${version}`);
    try { await loadSounds(); } catch (e) { console.error(e); await tell(`Some of this track's sounds are missing. ${e.message}`); }
    changed();
}

// ---- the instruments: picked for a new track, and changed on one there is ----
const instruments = new Instruments($("#inst"), api, ask);
$("#instruments").addEventListener("click", pickInstruments);
async function pickInstruments() {
    if (!state.track) return;
    engine.stop();
    await save();
    const {track, version} = state;
    const did = await instruments.change(track, version, state.piece, state.studio, state.machines);
    if (did) await tryOpen(track, version);
}
const importItem = {label: "Import instrument…", run: () => pickInstruments()};

const stepList = new HistoryPanel($("#history-box"), {history: () => steps, go: (id) => goTo(() => id), toggled: (on) => $("#history").classList.toggle("on", on)});
$("#history").addEventListener("click", () => stepList.toggle());

const changes = new Changes($("#changes-box"), {piece: () => state.piece, studio: () => state.studio, edit: (label, fn) => {
    edit(label, fn);
    engine.applyMix(true);
}});
$("#changes").addEventListener("click", () => changes.show());

// ---- the arrangement ----
function songEntries() { return state.piece ? entries(state.piece, state.studio) : []; }
function ensureSections() {
    if (!state.studio.sections) state.studio.sections = entries(state.piece, state.studio);
    return state.studio.sections;
}

const timeline = new Timeline($("#timeline"), {
    piece: () => state.piece, studio: () => state.studio, chosen: () => state.chosen, picked: () => state.picked,
    silent: (stem) => silent(stem), colour: (stem) => colour(stem),
    choose: (i, jump) => choose(i, jump),
    settle: () => {
        // After an edit or an undo: keep the clips chosen to what the section now holds, and never show as
        // repeating what no longer does.
        if (!state.picked) return;
        const s = timeline.spans[state.chosen];
        const kept = s ? state.picked.filter((c) => c.from < s.bars && s.clips.has(c.stem)) : [];
        for (const c of kept) {
            c.bars = Math.min(c.bars, s.bars - c.from); c.loop = Math.min(c.loop, c.bars);
            if (!repeats(state.piece, s.notes.get(c.stem) || [], c, c.loop, timeline.pitches)) c.loop = c.bars;
        }
        state.picked = kept.length ? kept : null;
    },
    pick: (i, clips, how, pressed, spot) => {
        if (!clips.length) { timeline.draw(); return; } // A machine's group with none of its sounds on.
        state.kit = null;
        effects.mix = false; // The Effects tab goes with the channel chosen.
        if (inArrangement) state.from = "clip"; // Stopped, the playhead goes to it; not for an instrument chosen.
        // Clips of one section: the Notes tab shows theirs alone; the other panels follow the last one pressed.
        const here = i === state.chosen && state.picked;
        const over = (a, b) => a.stem === b.stem && a.from < b.from + b.bars && b.from < a.from + a.bars;
        // An edge pressed: several stay chosen if this is one of them.
        if (how === "keep" && here && here.some((c) => over(c, pressed))) { state.stem = pressed.stem; drawMixer(); drawDevice(); return; }
        let now = clips;
        if (how === "these") { /* Worked out by the Mixer, whose range goes on from the same strip. */ }
        else if (how === "range" && here && state.anchor) {
            // From the anchor to the one pressed, over the rows and the bars between them.
            const a = state.anchor, last = clips[clips.length - 1];
            now = timeline.clipsIn(i, timeline.rowOf(a.stem), timeline.rowOf(pressed.stem), Math.min(a.from, pressed.from), Math.max(a.from + a.bars, last.from + last.bars));
            now = [...now, ...clips.filter((c) => !now.some((x) => over(x, c)))]; // All of a group that ends it.
        } else {
            state.anchor = pressed && {...pressed, bars: clips[clips.length - 1].from + clips[clips.length - 1].bars - pressed.from};
            if (how === "toggle" && here) {
                const rest = state.picked.filter((c) => !clips.some((x) => over(x, c)));
                // Dropped if it was all chosen; else what was missing of it is added.
                now = clips.every((c) => state.picked.some((x) => over(x, c))) ? rest : [...rest, ...clips];
            }
        }
        if (!now.length) { timeline.draw(); return; } // The only one chosen stays.
        state.picked = now.map((c) => ({...c}));
        state.pasteAt = {id: songEntries()[i].id, bar: spot ?? Math.min(...now.map((c) => c.from))};
        notepad.kind = "instrument";
        if (now.some((c) => c.stem === pressed.stem)) state.stem = pressed.stem;
        else if (!now.some((c) => c.stem === state.stem)) state.stem = now[now.length - 1].stem;
        choose(i, false);
        drawMixer(); drawDevice();
    },
    sounds: (stem, always) => {
        // A row's head pressed: its dials, unless its notes or its effects are being looked at. A double click always opens them.
        if (always || !["#notes", "#effects"].some((x) => $(x).classList.contains("on"))) tab("device");
    },
    groupPressed: (g) => {
        // A machine's: its panel, by the rule for an instrument's dials; always when it is empty, since it has nothing else to show.
        const r = layout()[g];
        if (!r || !r.machine) return;
        state.kit = r.machine;
        if (!r.rows.length || !["#notes", "#effects"].some((x) => $(x).classList.contains("on"))) tab("device");
        drawDevice();
    },
    openNotes: (i, clips) => {
        state.from = "clip";
        if (!clips) state.pasteAt = null;
        state.picked = clips ? clips.map((c) => ({...c})) : null;
        if (clips) { state.stem = clips[0].stem; state.anchor = clips[0]; }
        notepad.kind = clips ? "instrument" : "section";
        choose(i, false); tab("notes");
    },
    layout, groupHead, newClips, resizer, rowMenu, clipMenu, sectionMenu, songMenu,
    moveRows: moveItems, called: (stem) => shown(stem),
    renameGroup,
    unfollow: () => setFollow(false),
    foldHeads: (on) => foldHeads(on),
    song: () => notepad.show("song"),
    noted: ({section, stem, group}) => notepad.has(group !== undefined ? `group-${layout()[group].id}` : stem ? `instrument-${stem}` : `section-${songEntries()[section].id}`),
    move: (from, to) => {
        state.chosen = to;
        edit("Move a section", () => { const secs = ensureSections(); secs.splice(to, 0, secs.splice(from, 1)[0]); });
    },
});
$("#zoom-in").addEventListener("click", () => timeline.zoomBy(1.6));
$("#zoom-out").addEventListener("click", () => timeline.zoomBy(1 / 1.6));
$("#zoom-fit").addEventListener("click", () => timeline.fit());
function setFollow(on) { timeline.follow = on; $("#follow").classList.toggle("on", on); }
$("#follow").addEventListener("click", () => setFollow(!timeline.follow));

// ---- the effects on the channels (effects.js) ----
const effectBank = {spec: null, problem: ""};
const effects = new Effects($("#effects"), {spec: () => effectBank.spec, problem: () => effectBank.problem, piece: () => state.piece, studio: () => state.studio,
    // A group chosen whole, as the mixer shows it, is what the tab is about, and not the first of its channels.
    stem: () => pickedGroup() || state.stem, channels: () => inOrder(layout()), returns: () => effectBank.returns, rename: (which) => renameReturn(which), groups: () => layout().filter((r) => isGroup(r) && r.id && r.rows.length).map((r) => ({key: groupKey(r), name: r.name, rows: r.rows})),
    // (A machine's group is in the session only once something of it is set.)
    keepGroups: () => { state.studio.rows = layout(); }, colour: (s) => isShared(s) ? "#b8b8c0" : colour(s), engine, begin, commit,
    choose: (stem) => { if (stem !== state.stem || pickedGroup()) pickStrips([stem]); effects.draw(); }, show: () => tab("effects"),
    entry: () => songEntries()[state.chosen], automate: (stem, key) => automate(stem, key)});
window.studio.effects = effects;
// With no effects to put on a channel there is no Effects tab, nor a place for them on the strips.
function noEffects(none) {
    document.body.classList.toggle("no-effects", none);
    if (none && $("#effects").classList.contains("on")) showTab("mixer");
}
api("/api/effects").then(async (e) => {
    const defs = await Promise.all(e.defs.map(async (url) => { const r = await fetch(url); if (!r.ok) throw new Error("Could not load the effects' synths"); return r.arrayBuffer(); }));
    effectBank.spec = e.devices;
    effectBank.returns = e.returns;
    noEffects(!Object.keys(e.devices).length);
    await engine.loadEffects(e.devices, defs);
}).catch((e) => { effectBank.problem = e.message; }).then(() => effects.draw());

// ---- the order of the instruments, and their groups (rows.js) ----
// The track's instruments, without those deleted.
function present() { const gone = removedOf(state.studio); return state.piece.stems.filter((s) => !gone.has(s)); }
const kits = () => state.piece ? kitsOf(state.piece, state.studio, state.machines, state.catalogue) : [];
function layout() { return state.piece ? readRows(present(), state.studio.rows, kits()) : []; }
const shownKit = () => kits().find((k) => k.key === state.kit) || kitOf(state.stem);
function setLayout(label, rows) {
    if (JSON.stringify(rows) === JSON.stringify(layout())) return;
    edit(label, (s) => { s.rows = rows; if (JSON.stringify(rows) === JSON.stringify(present())) delete s.rows; });
    engine.applyMix(); // A group's level goes with its instruments.
}
function moveItems(items, place) { setLayout(items.length > 1 || typeof items[0] === "number" ? "Move instruments" : `Move ${shown(items[0])}`, moveRows(layout(), items, place)); }
function pickedStems() { return state.picked ? inOrder(layout()).filter((s) => state.picked.some((c) => c.stem === s)) : []; }
// The group that is exactly these stems, or -1.
function groupOf(stems) { return !stems.length ? -1 : layout().findIndex((r) => isGroup(r) && r.rows.length === stems.length && stems.every((s) => r.rows.includes(s))); }
function pickedGroup() { const r = layout()[groupOf(pickedStems())]; return r && r.id && r.rows.length > 1 ? groupKey(r) : null; }
async function group() {
    const stems = pickedStems();
    if (!stems.length || groupOf(stems) >= 0) return;
    const name = await ask(`Name of the group for ${stems.map(shown).join(", ")}:`, {input: "Drums", ok: "Group"});
    if (name && name.trim()) setLayout("Group instruments", groupRows(layout(), stems, name.trim()));
}
function ungroup() {
    const g = groupOf(pickedStems());
    if (g < 0 || layout()[g].machine) return; // A machine's group is its own.
    const {name, rows: stems, level = 1, ...own} = layout()[g], rows = ungroupRows(layout(), g);
    edit(`Ungroup ${name}`, (s) => {
        // Its level and sends go into its instruments' own, and their curves, so that it sounds the same.
        for (const k of GROUP_SENDS) if (own[k]) for (const stem of stems) {
            mixOf(stem)[k] = engine.stripValues(stem)[k] + own[k];
            for (const e of s.sections || []) for (const p of (e.auto || {})[`mix.${stem}.${k}`] || []) p[1] += own[k];
        }
        if (level !== 1) for (const stem of stems) {
            mixOf(stem).level = engine.stripValues(stem).level * level;
            for (const e of s.sections || []) for (const p of (e.auto || {})[`mix.${stem}.level`] || []) p[1] *= level;
        }
        s.rows = rows;
    });
    engine.applyMix();
}
async function renameGroup(i) {
    const name = await ask("Name of the group:", {input: layout()[i].name});
    if (name && name.trim()) setLayout("Rename a group", layout().map((r, k) => k === i ? {...r, name: name.trim()} : r));
}
function fold(i, key = "folded") {
    // Only how the page looks: saved, but not a step of undo. The Mixer tab has its own ("mixFolded").
    state.studio.rows = layout().map((r, k) => { if (k !== i) return r; const {[key]: was, ...open} = r; return was ? open : {...open, [key]: true}; });
    scheduleSave();
    timeline.draw(); drawMixer();
}
function groupHead(i) {
    const {name, rows: stems, folded, machine} = layout()[i], head = document.createElement("div");
    head.innerHTML = `<button class="fold" type="button"></button><span class="n"></span><canvas class="scope"></canvas><canvas class="meter"></canvas><div class="ms"><button class="mute">M</button><button class="solo">S</button></div>`;
    const q = (x) => head.querySelector(x);
    head.dataset.stems = JSON.stringify(stems);
    q(".fold").textContent = folded ? "▸" : "▾";
    q(".fold").title = folded ? "Open the group" : "Fold the group to one row";
    q(".fold").setAttribute("aria-expanded", String(!folded));
    q(".fold").addEventListener("click", () => fold(i));
    q(".n").textContent = name;
    q(".mute").title = `Mute all of ${name} (saved with the track)`;
    q(".solo").title = `Solo all of ${name} (not saved)`;
    head.title = `${name}: ${stems.map(shown).join(", ") || "none of its sounds is on"}. Click to choose all of it, double click to rename it, drag to move it`;
    q(".mute").addEventListener("click", () => muteStems(stems, name));
    q(".solo").addEventListener("click", () => soloStems(stems));
    const level = knob(groupControl(i));
    level.classList.add("mini");
    level.addEventListener("click", (e) => e.stopPropagation());
    if (machine) { head.classList.add("machine"); head.classList.toggle("empty", !stems.length); }
    head.append(level);
    head.level = level;
    quietTips(head);
    return head;
}
// In the arrangement's rows nothing pops up over the names: what their tooltips would say is said in the toolbar instead.
function quietTips(head) {
    for (const el of [head, ...head.querySelectorAll("[title]")]) {
        if (!el.title) continue;
        el.dataset.says = el.title;
        if (el.matches("button")) el.ariaLabel = el.title;
        el.removeAttribute("title");
    }
}
{
    const hint = $("#arr-hint"), usual = hint.textContent, rowsBox = $("#timeline");
    const say = (e) => { const at = e.target.closest && e.target.closest(".tl-rows [data-says]"), text = (at && at.dataset.says) || usual; if (hint.textContent !== text) hint.textContent = text; };
    for (const t of ["pointerover", "pointermove"]) rowsBox.addEventListener(t, say); // (A row's own listener has written it by then.)
    rowsBox.addEventListener("pointerleave", () => { hint.textContent = usual; });
    // All of it on a tooltip of its own, only where there is no room for it.
    hint.addEventListener("pointerenter", () => { hint.title = hint.scrollWidth > hint.clientWidth ? hint.textContent : ""; });
}
// A group's level, which multiplies its instruments' own: a fader on their sum. Its Echo and Reverb are added to theirs: a send of their sum.
const GROUP_REST = {level: 1, echo: 0, verb: 0};
const ofGroup = (i, k) => layout()[i][k] ?? GROUP_REST[k];
function groupControl(i, k = "level") {
    const [, max] = STRIP[k], name = sendName(k), none = GROUP_REST[k], set = (v) => { state.studio.rows = layout().map((r, n) => { if (n !== i) return r; const {[k]: was, ...rest} = r; return v === none ? rest : {...rest, [k]: v}; }); };
    const label = `${name} of ${layout()[i].name}`;
    return {label: name, title: k === "level" ? `${label}: all of it together` : `${label}: how much of all of it is sent there, on top of what each of its instruments sends itself`, min: 0, max, value: ofGroup(i, k), set: true, fallback: none,
        onInput: (v) => { begin(); set(v); engine.applyMix(); showGroupLevels(); },
        onChange: () => commit(label),
        onReset: () => { edit(label, () => set(none)); engine.applyMix(); }};
}
function showGroupLevels() {
    for (const row of timeline.rows) if (row.group !== null) {
        const v = ofGroup(row.group, "level"), g = groupStrips.get(row.group);
        row.el.querySelector(".tl-head").level.update(v, true);
        if (g) { g.fader.update(v); g.val.textContent = v.toFixed(2); for (const k of GROUP_SENDS) g.sends[k].update(ofGroup(row.group, k), true); }
    }
}

// The Mixer tab's strips in the order of the rows, a group's in a box under its name: first the group's own channel, then
// its instruments' unless it is folded. Made again only when the layout changes, so a fader being dragged stays.
const groupStrips = new Map(); // A group's place in the layout -> {fader, val, meter, sends}.
let mixerShape = null;
function arrangeMixer() {
    const list = layout(), shape = shapeOf(list, "folded") + JSON.stringify(state.studio.names || {}), box = $("#mixer");
    if (shape === mixerShape) return;
    mixerShape = shape;
    groupStrips.clear();
    const scroll = box.scrollLeft;
    box.replaceChildren(...list.map((r, i) => {
        if (!isGroup(r)) return rows[r].strip;
        const el = document.createElement("div");
        el.className = "strip-group" + (r.mixFolded ? " folded" : "") + (r.machine ? " machine" : "");
        el.innerHTML = `<div class="group-name"><button class="fold" type="button"></button><span class="n"></span></div><div class="group-strips"></div>`;
        const f = el.querySelector(".fold"), name = el.querySelector(".group-name");
        f.textContent = r.mixFolded ? "▸" : "▾";
        f.title = r.mixFolded ? "Open the group" : "Fold the group to its own channel";
        f.setAttribute("aria-expanded", String(!r.mixFolded));
        f.addEventListener("click", (e) => { e.stopPropagation(); fold(i, "mixFolded"); });
        el.dataset.group = i;
        el.querySelector(".n").textContent = r.name;
        name.title = `${r.name}: ${r.rows.map(shown).join(", ")}. Click to choose all of it, double click to rename it, drag to move it; Ctrl+click or Shift+click for several`;
        const strip = groupStrip(i, r);
        for (const x of [name, strip]) {
            x.addEventListener("click", (e) => pickStrips(r.rows, e));
            x.addEventListener("contextmenu", (e) => {
                const some = pickedStems();
                if (!r.rows.every((s) => some.includes(s))) pickStrips(r.rows);
                rowMenu(e, "mixFolded");
            });
        }
        name.addEventListener("dblclick", (e) => { if (!e.target.closest("button") && !(e.shiftKey || e.ctrlKey || e.metaKey)) renameGroup(i); });
        el.querySelector(".group-strips").append(strip, ...(r.mixFolded ? [] : r.rows.map((s) => rows[s].strip)));
        return el;
    }), ...Object.values(returnStrips).map((r) => r.strip), ...(rows["(mix)"] ? [rows["(mix)"].strip] : []));
    box.scrollLeft = scroll;
}

// Strips chosen in the Mixer, by the rules of the list on the left: a click chooses these alone, Ctrl adds or drops them,
// and Shift chooses all from the last one pressed to these, in the order they stand in.
const clipsOfStems = (stems) => stems.flatMap((s) => timeline.spans[state.chosen].clips.get(s));
let mixAnchor = [];
function pickStrips(stems, e = {}) {
    if (e.shiftKey && state.picked && state.anchor) {
        const order = inOrder(layout()), from = mixAnchor[0] === state.anchor.stem ? mixAnchor : [state.anchor.stem];
        const at = [...from, ...stems].map((s) => order.indexOf(s)).filter((k) => k >= 0);
        timeline.ctx.pick(state.chosen, clipsOfStems(order.slice(Math.min(...at), Math.max(...at) + 1)), "these", clipsOfStems(stems)[0]);
        return;
    }
    mixAnchor = stems;
    const clips = clipsOfStems(stems);
    timeline.ctx.pick(state.chosen, clips, e.ctrlKey || e.metaKey ? "toggle" : "only", clips[0]);
}
// A drag with Ctrl or Shift: every strip it passes is chosen, with those that were. An open group's own channel counts only
// when nothing else is passed.
function sweepStrips(e, stems) {
    const box = $("#mixer"), left = box.scrollLeft, before = pickedStems();
    let some = null;
    const move = (ev) => {
        if (!some && Math.abs(ev.clientX - e.clientX) < 5) return;
        const x0 = e.clientX - (box.scrollLeft - left), lo = Math.min(x0, ev.clientX), hi = Math.max(x0, ev.clientX);
        const passed = [...box.querySelectorAll(".strip:not(.desk, .return)")].filter((s) => { const b = s.getBoundingClientRect(); return b.right > lo && b.left < hi; });
        const own = passed.filter((s) => s.dataset.stem || s.closest(".strip-group.folded")).flatMap((s) => s.dataset.stem ? [s.dataset.stem] : JSON.parse(s.dataset.stems));
        some = [...new Set([...before, ...(own.length ? own : stems)])];
        showChosen(some);
    };
    const done = (ev) => {
        window.removeEventListener("pointermove", move);
        for (const t of ["pointerup", "pointercancel"]) window.removeEventListener(t, done);
        if (!some) return; // Only pressed: the click chooses.
        eatClick();
        if (ev.type === "pointercancel") { drawMixer(); return; }
        mixAnchor = stems;
        timeline.ctx.pick(state.chosen, clipsOfStems(inOrder(layout()).filter((s) => some.includes(s))), "only", clipsOfStems(stems)[0]);
    };
    window.addEventListener("pointermove", move);
    for (const t of ["pointerup", "pointercancel"]) window.addEventListener(t, done);
}
// The click that ends a drag chooses nothing.
function eatClick() {
    const eat = (c) => { c.stopPropagation(); c.preventDefault(); };
    window.addEventListener("click", eat, {capture: true, once: true});
    setTimeout(() => window.removeEventListener("click", eat, true), 0);
}
// Which strips are lit: those chosen, or for a group chosen whole its own strip alone (but in a group of one, where the two
// cannot be told apart, both); with the whole section chosen, the last one pressed.
function showChosen(some) {
    const lit = (stems) => some.length > 0 && stems.every((s) => some.includes(s));
    document.querySelectorAll(".strip.group").forEach((el) => el.classList.toggle("chosen", lit(JSON.parse(el.dataset.stems))));
    const within = new Set(layout().filter((r) => isGroup(r) && r.rows.length > 1 && lit(r.rows)).flatMap((r) => r.rows));
    for (const stem of state.piece.stems) if (rows[stem]) rows[stem].strip.classList.toggle("chosen", some.length ? some.includes(stem) && !within.has(stem) : stem === state.stem);
}

// The wheel moves along the strips when they do not all fit across; with a scroll bar up and down as well, it goes that way.
$("#mixer").addEventListener("wheel", (e) => {
    const box = $("#mixer");
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    if (box.scrollHeight > box.clientHeight + 1 || box.scrollWidth <= box.clientWidth + 1) return;
    e.preventDefault();
    box.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? box.clientWidth : 1);
}, {passive: false});

// A strip or a group dragged in the Mixer: the order is that of the rows in the arrangement, so it moves there too, by the
// same rules (timeline.js, `dragRows`): with the other chosen ones if it is one of them, and a group beside groups only.
$("#mixer").addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !state.piece || e.target.closest("button, .knob, .fader")) return;
    const box = $("#mixer"), strip = e.target.closest(".strip"), at = e.target.closest(".strip-group"), stem = strip && strip.dataset.stem;
    if (!stem && !at) return; // The desk, or the empty part of the panel.
    if (e.shiftKey || e.ctrlKey || e.metaKey) { sweepStrips(e, stem ? [stem] : layout()[Number(at.dataset.group)].rows); return; }
    const list = layout(), own = stem ? null : Number(at.dataset.group), x0 = e.clientX, y0 = e.clientY;
    const chosen = pickedStems(), all = (stems) => stems.every((s) => chosen.includes(s));
    const home = stem ? list.find((r) => isGroup(r) && r.rows.includes(stem)) : null;
    // As they are seen: a group chosen whole goes as one.
    let items = [stem ?? own];
    if (all(stem ? [stem] : list[own].rows) && !(home && all(home.rows))) items = list.flatMap((r, i) => isGroup(r) ? (all(r.rows) ? [i] : r.rows.filter((s) => chosen.includes(s))) : chosen.includes(r) ? [r] : []);
    const groups = items.some((x) => typeof x === "number");
    const moving = items.map((x) => typeof x === "number" ? box.querySelector(`.strip-group[data-group="${x}"]`) : rows[x].strip);
    let line = null, place = null, last = e, frame = 0;
    const unmark = () => box.querySelectorAll(".drop-into").forEach((el) => el.classList.remove("drop-into"));
    const seek = () => {
        unmark();
        const x = last.clientX, tops = [...box.children].filter((el) => !el.matches(".desk, .return"));
        const show = (px, el) => { const b = el.getBoundingClientRect(), p = box.getBoundingClientRect(); line.hidden = px < p.left || px > p.right; Object.assign(line.style, {left: px - 1.5 + "px", top: Math.max(b.top, p.top) + "px", height: Math.min(b.bottom, p.bottom) - Math.max(b.top, p.top) + "px"}); };
        const beside = (el, by) => { const b = el.getBoundingClientRect(), after = x > b.left + b.width / 2; place = {by, after}; show(after ? b.right + 2 : b.left - 2, el); };
        // The one under the pointer, or the nearest: past the last is the end.
        const el = tops.find((t) => x < t.getBoundingClientRect().right + 2) || tops[tops.length - 1], b = el.getBoundingClientRect();
        if (!el.dataset.group) { beside(el, el.dataset.stem); return; }
        const i = Number(el.dataset.group), folded = el.classList.contains("folded");
        if (groups || x > b.right + 2) { beside(el, i); return; }
        const inner = [...el.querySelectorAll(".strip")], first = inner[0].getBoundingClientRect();
        if (x < first.left + first.width * 0.3) { place = {by: i, after: false}; show(b.left - 2, el); return; }
        if (folded && x > first.left + first.width * 0.7) { place = {by: i, after: true}; show(b.right + 2, el); return; }
        el.classList.add("drop-into");
        if (folded) { place = {into: i, end: true}; line.hidden = true; return; }
        const over = inner.find((s) => x < s.getBoundingClientRect().right + 2) || inner[inner.length - 1];
        if (over === inner[0]) { place = {into: i, end: false}; show(first.right + 2, over); return; }
        beside(over, over.dataset.stem);
    };
    const aim = () => seek();
    // Held near either side, the strips move along under it; the desk covers the right.
    const roll = () => {
        const p = box.getBoundingClientRect(), desk = box.querySelector(".desk"), end = desk ? desk.getBoundingClientRect().left : p.right, was = box.scrollLeft;
        const left = last.clientX - (p.left + 30), right = last.clientX - (end - 20);
        box.scrollLeft += left < 0 ? Math.max(-14, left / 2) : right > 0 ? Math.min(14, right / 2) : 0;
        if (box.scrollLeft !== was) aim();
        frame = requestAnimationFrame(roll);
    };
    const move = (ev) => {
        last = ev;
        if (!line) {
            if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
            line = document.createElement("div");
            line.className = "mix-drop";
            document.body.append(line);
            box.setPointerCapture(e.pointerId);
            document.body.classList.add("panning");
            for (const el of moving) el.classList.add("moving");
            window.addEventListener("keydown", key, true);
            frame = requestAnimationFrame(roll);
        }
        aim();
    };
    const done = (ev) => {
        for (const t of ["pointerup", "pointercancel"]) window.removeEventListener(t, done);
        window.removeEventListener("pointermove", move);
        if (!line) return; // Only pressed: the click chooses it.
        window.removeEventListener("keydown", key, true);
        cancelAnimationFrame(frame);
        unmark();
        line.remove();
        document.body.classList.remove("panning", "no-drop");
        for (const el of moving) el.classList.remove("moving");
        eatClick();
        if (ev.type === "pointerup" && place) moveItems(items, place);
    };
    const key = (ev) => { ev.stopPropagation(); ev.preventDefault(); if (ev.key === "Escape") done(ev); };
    window.addEventListener("pointermove", move);
    for (const t of ["pointerup", "pointercancel"]) window.addEventListener(t, done);
});
function groupStrip(i, r) {
    const strip = document.createElement("div");
    strip.className = "strip group";
    strip.dataset.stems = JSON.stringify(r.rows);
    strip.title = `All of ${r.name} together. Double click ${r.machine ? "for its panel" : "to rename it"}`;
    strip.innerHTML = `<div class="n">Group</div><div class="strip-knobs"></div><div class="strip-level"><canvas class="meter"></canvas></div><div class="val"></div>
        <div class="ms"><button class="mute">M</button><button class="solo">S</button></div>`;
    const fd = fader(groupControl(i)), q = (x) => strip.querySelector(x);
    fd.addEventListener("click", (e) => e.stopPropagation());
    q(".strip-level").prepend(fd);
    q(".mute").title = `Mute all of ${r.name} (saved with the track)`;
    q(".solo").title = `Solo all of ${r.name} (not saved)`;
    q(".mute").addEventListener("click", (e) => { e.stopPropagation(); muteStems(r.rows, r.name); });
    q(".solo").addEventListener("click", (e) => { e.stopPropagation(); soloStems(r.rows); });
    const sends = {};
    for (const k of GROUP_SENDS) {
        const kn = sends[k] = knob(groupControl(i, k));
        toSend(kn, k, `How much of all of ${r.name.replaceAll("%", "")} goes to %, on top of what each of its instruments sends itself.`);
        kn.addEventListener("click", (e) => e.stopPropagation());
        q(".strip-knobs").append(kn);
    }
    if (r.id && r.rows.length) q(".n").after(effects.slot(groupKey(r)));
    // Its machine's panel, or, of a group made by hand, its name.
    strip.addEventListener("dblclick", (e) => { if (opens(e)) r.machine ? showPanel(r.machine) : renameGroup(i); });
    groupStrips.set(i, {fader: fd, val: q(".val"), meter: q(".meter"), sends});
    return strip;
}
function muteStems(stems, name) {
    if (!stems.length) return;
    const on = !stems.every((s) => engine.stripValues(s).mute);
    edit(`${on ? "Mute" : "Unmute"} ${name}`, () => { for (const s of stems) { const m = mixOf(s); if (on) m.mute = true; else delete m.mute; tidyMix(s); } });
    engine.applyMix();
}
function soloStems(stems) {
    const on = !stems.every((s) => engine.solo.has(s));
    for (const s of stems) on ? engine.solo.add(s) : engine.solo.delete(s);
    engine.applyMix();
    timeline.draw(); drawMixer();
}

// ---- a machine with a panel of its own (paneldunt.js) ----
function showPanel(key) {
    state.kit = key; tab("device"); drawDevice();
}
// Its sounds turned on or off, any number of them. Off, one is a deleted instrument whose notes and dials are kept.
function turnVoices(kit, stems, on) {
    const gone = removedOf(state.studio), some = stems.filter((s) => gone.has(s) === on);
    if (!some.length) return;
    const one = some.length === 1 ? kit.voices.find((v) => v.stem === some[0]) : null;
    begin();
    state.kit = kit.key;
    state.studio.removed = on ? state.studio.removed.filter((s) => !some.includes(s)) : [...gone, ...some];
    if (!state.studio.removed.length) delete state.studio.removed;
    state.studio.rows = layout(); // With the group's level, which multiplies the levels of those in it.
    if (on && one) { state.stem = one.stem; state.picked = null; }
    commit(`${one ? voiceTitle(one, state.piece, state.studio) : `${some.length} sounds`} of ${kit.title} ${on ? "on" : "off"}`);
    engine.applyMix();
    engine.syncEffects();
    engine.again();
    if (on && one && !engine.playing) hearVoice(one);
}
function hearVoice(v) {
    if (state.piece.sounds.some((x) => x.stem === v.stem && x.def === v.def)) engine.audition([0, v.def, v.stem, {amp: 1}, null, null]);
}
const kitOf = (stem) => kits().find((k) => k.stems.includes(stem));
// A channel's name in the list and the mixer: its own, or the one it was given.
function shown(stem) {
    if (channelName(state.studio, stem) !== stem) return channelName(state.studio, stem);
    const v = kitOf(stem)?.voices.find((x) => x.stem === stem), t = v && ["cowbell", "cymbal"].includes(v.voice) ? voiceTitle(v, state.piece, state.studio) : "";
    return t && t !== v.title ? t.toLowerCase() + stem.slice(v.voice.length) : stem;
}
// Another name for a channel; with none typed, its own again.
async function renameChannel(stem) {
    const was = shown(stem), own = channelName(state.studio, stem) !== stem, name = await ask(own ? `Name of the channel (empty it for its own, ${stem}):` : "Name of the channel:", {input: was, ok: "Rename"});
    if (name !== null && name.trim() !== was) edit(`Rename ${was}`, (s) => nameChannel(s, stem, name.trim().slice(0, 24)));
}
function rename() { // Whenever the mixer or the panel is drawn, since a kit may have made one the other.
    for (const r of Object.values(rows)) if (r.named) r.named();
}
// For the menu of a machine's group.
function kitItems(key) {
    const kit = kits().find((k) => k.key === key), gone = removedOf(state.studio);
    if (!kit) return [];
    return [{label: `Panel of ${kit.title}`, run: () => showPanel(key)}, null, ...kit.voices.map((v) => ({label: voiceTitle(v, state.piece, state.studio), on: !gone.has(v.stem), run: () => turnVoices(kit, [v.stem], gone.has(v.stem))})), null,
        {label: "All on", off: kit.stems.every((s) => !gone.has(s)), run: () => turnVoices(kit, kit.stems, true)}, {label: "All off", off: kit.stems.every((s) => gone.has(s)), run: () => turnVoices(kit, kit.stems, false)}];
}

// ---- the right button's menus (menu.js) ----
// The browser's own never opens, anywhere on the page.
window.addEventListener("contextmenu", (e) => e.preventDefault());
// What is chosen, by name: an instrument, a group, or how many.
function chosenName(stems) {
    const g = groupOf(stems);
    return g >= 0 ? layout()[g].name : stems.length === 1 ? shown(stems[0]) : `${stems.length} instruments`;
}
function soundItems(stems) {
    const name = chosenName(stems);
    return [{label: `Mute ${name}`, on: stems.every((s) => engine.stripValues(s).mute), run: () => muteStems(stems, name)},
        {label: `Solo ${name}`, on: stems.every((s) => engine.solo.has(s)), run: () => soloStems(stems)}];
}
function groupItems(stems, key = "folded") {
    const rows = layout(), whole = groupOf(stems), out = [];
    if (whole >= 0 && rows[whole].machine) return [{label: "Rename group…", run: () => renameGroup(whole)}, {label: rows[whole][key] ? "Open group" : "Fold group", run: () => fold(whole, key)}, null, ...kitItems(rows[whole].machine)];
    if (whole >= 0) return [{label: "Rename group…", run: () => renameGroup(whole)}, {label: rows[whole][key] ? "Open group" : "Fold group", run: () => fold(whole, key)}, {label: "Ungroup", key: "Ctrl+Shift+G", run: ungroup}];
    out.push({label: "Group…", key: "Ctrl+G", run: group});
    rows.forEach((r, i) => { if (isGroup(r) && !stems.every((s) => r.rows.includes(s))) out.push({label: `Move into ${r.name}`, run: () => setLayout(`Move into ${r.name}`, moveRows(layout(), stems, {into: i, end: true}))}); });
    const home = rows.findIndex((r) => isGroup(r) && stems.every((s) => r.rows.includes(s)));
    if (home >= 0) out.push({label: `Take out of ${rows[home].name}`, run: () => setLayout(`Take out of ${rows[home].name}`, moveRows(layout(), stems, {by: home, after: true}))});
    return out;
}
// ---- deleting an instrument ----
// It is only marked ("removed" in studio.json, track.js): its notes, dials and level stay there, so it can be brought back.
function deleteStems(stems) {
    const order = inOrder(layout()), at = order.indexOf(stems[0]), left = order.filter((s) => !stems.includes(s));
    if (!left.length) return;
    const name = chosenName(stems);
    state.stem = left[Math.min(at, left.length - 1)];
    state.picked = null;
    begin();
    state.studio.removed = [...removedOf(state.studio), ...stems];
    commit(`Delete ${name}`);
    engine.applyMix();
}
function bringBack(stem) {
    begin();
    state.studio.removed = state.studio.removed.filter((s) => s !== stem);
    if (!state.studio.removed.length) delete state.studio.removed;
    state.stem = stem;
    commit(`Bring back ${shown(stem)}`);
    engine.applyMix();
}
// After any edit, undo or redo: nothing deleted stays chosen, or alone (which would silence everything else).
function leaveRemoved() {
    if (!state.piece) return;
    const here = new Set(present());
    if (!here.has(state.stem)) state.stem = inOrder(layout())[0];
    if (state.picked) { state.picked = state.picked.filter((c) => here.has(c.stem)); if (!state.picked.length) state.picked = null; }
    if (state.anchor && !here.has(state.anchor.stem)) state.anchor = null;
    const alone = [...engine.solo].filter((s) => !here.has(s));
    if (alone.length) { alone.forEach((s) => engine.solo.delete(s)); engine.applyMix(); }
}
function deleteItem(stems) {
    const kit = stems.length && kitOf(stems[0]);
    if (kit && stems.every((s) => kit.stems.includes(s))) return {label: `Turn off ${chosenName(stems)}`, run: () => turnVoices(kit, stems, false)};
    const all = stems.length >= inOrder(layout()).length, group = groupOf(stems) >= 0 && stems.length > 1;
    return {label: `Delete ${chosenName(stems)}${group ? ` and its ${stems.length} instruments` : ""}`, danger: true, off: all, run: () => deleteStems(stems)};
}
// ---- making and deleting clips ----
// New clips with nothing in them, each {stem, from, bars} in an empty stretch of the section: chosen, with their notes open.
function newClips(i, places) {
    places = places.filter((c) => c.bars > 1e-6);
    if (!places.length) return;
    edit(places.length > 1 ? "New clips" : "New clip", () => {
        const s = ensureSections()[i];
        s.clips = [...(s.clips || []), ...places.map(({stem, from, bars}) => ({stem, from, bars}))];
    });
    timeline.ctx.openNotes(i, places.map((c) => timeline.spans[i].clips.get(c.stem).find((x) => x.from === c.from)));
    drawMixer(); drawDevice();
}
// The clips chosen that are there to delete: not the empty stretches.
function pickedClips() {
    const s = timeline.spans && timeline.spans[state.chosen];
    if (!s || !state.picked) return [];
    return state.picked.filter((p) => s.clips.get(p.stem).some((c) => !c.empty && c.from < p.from + p.bars && p.from < c.from + c.bars));
}
// An edge of a clip being dragged (timeline.js, `resize`), with that of every other chosen clip that starts or ends at the
// same place. Past the end (or start) of its section it goes on into the next, as a clip of its own there: a section holds
// its own notes and can be moved by itself. Each step is worked out from the song as it was, so going back and forth loses nothing.
function resizer(i, clip, side) {
    begin();
    const edge = (c) => side === "end" ? c.from + c.bars : c.from, s = timeline.spans[i];
    const spans = timeline.spans.map(({start, bars}) => ({start, bars})), ends = spans.map((x) => x.start + x.bars);
    const was = [...songEntries()], read = new Map(), notesOf = (k) => { if (!read.has(k)) read.set(k, entryNotes(state.piece, was[k])); return read.get(k); };
    const targets = [clip];
    for (const p of state.picked || []) {
        const c = s.clips.get(p.stem).find((x) => !x.empty && x.from === p.from && x.bars === p.bars);
        if (c && !targets.some((t) => t.stem === c.stem) && Math.abs(edge(c) - edge(clip)) < 1e-6) targets.push(c);
    }
    let wrote = new Set(), moved = false;
    const back = () => {
        const old = JSON.parse(state.pending);
        for (const k of Object.keys(state.studio)) delete state.studio[k];
        Object.assign(state.studio, old);
    };
    const show = (list) => { state.picked = list.map(({stem, from, bars, loop}) => ({stem, from, bars, loop})); state.anchor = state.picked[0]; timeline.draw(); editor.refresh(); };
    return {
        to(bar) {
            const next = new Map(), now = [];
            wrote = new Set();
            moved = false;
            for (const c of targets) {
                const A = s.start + c.from, B = A + c.bars, [a, b] = repeatedTo({...c, from: A}, side, bar, ends);
                if (Math.abs(a - A) < 1e-6 && Math.abs(b - B) < 1e-6) { now.push(c); continue; }
                moved = true;
                spans.forEach((x, k) => {
                    const from = Math.max(0, a - x.start), to = Math.min(x.bars, b - x.start), by = s.start - x.start;
                    if (to - from < 1e-6) return;
                    if (!next.has(k)) next.set(k, {notes: notesOf(k).notes, clips: was[k].clips || []});
                    const source = k === i ? notesOf(i).notes : notesOf(i).notes.filter((n) => n[2] === c.stem).map((n) => [n[0] + by * 4, ...n.slice(1)]);
                    const r = resized(state.piece, next.get(k).notes, next.get(k).clips, {...c, from: c.from + by}, from, to, source);
                    next.set(k, r);
                    if (r.wrote) wrote.add(k);
                    if (k === i) now.push({stem: c.stem, from, bars: to - from, loop: Math.min(c.loop, to - from)});
                });
            }
            if (!moved) { back(); show(targets); return; }
            state.studio.sections = was.map((e, k) => !next.has(k) ? e : {...e, ...(wrote.has(k) ? {notes: JSON.parse(JSON.stringify(next.get(k).notes))} : {}), clips: next.get(k).clips});
            show(now);
        },
        async end(keep) {
            const lost = [...wrote].reduce((n, k) => n + notesOf(k).lost, 0);
            if (keep && moved && lost && !await ask(`This writes out the notes of ${wrote.size > 1 ? `${wrote.size} sections` : "the section"}, which drops ${lost} change${lost > 1 ? "s" : ""} made while notes sound (slides) there. Undo brings them back.`, {ok: "Go on"})) keep = false;
            if (keep && moved) { commit(targets.length > 1 ? `Repeat ${targets.length} clips` : `Repeat a clip of ${shown(clip.stem)}`); return; }
            back(); cancel(); show(targets);
        },
    };
}
async function deleteClips() {
    const clips = pickedClips(), i = state.chosen;
    if (!clips.length) return;
    const entry = songEntries()[i], {notes, lost} = entryNotes(state.piece, entry);
    const inside = (n) => clips.some((c) => c.stem === n[2] && q(n[0]) >= c.from * 4 - 1e-6 && q(n[0]) < (c.from + c.bars) * 4 - 1e-6);
    const some = notes.some(inside);
    if (some && lost && !await ask(`Deleting this writes out the section's notes, which drops ${lost} change${lost > 1 ? "s" : ""} made while notes sound (slides) in it. Undo brings them back.`, {ok: "Delete"})) return;
    edit(clips.length > 1 ? `Delete ${clips.length} clips` : `Delete a clip of ${shown(clips[0].stem)}`, () => {
        const s = ensureSections()[i];
        if (some) s.notes = notes.filter((n) => !inside(n));
        if (s.clips) s.clips = s.clips.filter((m) => !clips.some((c) => c.stem === m.stem && m.from < c.from + c.bars && c.from < m.from + m.bars));
        if (s.clips && !s.clips.length) delete s.clips;
    });
}
// ---- copying and pasting clips ----
// What is chosen is copied as it is outlined: several clips keep their places beside each other, and a group is all of its
// instruments, with their silences. With no clip chosen it is the whole section. Each goes back to its own instrument.
function copyClips() {
    const s = timeline.spans && timeline.spans[state.chosen];
    if (!s) return false;
    const clips = state.picked || inOrder(layout()).flatMap((stem) => s.clips.get(stem));
    const real = clips.map((p) => ({...p, empty: !s.clips.get(p.stem).some((c) => !c.empty && c.from < p.from + p.bars && p.from < c.from + c.bars)}));
    if (real.every((c) => c.empty)) return false;
    const id = songEntries()[state.chosen].id;
    state.copied = {track: state.track, version: state.version, id, ...copied(readNotes(state.piece, s.entry), real)};
    state.pasteAt = {id, bar: state.copied.from + state.copied.bars}; // Pasted at once, it goes straight after.
    editor.clip = null; // One clipboard: these, or notes copied in the Notes tab.
    return true;
}
const canPaste = () => !!state.copied && state.copied.track === state.track && state.copied.version === state.version;
function pasteName() {
    const some = canPaste() ? state.copied.parts.filter((p) => !p.empty) : [], stems = [...new Set(some.map((p) => p.stem))];
    return !some.length ? "Paste" : some.length === 1 ? `Paste the clip of ${shown(stems[0])} here` : `Paste ${some.length} clips${stems.length === 1 ? ` of ${shown(stems[0])}` : ""} here`;
}
// `at` is {i, bar}, a section and a bar of it; without it, where was last pressed, or after what was last copied or pasted.
async function pasteClips(at = null) {
    if (!canPaste()) return;
    const list = songEntries(), c = state.copied, spans = timeline.spans;
    if (!at) {
        const k = state.pasteAt ? list.findIndex((e) => e.id === state.pasteAt.id) : -1;
        at = k >= 0 ? {i: k, bar: state.pasteAt.bar} : {i: state.chosen, bar: state.picked ? Math.min(...state.picked.map((x) => x.from)) : 0};
    }
    // Onto the very clips it was copied from would change nothing: after them.
    if (list[at.i].id === c.id && Math.abs(at.bar - c.from) < 1e-6 && c.parts.some((p) => !p.empty && (spans[at.i].clips.get(p.stem) || []).some((x) => !x.empty && x.from < c.from + p.from + p.bars && c.from + p.from < x.from + x.bars))) at = {...at, bar: at.bar + c.bars};
    const here = new Set(present()), parts = c.parts.filter((p) => here.has(p.stem)), start = spans[at.i].start + at.bar;
    if (!parts.length) return tell("The instruments of the copied clips have been deleted.");
    const sounds = new Set(state.piece.sounds.map((s) => s.key)), old = parts.find((p) => p.notes.some((n) => !isWord(n) && !sounds.has(n[1] + "|" + n[2])));
    if (old) return tell(`The sound of ${shown(old.stem)} has been changed since its clip was copied. Copy it again to paste it.`);
    if (start > timeline.bars - 1e-6) return tell("There is no room after the end of the song. Add a section there first, or choose another place to paste.");
    // It goes on into the sections after, as a clip repeated by its edge does; past the end of the song it is cut.
    const next = new Map(), picked = [], first = spans.findIndex((s) => start < s.start + s.bars - 1e-6);
    let lost = 0;
    spans.forEach((s, k) => {
        const was = entryNotes(state.piece, list[k]);
        let r = {notes: was.notes, clips: list[k].clips || []}, wrote = false, any = false;
        for (const p of parts) {
            r = pasted(r.notes, r.clips, p, start - s.start, s.bars);
            if (!r.put) continue;
            any = true;
            wrote = wrote || r.wrote;
            if (k === first) picked.push(r.put);
        }
        if (any) next.set(k, {notes: wrote ? r.notes : null, clips: r.clips});
        if (wrote) lost += was.lost;
    });
    if (lost && !await ask(`This writes out the notes of the section${next.size > 1 ? "s" : ""} pasted into, which drops ${lost} change${lost > 1 ? "s" : ""} made while notes sound (slides) there. Undo brings them back.`, {ok: "Paste"})) return;
    const count = parts.filter((p) => !p.empty).length;
    edit(count === 1 ? `Paste a clip of ${shown(parts.find((p) => !p.empty).stem)}` : `Paste ${count} clips`, () => {
        const secs = ensureSections();
        for (const [k, r] of next) {
            if (r.notes) secs[k].notes = r.notes;
            if (r.clips.length) secs[k].clips = r.clips; else delete secs[k].clips;
        }
        if (!picked.length) return;
        state.chosen = first;
        state.picked = picked;
        state.anchor = {...picked[0]};
        if (!picked.some((p) => p.stem === state.stem)) state.stem = picked[0].stem;
    });
    state.pasteAt = {id: songEntries()[first].id, bar: start - spans[first].start + c.bars}; // Again: after this one.
    timeline.reveal(start);
}
function duplicateClips() { if (copyClips()) return pasteClips(); }
const copyItem = () => ({label: pickedClips().length > 1 ? `Copy ${pickedClips().length} clips` : "Copy clip", key: "Ctrl+C", off: !pickedClips().length, run: copyClips});

function clipItems(i, bar) {
    const bars = (n) => `${Math.round(n * 100) / 100} bar${n === 1 ? "" : "s"}`, clips = pickedClips(), out = [];
    // Whatever is chosen and still empty.
    const s = timeline.spans[i], free = state.picked.flatMap((p) => s.clips.get(p.stem).filter((c) => c.empty && c.from < p.from + p.bars && p.from < c.from + c.bars));
    const near = free.filter((c) => bar >= c.from && bar < c.from + c.bars).map((c) => timeline.room(c, bar));
    const name = (list) => list.length > 1 ? `New clips (${list.length})` : `New clip (${bars(list[0].bars)})`;
    if (near.length) out.push({label: name(near), run: () => newClips(i, near)});
    if (free.length && (free.length !== near.length || free.some((c, k) => c.bars > near[k].bars))) out.push({label: free.length > 1 ? `New clips in all the space (${free.length})` : `New clip in all the space (${bars(free[0].bars)})`, run: () => newClips(i, free)});
    if (clips.length) out.push({label: clips.length > 1 ? `Delete ${clips.length} clips` : "Delete clip", key: "Del", danger: true, run: deleteClips});
    return out;
}
function rowMenu(e, key) {
    const empty = typeof key === "object" && key.group !== null && !key.stems.length ? layout()[key.group] : null;
    if (empty) { showMenu(e, [...kitItems(empty.machine), null, importItem]); return; }
    const stems = pickedStems();
    showMenu(e, [copyItem(), null, {label: "Show notes", run: () => tab("notes")}, stems.length === 1 && {label: "Show instrument", run: () => tab("device")}, stems.length === 1 && {label: "Rename…", run: () => renameChannel(stems[0])}, metersItem(stems), ...changeSoundItems(e, stems), null, ...soundItems(stems), null, ...groupItems(stems, typeof key === "string" ? key : undefined), null, importItem, deleteItem(stems)]);
}
function clipMenu(e, i, bar, spot) {
    const stems = pickedStems();
    showMenu(e, [copyItem(), {label: pasteName(), key: "Ctrl+V", off: !canPaste(), run: () => pasteClips({i, bar: spot})},
        {label: pickedClips().length > 1 ? "Duplicate clips" : "Duplicate clip", key: "Ctrl+D", off: !pickedClips().length, run: duplicateClips}, null, ...clipItems(i, bar), null, {label: "Show notes", run: () => tab("notes")}, {label: "Show every instrument's notes", run: () => { state.picked = null; choose(i, false); tab("notes"); }},
        {label: `Play from ${timeline.spans[i].name}`, run: () => playFrom(i)}, ...changeSoundItems(e, stems), null,
        ...(editor.canShift() ? [{label: "Octave up", run: () => editor.shiftShown(1)}, {label: "Octave down", run: () => editor.shiftShown(-1)}, null] : []), ...soundItems(stems), null, ...groupItems(stems)]);
}
function sectionMenu(e, i) {
    state.picked = null;
    state.pasteAt = null;
    notepad.kind = "section";
    choose(i, false);
    const act = (name) => () => sectionAct(name);
    showMenu(e, [{label: "Play from here", run: () => playFrom(i)}, {label: "Show notes", run: () => tab("notes")}, null,
        {label: "Copy all its clips", key: "Ctrl+C", run: copyClips}, {label: pasteName(), key: "Ctrl+V", off: !canPaste(), run: () => pasteClips({i, bar: 0})}, null,
        {label: "New section after…", run: act("new")}, {label: "Duplicate", run: act("dup")}, {label: "Rename…", run: act("rename")}, {label: "Off", on: timeline.spans[i].off, run: act("toggle")}, null,
        {label: "Delete…", danger: true, off: songEntries().length <= 1, run: act("delete")}]);
}
function songMenu(e, heads = false) {
    // `heads`: opened under the instruments' names, where what is lit there can be deleted too.
    const some = pickedStems(), lit = !heads ? [] : some.length ? some : timeline.rows.some((r) => r.stem === state.stem) ? [state.stem] : [];
    showMenu(e, [importItem, null, {label: "Fit the whole song", off: timeline.zoom === null, run: () => timeline.fit()}, {label: "Follow", on: timeline.follow, run: () => setFollow(!timeline.follow)}, null,
        ...[...removedOf(state.studio)].filter((s) => state.piece.stems.includes(s) && !state.piece.kitStems.has(s)).map((s) => ({label: `Bring back ${shown(s)}`, run: () => bringBack(s)})), null, lit.length > 0 && deleteItem(lit)]);
}
function playFrom(i) { engine.playing ? engine.jump(i) : play({entry: i, beat: 0}); }
function play(at = head()) { engine.play(at.entry, at.beat).catch(engineFailed); }
// Where the playhead is: where the music is, or was paused, or else where Play will start. That is the chosen clips'
// first bar (or the chosen section's), unless the song has ended or Stop was pressed twice (`state.from`): then the start.
function head() {
    const last = songEntries().length - 1;
    if (engine.playing) { const h = engine.heard(); return {entry: Math.min(h.entry, last), beat: h.beat || 0}; }
    if (engine.paused) return {...engine.paused, entry: Math.min(engine.paused.entry, last)};
    if (state.from === "start") return {entry: 0, beat: 0};
    return {entry: Math.min(state.chosen, last), beat: state.picked ? Math.min(...state.picked.map((c) => c.from)) * 4 : 0};
}
function playPause() {
    if (engine.ended) play({entry: 0, beat: 0});
    else engine.playing ? engine.pause() : play();
}
function stop() {
    // Back to the clip; pressed again, or once the song has ended, to the start of the song.
    state.from = !engine.ended && (engine.playing || engine.paused || engine.turn) ? "clip" : "start";
    engine.stop();
    showHead = true;
}
let showHead = false;
engine.on((type) => { if (type === "end") { state.from = "start"; showHead = true; } });
$("#group").addEventListener("click", () => groupOf(pickedStems()) >= 0 ? ungroup() : group());

function choose(i, jump) {
    state.chosen = i;
    if (jump) { state.picked = null; state.pasteAt = null; state.from = "clip"; notepad.kind = "section"; engine.jump(i); } // A section's own header: all of it.
    timeline.draw();
    drawMixer();
    markCurves();
    editor.refresh();
    notepad.refresh();
}

// The arrangement's buttons, for the chosen section; its menu has the same.
document.querySelectorAll("#arrangement [data-act]").forEach((b) => b.addEventListener("click", () => sectionAct(b.dataset.act)));
async function sectionAct(act) {
    if (!state.piece) return;
    const i = state.chosen;
    const info = entryInfo(state.piece, songEntries()[i]);
    if (act === "rename") {
        const name = await ask("Name of the section:", {input: info.name});
        if (name) edit("Rename a section", () => { ensureSections()[i].name = name; });
    } else if (act === "dup") {
        edit("Duplicate a section", () => { const s = ensureSections(); s.splice(i + 1, 0, {...JSON.parse(JSON.stringify(s[i])), id: undefined}); });
        state.chosen = i + 1; changed();
    } else if (act === "toggle") {
        const on = songEntries().filter((e) => !e.off).length;
        if (!info.off && on <= 1) return;
        edit(info.off ? "Turn a section on" : "Turn a section off", () => { const s = ensureSections()[i]; if (s.off) delete s.off; else s.off = true; });
    } else if (act === "delete") {
        if (songEntries().length <= 1) return;
        const yes = await ask(`Take “${info.name}” out of the song? Undo brings it back.`, {ok: "Take it out"});
        if (yes) { edit("Delete a section", () => { ensureSections().splice(i, 1); }); state.chosen = Math.max(0, i - 1); state.picked = null; changed(); }
    } else if (act === "new") {
        const bars = await ask("Bars in the new section:", {input: "4"});
        const n = parseInt(bars, 10);
        if (n >= 1 && n <= 64) { edit("Add a section", () => { ensureSections().splice(i + 1, 0, {name: "new", bars: n, notes: []}); }); state.chosen = i + 1; state.picked = null; changed(); tab("notes"); }
    }
}

// ---- the stems: the head of each one's row in the timeline, and its strip in the Mixer tab ----
const rows = {};
let returnStrips = {}; // The return tracks', in the Mixer tab: {echo: {strip, knobs, val, meter}, verb}.
const NO_MS = `<div class="ms none" aria-hidden="true"><button disabled>M</button></div>`; // The room of a channel's two buttons.
function showMaster() { const r = rows["(mix)"], v = (state.studio.master || {}).level ?? 1; if (r) { r.fader.update(v); r.val.textContent = v.toFixed(2); } }
function silent(stem) { return engine.stripValues(stem).mute || (engine.solo.size > 0 && !engine.solo.has(stem)); }
function colour(stem) {
    const i = state.piece ? state.piece.stems.indexOf(stem) : -1, kit = state.piece && state.piece.kitStems.has(stem) ? kitOf(stem) : null;
    if (kit) return COLOUR[kit.voices.find((v) => v.stem === stem).colour];
    return i >= 0 ? COLOURS[i % COLOURS.length] : "#888";
}

const STRIP = {level: ["Level", 2], echo: ["", 1], verb: ["", 1], duck: ["Duck", 1]}; // `echo` and `verb` are the sends to the two return tracks, and named after them.
const sendName = (k) => k in RETURNS ? returnName(state.studio, k) : STRIP[k][0];
// A send's dial, which takes on the return track's new name when that has one (nameSends).
function toSend(kn, k, tip = "") { const drag = kn.title.slice(kn.title.indexOf(": drag")); kn.dataset.send = k; kn.tip = (name) => `${tip && `${tip.replace("%", () => name)} `}${name}${drag}`; return kn; }
function nameSends() {
    for (const kn of document.querySelectorAll("#mixer [data-send]")) {
        const name = sendName(kn.dataset.send);
        kn.querySelector(".knob-label").textContent = name;
        kn.title = kn.tip(name);
    }
    for (const [which, r] of Object.entries(returnStrips)) {
        const name = returnName(state.studio, which);
        r.strip.querySelector(".n").textContent = name;
        r.strip.title = `${name}, a return track: every channel's and group's ${name} dial is how much of it is sent here. Right click to rename it`;
    }
}
async function renameReturn(which) {
    const was = returnName(state.studio, which), name = await ask("Name of the return track:", {input: was, ok: "Rename"});
    if (name && name.trim() && name.trim() !== was) edit(`Rename ${was}`, (s) => nameReturn(s, which, name.trim().slice(0, 24)));
}
// Whether a double click on a strip is on the strip itself and not on one of its controls.
const opens = (e) => !e.target.closest("button, .knob, .fader") && !(e.shiftKey || e.ctrlKey || e.metaKey);
// Every fader and meter in the Mixer at one height: as tall as the strip with the most above it leaves room for. All stand on the strips' feet,
// and the strips are all as tall as the tallest needs, where the panel is lower than that.
function alignFaders() {
    const box = $("#mixer");
    if (!box.clientHeight) return;
    const strips = [...box.querySelectorAll(".strip")], feet = (s) => s.getBoundingClientRect();
    box.style.setProperty("--fader", "60px"); box.style.setProperty("--strip", "0px");
    const need = Math.max(...strips.map((s) => Math.max(0, s.lastElementChild.getBoundingClientRect().bottom + 7 - feet(s).bottom) + feet(s).height)), low = Math.min(...strips.map((s) => feet(s).height));
    if (need > low + 0.5) box.style.setProperty("--strip", `${Math.ceil(need)}px`);
    const room = strips.map((s) => s.querySelector(".strip-level").getBoundingClientRect().bottom - s.querySelector(".strip-knobs").getBoundingClientRect().bottom - 5);
    if (room.length) box.style.setProperty("--fader", `${Math.max(60, Math.floor(Math.min(...room)))}px`);
}
new ResizeObserver(() => alignFaders()).observe($("#mixer"));
// What a dial or fader of a stem's strip does; a change is shown on every other copy of it.
function stripControl(stem, k) {
    const max = STRIP[k][1], label = sendName(k);
    return {label, title: `${label} of ${shown(stem)}`, min: 0, max, value: engine.stripValues(stem)[k], set: true,
        fallback: state.piece.strips.find((s) => s && s.stem === stem)?.args[k] ?? 0,
        onInput: (v) => { begin(); mixOf(stem)[k] = v; engine.applyMix(); if (k === "level") showLevel(stem, v); },
        onChange: () => commit(`${sendName(k)} of ${shown(stem)}`),
        onReset: () => { edit(`${sendName(k)} of ${shown(stem)}`, () => { delete mixOf(stem)[k]; tidyMix(stem); }); engine.applyMix(); }};
}
function showLevel(stem, v) {
    const r = rows[stem];
    r.level.update(v, true); r.fader.update(v); r.val.textContent = v.toFixed(2);
}
function muteAndSolo(stem) {
    const ms = document.createElement("div");
    ms.className = "ms";
    ms.innerHTML = `<button class="mute" title="Mute (saved with the track)">M</button><button class="solo" title="Solo (not saved)">S</button>`;
    ms.addEventListener("click", (e) => e.stopPropagation());
    ms.querySelector(".mute").addEventListener("click", () => {
        edit(`${engine.stripValues(stem).mute ? "Unmute" : "Mute"} ${shown(stem)}`, () => { const m = mixOf(stem); if (m.mute) delete m.mute; else m.mute = true; tidyMix(stem); });
        engine.applyMix();
    });
    ms.querySelector(".solo").addEventListener("click", () => {
        if (engine.solo.has(stem)) engine.solo.delete(stem); else engine.solo.add(stem);
        engine.applyMix();
        timeline.draw(); drawMixer();
    });
    return ms;
}

function buildMixer() {
    const box = $("#mixer");
    box.innerHTML = "";
    mixerShape = null;
    effects.slots.clear();
    for (const k of Object.keys(rows)) delete rows[k];
    const heads = state.piece.stems.map((stem, i) => {
        const synths = state.piece.sounds.filter((s) => s.stem === stem).map((s) => s.def);
        const quiet = (el) => { el.addEventListener("click", (e) => e.stopPropagation()); return el; };
        const pick = () => {
            state.stem = stem;
            state.kit = null;
            effects.mix = false;
            notepad.kind = "instrument";
            if (state.picked && !state.picked.some((c) => c.stem === stem)) {
                state.picked = timeline.spans[state.chosen].clips.get(stem).map((c) => ({...c}));
                state.anchor = state.picked[0];
            }
            timeline.draw(); drawMixer(); drawDevice();
        };
        // The row's head.
        const head = document.createElement("div");
        head.innerHTML = `<span class="swatch"></span><span class="n"></span><canvas class="scope"></canvas><canvas class="meter"></canvas>`;
        head.querySelector(".swatch").style.background = colour(stem);
        head.dataset.channel = stem;
        const level = quiet(knob(stripControl(stem, "level")));
        level.classList.add("mini");
        head.append(muteAndSolo(stem), level);
        // Its strip in the Mixer tab.
        const strip = document.createElement("div");
        strip.className = "strip";
        strip.style.setProperty("--stem", colour(stem));
        strip.innerHTML = `<div class="n"></div><div class="strip-knobs"></div><div class="strip-level"><canvas class="meter"></canvas></div><div class="val"></div>`;
        strip.querySelector(".n").after(effects.slot(stem));
        strip.dataset.stem = stem;
        const knobs = {};
        for (const k of ["echo", "verb", "duck"]) strip.querySelector(".strip-knobs").appendChild(knobs[k] = k === "duck" ? quiet(knob(stripControl(stem, k))) : toSend(quiet(knob(stripControl(stem, k))), k));
        const fd = quiet(fader(stripControl(stem, "level")));
        strip.querySelector(".strip-level").prepend(fd);
        strip.appendChild(muteAndSolo(stem));
        // Its name wherever it is on the two, also in what they say when pointed at.
        let called = null;
        const named = () => {
            const name = shown(stem);
            if (name === called) return;
            called = name;
            const plays = `${name}: ${name === stem ? "" : `the channel ${stem}, `}${synths.join(", ")}`, gestures = "Ctrl+click or Shift+click for several, right click to rename or group";
            for (const el of [head, strip]) el.querySelector(".n").textContent = name;
            head.title = `${plays}. Click to choose, double click for its sounds, drag to move it; ${gestures}`;
            strip.title = `${plays}. Click to choose, double click for its instrument, drag to move it; ${gestures}`;
            for (const [el, k] of [[level, "level"], [fd, "level"], [knobs.duck, "duck"]]) el.title = `${sendName(k)} of ${name}${el.dataset.how ||= el.title.slice(el.title.indexOf(": drag"))}`;
            quietTips(head);
        };
        named();
        // Pressed, it alone is chosen, as in the list, also out of a group or several that were; its controls leave those chosen.
        strip.addEventListener("click", (e) => e.target.closest("button, .knob, .fader") ? pick() : pickStrips([stem], e));
        strip.addEventListener("dblclick", (e) => { if (opens(e)) tab("device"); });
        strip.addEventListener("contextmenu", (e) => {
            const some = pickedStems(), g = groupOf(some);
            if (!some.includes(stem) || (g >= 0 && layout()[g].rows.length > 1)) pickStrips([stem]); // Of a group chosen whole, this one.
            rowMenu(e, "mixFolded");
        });
        rows[stem] = {head, strip, named, level, fader: fd, val: strip.querySelector(".val"), knobs, scope: head.querySelector(".scope"),
            meter: head.querySelector(".meter"), stripMeter: strip.querySelector(".meter"), pair: i + 1, hold: 0};
        return {stem, head};
    });
    timeline.setRows(heads);
    // The return tracks that every channel and group has a send to.
    returnStrips = {};
    for (const which of Object.keys(RETURNS)) {
        const dials = returnDials(state.piece, which);
        if (!dials.length) continue;
        const strip = document.createElement("div"), knobs = {};
        strip.className = "strip return";
        strip.style.setProperty("--stem", "#8fa3b8");
        strip.innerHTML = `<div class="n"></div><div class="strip-knobs"></div><div class="strip-level"><canvas class="meter"></canvas></div><div class="val"></div>${NO_MS}`;
        for (const [k, d] of dials) {
            const label = () => `${d.label} of ${returnName(state.studio, which)}`, cur = ((state.studio.returns || {})[which] || {})[k];
            if (k === "level") {
                const fd = knobs[k] = fader({min: d.lo, max: d.hi, value: cur ?? d.own, title: d.tip,
                    onInput: (v) => { begin(); setReturn(state.studio, which, k, v); engine.applyMix(); strip.querySelector(".val").textContent = v.toFixed(2); },
                    onChange: () => commit(label()),
                    onReset: () => { edit(label(), (s) => setReturn(s, which, k)); engine.applyMix(); }});
                strip.querySelector(".strip-level").prepend(fd);
                continue;
            }
            const el = knobs[k] = knob({label: d.label, min: d.lo, max: d.hi, value: cur, set: cur !== undefined, fallback: d.own, format: d.format, log: d.log, step: d.step,
                onInput: (v) => { begin(); setReturn(state.studio, which, k, v); engine.applyMix(); },
                onChange: () => commit(label()),
                onReset: () => { edit(label(), (s) => setReturn(s, which, k)); engine.applyMix(); }});
            el.title = `${d.tip}. ${el.title}`;
            strip.querySelector(".strip-knobs").appendChild(el);
        }
        strip.querySelector(".n").after(effects.slot(`(${which})`));
        strip.addEventListener("dblclick", (e) => { if (opens(e)) effects.open(`(${which})`); });
        strip.addEventListener("contextmenu", (e) => showMenu(e, [...(document.body.classList.contains("no-effects") ? [] : [{label: "Show effects", run: () => effects.open(`(${which})`)}]), {label: "Show meters", run: () => showMeters(`(${which})`)}, {label: "Rename…", run: () => renameReturn(which)}]));
        returnStrips[which] = {strip, knobs, val: strip.querySelector(".val"), meter: strip.querySelector(".meter"), hold: 0};
    }
    // The whole mix, and the desk where there is one: everything above its split goes through one gentle overload together.
    const deskDefaults = state.piece.defaults.master || {}, desk = deskDefaults.push !== undefined;
    if (state.piece.masterNode !== null) {
        const strip = document.createElement("div");
        strip.className = "strip desk";
        strip.style.setProperty("--stem", "#ffad33");
        strip.title = desk ? `The desk: the mix above ${Math.round(deskDefaults.split || 110)} Hz, overloaded together` : "The whole mix";
        strip.innerHTML = `<div class="n">${desk ? "Desk" : "Mix"}</div><div class="strip-knobs"></div><div class="strip-level"><canvas class="meter"></canvas></div><div class="val"></div>${NO_MS}`;
        strip.addEventListener("dblclick", (e) => { if (opens(e)) effects.open(MIX); });
        strip.querySelector(".n").after(effects.slot(MIX));
        const setMaster = (v) => { if (v === undefined || v === 1) delete state.studio.master; else state.studio.master = {level: v}; };
        const fd = fader({min: 0, max: 1, value: 1, title: "How loud the whole track comes out, after the desk and its limiter: turned all the way up, as it is made",
            onInput: (v) => { begin(); setMaster(v); engine.applyMix(); showMaster(); }, onChange: () => commit("Level of the master"),
            onReset: () => { edit("Level of the master", () => setMaster()); engine.applyMix(); }});
        strip.querySelector(".strip-level").prepend(fd);
        const knobs = {};
        for (const [k, label, lo, hi] of desk ? [["push", "Push", 0.2, 12], ["makeup", "Makeup", 0.5, 2]] : []) {
            const cur = (state.studio.desk || {})[k];
            knobs[k] = knob({label, min: lo, max: hi, value: cur ?? deskDefaults[k], set: cur !== undefined, fallback: deskDefaults[k],
                onInput: (v) => { begin(); if (!state.studio.desk) state.studio.desk = {}; state.studio.desk[k] = v; engine.applyMix(); },
                onChange: () => commit(`Desk ${label.toLowerCase()}`),
                onReset: () => edit(`Desk ${label.toLowerCase()}`, () => {
                    if (state.studio.desk) delete state.studio.desk[k];
                    if (state.studio.desk && !Object.keys(state.studio.desk).length) delete state.studio.desk;
                    if (engine.ready) engine.sonic.send("/n_set", state.piece.masterNode, k, deskDefaults[k]);
                })});
            strip.querySelector(".strip-knobs").appendChild(knobs[k]);
        }
        rows["(mix)"] = {strip, fader: fd, val: strip.querySelector(".val"), desk: knobs, stripMeter: strip.querySelector(".meter"), pair: 0, hold: 0};
    }
}

function mixOf(stem) {
    if (!state.studio.mix) state.studio.mix = {};
    if (!state.studio.mix[stem]) state.studio.mix[stem] = {};
    return state.studio.mix[stem];
}
function tidyMix(stem) {
    if (state.studio.mix && state.studio.mix[stem] && !Object.keys(state.studio.mix[stem]).length) delete state.studio.mix[stem];
    if (state.studio.mix && !Object.keys(state.studio.mix).length) delete state.studio.mix;
}

function drawMixer() {
    if (!state.piece) return;
    // The strips in the order of the rows; a group's heads show whether all of it is muted or alone.
    arrangeMixer();
    showGroupLevels();
    document.querySelectorAll(".tl-row.group > .tl-head, .strip.group").forEach((head) => {
        const stems = JSON.parse(head.dataset.stems);
        const all = (is) => stems.length > 0 && stems.every(is);
        head.classList.toggle("muted", all(silent));
        head.querySelector(".mute").classList.toggle("on", all((s) => engine.stripValues(s).mute));
        head.querySelector(".solo").classList.toggle("on", all((s) => engine.solo.has(s)));
    });
    const some = pickedStems(), whole = groupOf(some) >= 0, machine = whole && !!layout()[groupOf(some)].machine;
    showChosen(some);
    $("#group").textContent = whole ? "Ungroup" : "Group";
    $("#group").disabled = !some.length || machine;
    $("#group").title = !some.length ? "Choose instruments first (Ctrl+click or Shift+click on their names), then group them" : machine ? "The machine's own group: it stays together" : whole ? "Take this group apart (Ctrl+Shift+G)" : `Group ${some.map(shown).join(", ")} (Ctrl+G)`;
    for (const stem of state.piece.stems) {
        const r = rows[stem];
        if (!r) continue;
        const v = engine.stripValues(stem);
        for (const el of [r.head, r.strip]) {
            if (el === r.head) el.classList.toggle("chosen", stem === state.stem);
            el.classList.toggle("muted", silent(stem));
            el.querySelector(".mute").classList.toggle("on", v.mute);
            el.querySelector(".solo").classList.toggle("on", engine.solo.has(stem));
        }
        showLevel(stem, v.level);
        for (const k of Object.keys(r.knobs)) r.knobs[k].update(v[k], true);
    }
    for (const [which, r] of Object.entries(returnStrips)) for (const [k, kn] of Object.entries(r.knobs)) {
        kn.hidden = !returnDials(state.piece, which, state.studio).some(([x]) => x === k); // A machine in its place has its own.
        const cur = ((state.studio.returns || {})[which] || {})[k];
        kn.update(cur ?? returnValue(state.piece, state.studio, which, k), cur !== undefined);
        if (k === "level") r.val.textContent = returnValue(state.piece, state.studio, which, k).toFixed(2);
    }
    nameSends();
    rename();
    showMaster();
    alignFaders();
    const desk = rows["(mix)"];
    if (desk) for (const [k, kn] of Object.entries(desk.desk)) { const cur = (state.studio.desk || {})[k]; kn.update(cur, cur !== undefined); }
}

// ---- the sounds of the chosen stem: their dials ----
function guessRange(def) {
    // A control the track gave no range for: around its own default.
    if (def === 0) return [0, 1];
    if (def > 0 && def <= 1) return [0, 1];
    return def > 0 ? [def / 4, def * 4] : [def * 4, -def * 4];
}
const NOT_DIALS = new Set(["say", "noteLen", "wordAt", "noteAt", "sayPart", "out", "gate", "freq", "hz", "midinote", "amp", "len", "pan", "stemOut", "in"]);

// A sound's dials: [control, lowest, highest, whether the track gave that range]. One with no panel of its own shows the synth's
// other controls too, with ranges guessed from their defaults.
function dialsOf(def) {
    const ui = state.piece.ui[def], all = ui ? ui.controls.map(([c, lo, hi]) => [c, lo, hi, true]) : [], named = new Set(all.map((c) => c[0]));
    if (faceOf(state.piece, def, state.catalogue) || kits().some((k) => k.voices.some((v) => v.def === def))) return all;
    for (const [c, d] of Object.entries(state.piece.defaults[def] || {})) if (!named.has(c) && !NOT_DIALS.has(c)) all.push([c, ...guessRange(d), false]);
    return all;
}
// What a sound and its dials are called and do, for the automation lane's picker.
function aboutSound(def) {
    const piece = state.piece, v = kits().flatMap((k) => k.voices).find((x) => x.def === def), face = v ? null : faceOf(piece, def, state.catalogue);
    return {title: v ? voiceTitle(v, piece, state.studio) : (piece.ui[def] || {}).title || def,
        dial: (c) => v ? dialAbout(v, c, piece, state.studio) : {label: c, hint: ((face && face.dials.find((d) => d.name === c)) || {}).hint || ""}};
}
// Those that a curve can move: not what an arpeggio or UNISON is worked out from, since that is done before the synth plays.
const movable = (def) => dialsOf(def).filter(([c]) => !/^(arp|unison)/.test(c) && typeof (state.piece.defaults[def] || {})[c] !== "object");

// ---- a knob or a slider drawn as a curve: the right button on it, on an instrument or an effect ----
const TURNED = ".knob, .fader, [data-curve]";
// The curve's key of the control under `target`, or null where it has none.
function curveAt(target) {
    const at = target.closest && target.closest(TURNED);
    if (!at || !state.piece || !at.closest("#device, #effects")) return null;
    const card = at.closest(".fx-card"), own = at.closest("[data-def]"), dial = at.dataset.dial;
    const key = at.dataset.curve || (card && dial ? `fx.${card.dataset.fx}.${dial}` : own && dial ? `${own.dataset.def}.${dial}` : null);
    if (!key) return null;
    const [def, c] = key.split(".");
    if (def === "fx") { const f = curveOf(effectBank.spec, state.studio, key); return f && {at, key, stem: f.stem, name: f.curve[0]}; }
    if (def === "mix") return {at, key, stem: c, name: at.querySelector(".knob-label").textContent};
    if (!movable(def).some(([x]) => x === c)) return null;
    const on = state.piece.sounds.filter((s) => s.def === def).map((s) => s.stem);
    return {at, key, def, stem: on.includes(state.stem) ? state.stem : on[0], name: at.dataset.called || at.title.split(":")[0]};
}
function automate(stem, key) {
    if (!isShared(stem) && stem !== state.stem) pickStrips([stem]);
    tab("notes");
    editor.automate(key);
}
window.addEventListener("contextmenu", (e) => {
    const c = curveAt(e.target), entry = songEntries()[state.chosen];
    if (!c || !entry) return;
    const has = ((entry.auto || {})[c.key] || []).length > 0, silent = c.def && !entryNotes(state.piece, entry).notes.some((n) => n[1] === c.def);
    showMenu(e, [{label: `${has ? "Its curve in" : "Automate it in"} ${entry.name ?? (state.piece.sections[entry.from] || {}).name}: ${c.name}`, key: silent ? "it plays no notes there" : "", run: () => automate(c.stem, c.key)},
        has && {label: "Clear the curve", danger: true, run: () => edit(`Clear the curve of ${c.name}`, () => { const x = ensureSections()[state.chosen]; delete x.auto[c.key]; if (!Object.keys(x.auto).length) delete x.auto; })}]);
}, true);
window.addEventListener("pointerover", (e) => { const c = curveAt(e.target); if (c && !c.at.title.includes("Right click")) c.at.title += `${c.at.title.endsWith(".") ? "" : "."} Right click to automate it`; });
// A dot on each that has a curve in the section that is open: there the curve has the say.
let marking = 0;
function markCurves() {
    cancelAnimationFrame(marking);
    marking = requestAnimationFrame(() => {
        const auto = state.piece ? (songEntries()[state.chosen] || {}).auto || {} : {};
        for (const x of document.querySelectorAll(["#device", "#effects"].map((p) => `${p} :is(${TURNED})`).join())) { const c = Object.keys(auto).length ? curveAt(x) : null; x.classList.toggle("curved", !!c && c.at === x && (auto[c.key] || []).length > 0); }
    });
}
for (const p of ["#device", "#effects"]) new MutationObserver(markCurves).observe($(p), {childList: true, subtree: true});

fitPanels($("#device"));
function drawDevice() {
    rename();
    drawTiming();
    const box = $("#device");
    box.replaceChildren();
    notepad.refresh(); // They show the same instrument.
    effects.draw();
    keys.refresh();
    breeder.refresh();
    tuner.refresh();
    showPace();
    if (!state.piece) { keys.close(); return; }
    keys.start();
    // A machine with a panel: all of it, whichever of its channels is chosen; and also when none of them is on.
    const kit = shownKit();
    if ($("#device").classList.contains("on")) $("#detail-title").textContent = kit ? kit.title : (state.stem ? shown(state.stem) : "");
    if (kit) box.append(drawPanel(kit, panelCtx));
    if (!state.stem || (kit && !kit.stems.includes(state.stem))) return;
    const defs = state.piece.sounds.filter((s) => s.stem === state.stem && !(kit && kit.voices.some((v) => v.def === s.def))).map((s) => s.def);
    for (const def of defs) {
        // A synth with a panel of its own (face.js).
        const face = faceOf(state.piece, def, state.catalogue), stem = state.stem;
        if (face) { box.append((face.face === "girn" ? drawGirn : drawHaar)(face, def, panelCtx, (b) => findSound(b, `${def}|${stem}`))); box.lastChild.dataset.def = def; continue; }
        const ui = state.piece.ui[def];
        const panel = document.createElement("div");
        panel.className = "device";
        panel.innerHTML = `<h3><span class="t"></span><span class="def"></span></h3><div class="knobs"></div>`;
        panel.querySelector(".t").textContent = ui ? ui.title : def;
        panel.querySelector(".def").textContent = def;
        const other = document.createElement("button");
        other.className = "small"; other.textContent = "Change sound…"; other.title = "Try other instruments for this sound's notes";
        other.addEventListener("click", (e) => findSound(e.currentTarget, `${def}|${state.stem}`));
        panel.querySelector("h3").append(other);
        const knobsEl = panel.querySelector(".knobs");
        const defaults = state.piece.defaults[def] || {}, controls = dialsOf(def);
        panel.dataset.def = def;
        for (const [c, lo, hi, own] of controls) {
            const cur = state.studio.controls && state.studio.controls[def] && state.studio.controls[def][c];
            const fallback = defaults[c] ?? lo;
            const kn = knob({label: c, min: Math.min(lo, fallback), max: Math.max(hi, fallback), value: cur ?? fallback, set: cur !== undefined, fallback,
                onInput: (v) => { begin(); controlsOf(def)[c] = v; engine.setControl(def, c, v); },
                onChange: () => commit(`${c} of ${def}`),
                onReset: () => edit(`${c} of ${def}`, () => { delete controlsOf(def)[c]; tidyControls(def); })});
            kn.dataset.dial = c;
            if (!own) kn.title += " (range guessed from its default)";
            knobsEl.appendChild(kn);
        }
        if (!controls.length) knobsEl.innerHTML = `<div class="note-only">No dials: its notes set everything about it.</div>`;
        box.appendChild(panel);
    }
    // Where its sounds go next: the stem's own strip, as in the Mixer tab.
    const strip = document.createElement("div");
    strip.className = "device channel"; strip.style.setProperty("--stem", colour(state.stem));
    strip.innerHTML = `<h3><span class="def"></span></h3><div class="knobs"></div>`;
    strip.querySelector(".def").textContent = shown(state.stem);
    for (const k of Object.keys(STRIP)) {
        const kn = knob(stripControl(state.stem, k));
        if (k !== "lp") kn.dataset.curve = `mix.${state.stem}.${k}`;
        strip.querySelector(".knobs").appendChild(kn);
    }
    for (const k of ["swing", "late"]) strip.querySelector(".knobs").appendChild(timingDial(state.stem, k));
    box.appendChild(strip);
}
// The track's swing (`stem` null) or a channel's own, and how early or late a channel is (timing.js). It is heard at once.
function timingDial(stem, key) {
    const late = key === "late", own = ((state.studio.timing || {}).channels || {})[stem] || {}, name = late ? "Early or late" : "Swing", of = stem === null ? name : `${name} of ${shown(stem)}`;
    // Only written notes can be moved: the sections still as the track's code has them are written out, once.
    const write = async () => {
        const read = songEntries().map((e) => e.notes ? null : entryNotes(state.piece, e)), lost = read.reduce((n, r) => n + (r ? r.lost : 0), 0);
        if (lost && !await ask(`Changing the timing writes out the notes of every section, which drops ${lost} change${lost > 1 ? "s" : ""} made while notes sound (slides). Undo brings them back.`, {ok: "Go on"})) {
            const old = JSON.parse(state.pending);
            for (const k of Object.keys(state.studio)) delete state.studio[k];
            Object.assign(state.studio, old);
            cancel(); changed(); drawTiming(); drawDevice(); return;
        }
        ensureSections().forEach((e, i) => { if (read[i]) { if (e.bars == null) e.bars = entryInfo(state.piece, e).bars; e.notes = read[i].notes; } });
        commit(of); drawTiming(); engine.again();
    };
    const value = late ? lateOf(state.studio.timing, stem) : swingOf(state.studio.timing, stem);
    const kn = knob({label: late ? "Late" : "Swing", min: late ? -MOST_LATE : 0, max: late ? MOST_LATE : MOST_SWING, value, set: stem === null || own[key] !== undefined, fallback: value,
        format: late ? (v) => Math.round(v) ? `${v > 0 ? "+" : "−"}${Math.abs(Math.round(v))} ms` : "0 ms" : swingText, step: late ? 1 : 0.02,
        onInput: (v) => { begin(); setTiming(state.studio, stem, key, v); }, onChange: write,
        onReset: () => { edit(of, (s) => setTiming(s, stem, key)); drawTiming(); drawDevice(); engine.again(); }});
    if (stem === null) kn.classList.add("mini");
    kn.title = late ? `Every note of ${shown(stem)} this many milliseconds early (−) or late (+). Double click for none`
        : stem === null ? "Swing: how late every second sixteenth is played. 50% is straight, 67% a triplet's. A channel can have its own, in its Channel panel. Double click for straight" : `How late every second sixteenth of ${shown(stem)} is played: the track's swing, or its own once this is turned. Double click for the track's`;
    return kn;
}
function drawTiming() {
    const box = $("#swing");
    box.replaceChildren(...(state.piece ? [document.createTextNode("Swing"), timingDial(null, "swing")] : []));
    showFeel();
}

// The chosen section's notes of a sound, for the breeder at a panel's side (breedbox.js): `edit` gives its notes to `fn` and puts what comes back in their place.
let readAs = null; // The notes of a section that was never edited, read once.
const stepNotes = () => {
    const entry = songEntries()[state.chosen];
    if (!entry || entry.notes) return entry ? entry.notes : [];
    if (!readAs || readAs.entry !== entry || readAs.piece !== state.piece) readAs = {entry, piece: state.piece, notes: entryNotes(state.piece, entry).notes};
    return readAs.notes;
};
const notesHere = {
    notes: (def, stem) => stepNotes().filter((n) => n[1] === def && n[2] === stem),
    edit: (label, def, stem, fn) => {
        const all = stepNotes(), mine = (n) => n[1] === def && n[2] === stem;
        begin();
        const entry = ensureSections()[state.chosen];
        if (entry.bars == null) entry.bars = entryInfo(state.piece, entry).bars;
        entry.notes = [...all.filter((n) => !mine(n)), ...fn(all.filter(mine))].sort((a, b) => a[0] - b[0]);
        commit(label);
    },
    hear: (n) => { if (!engine.playing) engine.audition(n); },
};
// The step of an arpeggio or a sequencer that is heard: of a key held on the keyboard, else of the section that plays. `at(notes, end, beat)` tells it from the notes.
const heardStep = (def, stem, at) => {
    const held = heldKeys.at(def, stem);
    if (held >= 0 || !engine.playing) return held;
    const {entry, beat} = engine.heard(), e = songEntries()[entry];
    return !e || beat === null ? -1 : at(entryNotes(state.piece, e).notes.filter((n) => n[1] === def && n[2] === stem), entryInfo(state.piece, e).bars * 4, beat);
};
const panelCtx = {steps: notesHere, heard: heardStep, bars: () => { const e = songEntries()[state.chosen]; return e ? entryInfo(state.piece, e).bars : 0; }, section: (label, fn) => edit(label, () => fn(ensureSections()[state.chosen])), entry: () => songEntries()[state.chosen] || {}, effects: () => engine.syncEffects(), effectSpec: (type) => effectBank.spec[type], held: (def, stem) => heldKeys.at(def, stem), fader: (k) => stripControl(state.stem, k), play: () => playPause(), playing: () => engine.playing, stop: () => stop(), mixed: () => { engine.applyMix(); showMaster(); },
    parts: () => { const list = songEntries(); return {at: state.chosen, count: list.length, names: list.map((e) => e.name ?? (state.piece.sections[e.from] || {}).name ?? ""), open: (i) => choose(i, true)}; }, // the sections, for a panel that chooses among them
    words: (key) => { tab("notes"); editor.openRoll(key); }, piece: () => state.piece, studio: () => state.studio, stem: () => state.stem, begin, commit, edit, controlsOf, tidyControls, live: (def, c, v) => engine.setControl(def, c, v), turn: turnVoices, draw: () => drawDevice(), menu: showMenu, again: () => engine.again(), keys: () => keys.toggle(true),
    down: (...x) => keys.ctx.press(...x), up: (id) => keys.ctx.lift(id), // a key held on the panel itself, as the keyboard's are
    hear: (v) => { if (!engine.playing) hearVoice(v); }, hit: hearVoice, choose: (v) => pickStrips([v.stem]),
    beat: () => engine.playing && !engine.ended ? 60 / state.piece.bpm : 0,
    sent: (def) => { let n = 0; for (const [id, x] of engine.live) if (x.def === def && id > n) n = id; return n; }, // the newest note of a sound that is down, 0 for none
    bank: {list: () => saved.list, send: (body, text) => saved.send(body, text), ask}, // the presets that have been stored
    scope: () => { const r = rows[state.stem], x = {l: new Float32Array(buf.l.length), r: new Float32Array(buf.r.length)}; return r && engine.analysers && engine.read(r.pair, x) !== null ? x : null; }};
// ---- presets of your own (saved.js) ----
const namesOf = (def) => { const v = kits().flatMap((k) => k.voices).find((x) => x.def === def), face = faceOf(state.piece, def, state.catalogue); return ((v || face || {}).dials || []).map((d) => d.name).concat(dialsOf(def).map((d) => d[0])); };
const saved = new Saved({api, ask, say: (text) => showJob(text, ""), piece: () => state.piece, studio: () => state.studio, effects, edit, names: namesOf,
    where: () => $("#effects").classList.contains("on") ? "effects" : "device", live: (...x) => panelCtx.live(...x), again: () => panelCtx.again(), drawn: () => drawDevice(), kits, panel: () => panelCtx,
    // The track's own instruments first: two kits may call a drum by the same name.
    catalogue: () => { const has = new Set([...(state.machines || []), ...((state.studio || {}).instruments || []).map((e) => typeof e === "string" ? e : e.id)]); return state.catalogue && [...state.catalogue].sort((a, b) => has.has(b.id) - has.has(a.id)); },
    // The sounds of the chosen channel, or of the drum machine whose panel is shown.
    sounds: () => {
        const kit = shownKit(), here = (!kit || kit.stems.includes(state.stem)) && state.stem;
        const own = here ? state.piece.sounds.filter((s) => s.stem === here).map((s) => ({def: s.def, face: faceOf(state.piece, s.def, state.catalogue), names: namesOf(s.def)})) : [];
        return own.length || !kit ? own : [{def: kit.voices[0].def, kitOnly: true}];
    }});
saved.load().then(() => { if (state.piece) drawDevice(); });
$("#presets-open").addEventListener("click", (e) => { if (state.piece) saved.menu(e.currentTarget); });
// ---- the keyboard ----
// It plays the sound being tried in the Sound finder, else the one in the piano roll, else the drum machine shown, else the chosen channel's.
let trying = null;
// A key of a sound whose arpeggio is on plays that, for as long as it is held.
const heldKeys = new HeldKeys({engine, piece: () => state.piece, studio: () => state.studio, play: (n, after) => engine.audition(n, after)});
// Keeping what is played (record.js): Record, Keep, and the menu of how.
let redraw = null;
const recorder = new Recorder({engine, piece: () => state.piece, studio: () => state.studio, sections: () => ensureSections(), begin, commit,
    start: (wait) => { const at = head(); return engine.play(at.entry, at.beat, wait * (secondsOf(state.piece, songEntries()[at.entry], at.beat + 0.01) - secondsOf(state.piece, songEntries()[at.entry], at.beat)) / 0.01); },
    say: (text) => showJob(text, ""),
    // (A note put in is drawn with those that follow it closely, not one at a time.)
    shown: (notes) => {
        const on = recorder.on; $("#record").classList.toggle("on", on); $("#record").setAttribute("aria-pressed", String(on));
        if (notes && !redraw) redraw = setTimeout(() => { redraw = null; if (state.piece) changed(); }, 120);
    }});
window.studio.recorder = recorder;
$("#record").addEventListener("click", () => { $("#record").blur(); if (state.piece) recorder.toggle().catch(engineFailed); });
$("#record-how").addEventListener("click", (e) => {
    const s = recorder.set, set = (k, v) => () => { s[k] = v; recorder.keep(); }, grid = (label, v) => ({label, on: s.grid === v, run: set("grid", v)});
    showMenu(e, [{label: "Keep what was just played", off: !state.piece, run: () => recorder.keepPlayed()}, null, grid("Notes on the step", 0.25), grid("Notes on the half step", 0.125), grid("Notes as played", 0), null,
        {label: "Count in a bar", on: s.countIn, run: set("countIn", !s.countIn)}, {label: "Metronome while it plays", on: s.click, run: set("click", !s.click)}]);
});
// How the beat moves (pace.js): a menu of presets, which write the sections' tempo curves. Its lower rows change how the next is done, and one that
// is on is done again with them. Where the chosen section is paced, the menu shows how that was done.
const paced = {all: true, amount: 1, phrase: 0, stop: true, seed: 1};
const paceNow = () => paceOf(songEntries()[state.chosen]);
function showPace() {
    const b = $("#pace"), now = state.piece && paceNow(); b.hidden = !state.piece;
    b.classList.toggle("set", !!state.piece && songEntries().some((e) => paceOf(e) || e.lilt));
    showFeel();
    b.title = `How the beat moves, as players' does: ${now ? `${now.preset} in this section` : "strict in this section, unless its tempo is drawn by hand"}`;
}
async function pace(preset, change = {}) {
    const track = state.track, how = {...paced, ...change}, some = () => { const all = ensureSections(); return how.all ? all.filter((e) => !e.off) : [all[state.chosen]]; };
    const mine = (how.all ? songEntries().filter((e) => !e.off) : [songEntries()[state.chosen]]).filter(byHand).length;
    if (mine && !await ask(`This replaces the tempo curve drawn by hand in ${mine === 1 ? "one section" : `${mine} sections`}. Undo brings it back.`, {ok: "Go on"})) return;
    if (state.track !== track || !state.piece) return;
    Object.assign(paced, change);
    edit(preset === "strict" ? "Pace taken off" : `Pace: ${preset}`, (s) => { const list = some(); if (preset === "strict") list.forEach(takeOff); else setPace(state.piece, s, list, {preset, ...paced}); });
    showPace();
}
function paceMenu() {
    if (!state.piece) return;
    const now = paceNow(), entry = songEntries()[state.chosen], hand = byHand(entry), from = under($("#pace").offsetWidth ? $("#pace") : $("#feel"));
    if (now) for (const k of Object.keys(paced)) if (now[k] !== undefined) paced[k] = now[k];
    const show = (items) => showMenu(from, items);
    // A row that changes how: what is on is done again, and the menu comes back.
    const set = (change) => async () => { if (now) await pace(now.preset, change); else Object.assign(paced, change); paceMenu(); };
    const list = paced.all ? songEntries().filter((e) => !e.off) : [entry], read = phrasesOfAll(state.piece, list, 0, removedOf(state.studio)), at = Math.max(0, list.indexOf(entry));
    const free = [[0.5, "Half as free"], [0.75, "A little less free"], [1, "As free as the preset"], [1.5, "Half as free again"], [2, "Twice as free"]], words = `${read[at].length} beats, ${read[at].found ? "found in the tune" : "a guess"}`;
    show([...Object.entries(PRESETS).map(([k, p]) => ({label: k[0].toUpperCase() + k.slice(1), about: p.about, on: k === (now ? now.preset : hand ? "" : "strict"), run: () => pace(k)})), null,
        {label: "Whole track", about: "every section, as one piece", on: paced.all, run: () => { paced.all = paced.stop = true; if (now) pace(now.preset).then(paceMenu); else paceMenu(); }},
        {label: "This section", about: `only “${entryInfo(state.piece, entry).name}”`, on: !paced.all, run: () => { paced.all = false; paced.stop = songEntries().slice(state.chosen + 1).every((e) => e.off); if (now) pace(now.preset).then(paceMenu); else paceMenu(); }}, null,
        {label: "Lilt…", about: entry.lilt ? `${entry.lilt.kind}, ${Math.round(entry.lilt.amount * 100)}%` : "none: every beat divided evenly", run: liltMenu}, null,
        {label: "How free…", about: `${Math.round(paced.amount * 100)}%`, run: () => show(free.map(([v, label]) => ({label: `${v * 100}%`, about: label, on: paced.amount === v, run: set({amount: v})})))},
        {label: "Phrases…", about: paced.phrase ? `${paced.phrase} beats` : words, run: () => show([{label: "By the tune", about: words, on: !paced.phrase, run: set({phrase: 0})}, ...[4, 6, 8, 12, 16].map((v) => ({label: `${v} beats`, on: paced.phrase === v, run: set({phrase: v})}))])},
        {label: "End slow", about: paced.all ? "a last slowing at the very end" : "a last slowing where this section ends", on: paced.stop, run: set({stop: !paced.stop})},
        {label: "Another take", about: "the same, played differently", off: !now, run: set({seed: paced.seed + 1})}, null,
        {label: "See the curve", about: "Tempo · BPM, under the notes", off: !now && !hand, run: () => { tab("notes"); editor.setAutoLanes([TEMPO, ...editor.autoKeys.filter((k) => k !== TEMPO)]); }}]);
}
// The uneven beat of a dance (lilt.js), from the Pace menu: put on the sections that move that way, of the whole track or the one chosen, as set there.
// Which beat it is can only be put right for one section.
let liltHow = 1;
async function lilt(kind, amount = liltHow, beat) {
    const all = songEntries(), one = beat || !paced.all, list = one ? [all[state.chosen]] : all.filter((e) => !e.off);
    if (LILTS[kind] && !beat && !list.some((e) => beatsOf(state.piece, e, kind, removedOf(state.studio)).length)) {
        await tell(one ? `This section does not move as a ${kind} does, so there is no beat to put the lilt on.` : `No section here moves as a ${kind} does.`); return;
    }
    liltHow = amount;
    // (A beat chosen by hand is kept when the amount is changed.)
    edit(LILTS[kind] ? `Lilt: ${kind}, ${Math.round(amount * 100)}%` : "Lilt taken off", (s) => {
        const secs = ensureSections();
        for (const e of one ? [secs[state.chosen]] : secs.filter((x) => !x.off)) {
            if (!one && LILTS[kind] && !beatsOf(state.piece, e, kind, removedOf(s)).length) continue; // (Another dance in the same set keeps its own.)
            const was = e.lilt; setLilt(state.piece, s, [e], {kind, amount, all: !one, beat: beat || (was && was.set && was.kind === kind ? {unit: was.unit, from: was.from} : null)});
        }
    });
    showPace();
}
function liltMenu() {
    const entry = songEntries()[state.chosen], now = entry.lilt, from = under($("#pace").offsetWidth ? $("#pace") : $("#feel"));
    if (now) liltHow = now.amount;
    const say = (x) => `${+x.toFixed(2)} ${x === 1 ? "beat" : "beats"}`, beats = now ? beatsOf(state.piece, entry, now.kind, removedOf(state.studio)).slice(0, 4) : [];
    if (now && !beats.some((b) => b.unit === now.unit && b.from === now.from)) beats.unshift(now);
    showMenu(from, [{label: "None", about: "every beat divided evenly", on: !now, run: () => lilt("")}, ...Object.entries(LILTS).map(([k, l]) => ({label: k[0].toUpperCase() + k.slice(1), about: l.about, on: !!now && now.kind === k, run: () => lilt(k)})), null,
        ...[[0.5, "a hint of it"], [0.75, "a little less"], [1, "as it comes"], [1.5, "half as much again"], [2, "twice as much"]].map(([v, about]) => ({label: `${v * 100}%`, about, on: liltHow === v, run: async () => { if (now) await lilt(now.kind, v); else liltHow = v; liltMenu(); }})), null,
        ...beats.map((b) => ({label: say(b.unit), about: `the dance's beat in this section${b.from ? `, from ${say(b.from)} in` : ""}`, on: b.unit === now.unit && b.from === now.from, run: async () => { await lilt(now.kind, now.amount, {unit: b.unit, from: b.from}); liltMenu(); }}))]);
}
$("#pace").addEventListener("click", paceMenu);
// Swing, Pace and Tuning, in a small box under Feel, which is lit where any of them is set.
function showFeel() {
    const b = $("#feel"), on = !!state.piece, swing = on ? swingOf(state.studio.timing, null) : 0, now = on && songEntries().some((e) => paceOf(e) || e.lilt), tuning = on && state.studio.tuning;
    b.hidden = !on; if (!on) feelBox(false);
    b.classList.toggle("set", !!(swing || now || tuning));
    b.title = `How the whole track is played: swing ${swingText(swing)}, ${now ? "paced" : "no pace"}, ${tuning ? `tuned: ${tuningText(tuning)}` : "plain tuning"}`;
}
function feelBox(on) {
    const box = $("#feel-box"), b = $("#feel"); if (box.hidden === !on) return;
    box.hidden = !on; b.classList.toggle("on", on); b.setAttribute("aria-expanded", String(on));
    if (on) { const r = b.getBoundingClientRect(); box.style.left = Math.max(4, Math.min(r.left, innerWidth - box.offsetWidth - 4)) + "px"; box.style.top = r.bottom + 3 + "px"; }
}
$("#feel").addEventListener("click", () => feelBox($("#feel-box").hidden));
$("#tuning").addEventListener("click", () => feelBox(false));
// Away with a press elsewhere (but in the menu or the question it opened), with Escape, or where the window changes under it.
window.addEventListener("pointerdown", (e) => { if (!e.target.closest?.("#feel-box, #feel, .menu-back, #dialog")) feelBox(false); }, true);
window.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#feel-box").hidden && $("#dialog").hidden) { feelBox(false); $("#feel").focus(); } });
window.addEventListener("resize", () => feelBox(false));
// The whole track's tuning (tuning.js). It plays on the chosen channel, or the first whose sound takes a pitch in hertz.
const tuner = new Tuner({
    button: $("#tuning"), studio: () => state.studio, piece: () => state.piece, begin, commit: (words) => commit(words), retune: () => engine.retune(),
    sounds: () => {
        const p = state.piece, gone = removedOf(state.studio), list = [];
        for (const s of p.sounds) { if (gone.has(s.stem) || kitOf(s.stem)) continue; const v = keyVoice(s.def, s.stem); if (!v.notes) continue; list.push({def: s.def, stem: s.stem, called: shown(s.stem), at: list.length, on: typeof v.notes(60).freq === "number"}); }
        return list.sort((a, b) => (b.stem === state.stem) - (a.stem === state.stem) || a.at - b.at);
    },
    press: (s, midi) => { const v = keyVoice(s.def, s.stem); return engine.press(s.def, s.stem, v.notes(midi), v.place); }, lift: (id) => engine.lift(id)
});
// The breeder, for the chosen channel's sound.
const breeder = new Breeder({called: (stem) => shown(stem), button: $("#breed-open"), panel: panelCtx, engine, kit: (stem) => kitOf(stem), off: () => removedOf(state.studio),
    card: (def) => { const d = state.piece.defaults[def] || {}; return (state.catalogue || []).find((m) => m.breed && m.dials && m.dials.every((x) => d[x.name] !== undefined)) || null; }});
// What a key plays.
function press(def, stem, args, place) {
    const id = heldKeys.press(def, stem, args, place) || engine.press(def, stem, args, place);
    recorder.down(id, def, stem, args, place);
    return id;
}
function lift(id) { recorder.up(id); if (!heldKeys.lift(id)) engine.lift(id); }
const keys = new Keys({
    called: (stem) => shown(stem),
    button: $("#keys-open"), typed: $("#type-notes"),
    look: () => {
        if (!state.piece) return null;
        if (trying && document.querySelector(".sound-finder")) return {...trying.lane, exact: true};
        if ($("#notes").classList.contains("on") && editor.mode === "roll" && editor.sound) { const [def, stem] = editor.sound.split("|"); return {def, stem, exact: true}; }
        // A drum machine, or any channel of one: all its sounds, one to a key.
        const kit = shownKit();
        if (kit) return {def: null, stem: state.stem, drums: drumKeys(kit, state.piece, state.studio), title: kit.title};
        return state.stem ? {def: null, stem: state.stem} : null;
    },
    sounds: (stem) => state.piece.sounds.filter((s) => s.stem === stem).map((s) => ({def: s.def, title: (state.piece.ui[s.def] || {}).title || s.def, pitched: !!keyVoice(s.def, stem).notes})),
    voice: keyVoice,
    press, lift, chordScale: () => chordScale(), playing: () => engine.playing,
    carry: (e, all) => editor.carry(e, all), drop: (e, all) => editor.drop(e, all), lit: (all) => editor.showHeld(all),
    busy: () => ["#dialog", "#inst", "#finder", "#changes-box"].some((x) => !$(x).hidden) || !!document.querySelector(".menu"),
});
// The scale that chords fit, for the keyboard and the piano roll alike: the piano roll's while that is open, or else the keyboard's.
function chordScale() { return ($("#notes").classList.contains("on") && editor.mode === "roll" && scaleOf(editor.rollView())) || keys.scaled(); }
// How a key plays a sound: as the loudest of its notes in this section, or else in the song, at another pitch (a chord
// moves whole); a synth with a panel, and one with no notes yet, as its dials stand.
function keyVoice(def, stem) {
    const piece = state.piece, own = piece.defaults[def] || {}, all = songEntries(), mine = (e) => e ? readNotes(piece, e).filter((n) => n[1] === def && n[2] === stem) : [];
    const plain = faceOf(piece, def, state.catalogue), here = plain ? [] : mine(all[state.chosen]), notes = here.length || plain ? here : all.flatMap(mine);
    const loud = (n) => typeof n[3].amp === "number" ? n[3].amp : 0, like = (piece.like || {})[def];
    const best = notes.length ? notes.reduce((a, b) => loud(b) > loud(a) ? b : a) : null;
    const args = best ? {...best[3]} : like && !plain ? {...like[0]} : {amp: 1}, place = best ? best[5] : like && !plain ? like[2] : null;
    delete args.slideFrom;
    const pitch = pitchOf(notes, piece.pitch[def], own);
    if (!pitch) return {args, place, notes: null};
    const c = pitch.control, names = [c, ...(c === "n1" ? Object.keys(args).filter((k) => /^n[2-9]$/.test(k)) : [])], midi = (v) => pitch.midi ? v : 69 + 12 * Math.log2(v / 440);
    const low = Math.min(...[args[c] ?? own[c]].flat(Infinity).map(midi));
    return {args, place, chord: new Set(names.flatMap((k) => [args[k] ?? own[k]].flat(Infinity))).size > 1, notes: (key) => {
        const by = key - Math.round(low), move = (v) => Array.isArray(v) ? v.map(move) : pitch.midi ? v + by : v * 2 ** (by / 12), out = {...args};
        for (const k of names) out[k] = move(args[k] ?? own[k]);
        return out;
    }};
}
function controlsOf(def) {
    if (!state.studio.controls) state.studio.controls = {};
    if (!state.studio.controls[def]) state.studio.controls[def] = {};
    return state.studio.controls[def];
}
function tidyControls(def) {
    const c = state.studio.controls;
    if (c && c[def] && !Object.keys(c[def]).length) delete c[def];
    if (c && !Object.keys(c).length) delete state.studio.controls;
}

// ---- the bottom panel's height: dragged, folded away, and kept in this browser ----
const TABS_H = 32; // The fold button and the space around it (studio.css); the other two panels fold to the same.
const panel = {h: null, folded: false};
try { Object.assign(panel, JSON.parse(localStorage.getItem("studio.panel") || "{}")); } catch (e) { /* the usual height */ }
function sizePanel(keep = true) {
    // The timeline always keeps room for its tools, its sections and a couple of rows.
    const most = Math.max(TABS_H, window.innerHeight - $("#top").offsetHeight - 150);
    const h = panel.folded ? TABS_H : Math.min(most, panel.h ?? Math.round(window.innerHeight * 0.4));
    document.body.style.setProperty("--detail-h", h + "px");
    $("#fold").textContent = panel.folded ? "▴" : "▾";
    if (keep) try { localStorage.setItem("studio.panel", JSON.stringify(panel)); } catch (e) { /* not kept */ }
    return h;
}
function foldPanel(on) { panel.folded = on; sizePanel(); }
function setPanel(h) { panel.folded = h < 90; if (!panel.folded) panel.h = h; panel.h = panel.folded ? panel.h : sizePanel(false); sizePanel(); }
$("#fold").addEventListener("click", () => foldPanel(!panel.folded));
$("#splitter").addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const y = e.clientY, h = $("#detail").offsetHeight, sp = $("#splitter"), before = panel.h, was = {...panel};
    sp.setPointerCapture(e.pointerId);
    sp.classList.add("dragging");
    const move = (ev) => {
        if (ev.clientY === y) return;
        setPanel(h + y - ev.clientY);
        if (panel.folded) { panel.h = before; sizePanel(); } // Folded by a drag, it comes back at the height it had.
    };
    const up = () => { sp.classList.remove("dragging"); sp.removeEventListener("pointermove", move); sp.removeEventListener("lostpointercapture", up); };
    sp.addEventListener("pointermove", move); sp.addEventListener("lostpointercapture", up);
    escapable(() => { up(); Object.assign(panel, was); sizePanel(); });
});
$("#splitter").addEventListener("dblclick", () => { panel.h = null; foldPanel(false); });
$("#splitter").addEventListener("keydown", (e) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault(); e.stopPropagation();
    setPanel($("#detail").offsetHeight + (e.key === "ArrowUp" ? 24 : -24));
});
sizePanel(false);

// ---- the notepad at the right (notepad.js): its width as the bottom panel's height ----
const SIDE_FOLDED = TABS_H, SIDE_W = 320;
const side = {w: null, folded: true};
try { Object.assign(side, JSON.parse(localStorage.getItem("studio.side") || "{}")); } catch (e) { /* the usual width */ }
function sizeSide(keep = true) {
    const most = Math.max(200, window.innerWidth - 700), w = side.folded ? SIDE_FOLDED : Math.min(most, side.w ?? SIDE_W);
    document.body.style.setProperty("--side-w", w + "px");
    $("#side").classList.toggle("folded", side.folded);
    $("#side-fold").textContent = side.folded ? "◂" : "▸";
    $("#side-fold").title = $("#side-fold").ariaLabel = side.folded ? "Open the notepad: notes on the song, a section or an instrument" : "Fold the notepad away";
    $("#side-fold").setAttribute("aria-expanded", String(!side.folded));
    $("#detail").classList.toggle("narrow", window.innerWidth - w <= 1500);
    if (keep) try { localStorage.setItem("studio.side", JSON.stringify(side)); } catch (e) { /* not kept */ }
}
function setSide(w, before) {
    side.folded = w < 140;
    side.w = side.folded ? before : Math.max(200, Math.min(w, Math.max(200, window.innerWidth - 700)));
    sizeSide();
    sideSized();
}
function sideSized() { notepad.setOpen(!side.folded); if (state.piece) editor.refresh(); } // The arrangement sees to itself.
function foldSide(on) { side.folded = on; sizeSide(); sideSized(); }
$("#side").addEventListener("click", (e) => { if (side.folded) foldSide(false); else if (e.target === $("#side-fold")) foldSide(true); });
$("#side-splitter").addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const x = e.clientX, w = $("#side").offsetWidth, sp = e.currentTarget, before = side.w, was = {...side};
    sp.setPointerCapture(e.pointerId);
    sp.classList.add("dragging");
    const move = (ev) => { if (ev.clientX !== x) setSide(w + x - ev.clientX, before); };
    const up = () => { sp.classList.remove("dragging"); sp.removeEventListener("pointermove", move); sp.removeEventListener("lostpointercapture", up); };
    sp.addEventListener("pointermove", move); sp.addEventListener("lostpointercapture", up);
    escapable(() => { up(); Object.assign(side, was); sizeSide(); sideSized(); });
});
$("#side-splitter").addEventListener("dblclick", () => { side.w = null; foldSide(false); });
$("#side-splitter").addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault(); e.stopPropagation();
    const w = $("#side").offsetWidth, more = e.key === "ArrowLeft";
    setSide(side.folded ? (more ? 200 : 0) : w === 200 && !more ? 0 : w + (more ? 24 : -24), side.w);
});
const plural = (n, word) => `${Math.round(n * 100) / 100} ${word}${n === 1 ? "" : "s"}`;
let pressedGroup = false; // Whether a group was pressed last, or an instrument.
const notepad = new Notepad($("#side"), {
    about: (kind) => {
        if (!state.piece) return null;
        const {piece} = state, list = songEntries(), infos = list.map((e) => entryInfo(piece, e));
        if (kind === "song") {
            const bars = infos.reduce((n, s) => n + (s.off ? 0 : s.bars), 0);
            return {key: "song", name: state.track, facts: `${piece.bpm} BPM · ${plural(bars, "bar")} · ${clock(list.reduce((t, e) => t + secondsOf(piece, e), 0))} · ${plural(list.length, "section")}`, words: "Notes on the song, in Markdown"};
        }
        if (kind === "section") {
            const i = state.chosen, s = infos[i];
            if (!s) return null;
            const from = infos.slice(0, i).reduce((n, x) => n + x.bars, 0);
            return {key: `section-${list[i].id}`, name: `${i + 1}. ${s.name}`, facts: `${plural(s.bars, "bar")} from bar ${from + 1}${s.off ? " · off" : ""}`, words: "Notes on this section, in Markdown"};
        }
        if (!state.stem) return null;
        // A group chosen whole has a note of its own; one of a single instrument, when it was the group that was pressed.
        const some = pickedStems(), g = some.length ? groupOf(some) : -1;
        if (g >= 0 && (some.length > 1 || pressedGroup)) {
            const {id, name} = layout()[g];
            return {key: `group-${id}`, label: "Group", name, facts: `${plural(some.length, "instrument")}: ${some.map(shown).join(", ")}`, words: "Notes on this group, in Markdown"};
        }
        const sounds = piece.sounds.filter((s) => s.stem === state.stem).map((s) => (piece.ui[s.def] || {}).title || s.def);
        return {key: `instrument-${state.stem}`, name: shown(state.stem), facts: sounds.length ? `Plays ${sounds.join(", ")}` : "No sounds", words: "Notes on this instrument and its sounds, in Markdown"};
    },
    write: writeNote, save, noted: () => timeline.draw(),
});
sizeSide(false);
notepad.setOpen(!side.folded);

// ---- the list of instruments: its width, the same again ----
const BAR = 7, HEADS_FOLDED = TABS_H, HEADS_W = 236;
const heads = {w: null, folded: false};
try { const was = JSON.parse(localStorage.getItem("studio.heads") || "{}"); heads.w = was.w ?? null; heads.folded = !!was.folded; } catch (e) { /* the usual width */ }
const headsFit = (w) => Math.max(200, Math.min(w, 480, $("#arrangement").offsetWidth / 2));
function sizeHeads(keep = true) {
    timeline.setHeads((heads.folded ? HEADS_FOLDED : Math.round(headsFit(heads.w ?? HEADS_W))) + BAR, heads.folded);
    $("#heads-strip").hidden = !heads.folded;
    if (keep) try { localStorage.setItem("studio.heads", JSON.stringify(heads)); } catch (e) { /* not kept */ }
}
function setHeads(w, before) { heads.folded = w < 120; heads.w = heads.folded ? before : headsFit(w); sizeHeads(); }
function foldHeads(on) { heads.folded = on; sizeHeads(); }
$("#heads-strip").addEventListener("click", () => foldHeads(false));
$("#heads-splitter").addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const x = e.clientX, w = timeline.headW - BAR, sp = e.currentTarget, before = heads.w, was = {...heads};
    sp.setPointerCapture(e.pointerId);
    sp.classList.add("dragging");
    const move = (ev) => { if (ev.clientX !== x) setHeads(w + ev.clientX - x, before); };
    const up = () => { sp.classList.remove("dragging"); sp.removeEventListener("pointermove", move); sp.removeEventListener("lostpointercapture", up); };
    sp.addEventListener("pointermove", move); sp.addEventListener("lostpointercapture", up);
    escapable(() => { up(); Object.assign(heads, was); sizeHeads(); });
});
$("#heads-splitter").addEventListener("dblclick", () => { heads.w = null; foldHeads(false); });
$("#heads-splitter").addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault(); e.stopPropagation();
    const w = timeline.headW - BAR, more = e.key === "ArrowRight";
    setHeads(heads.folded ? (more ? 200 : 0) : w === 200 && !more ? 0 : w + (more ? 24 : -24), heads.w);
});
sizeHeads(false);

// ---- the detail tabs: the one open is kept in this browser; the Mixer the first time ----
function tab(name) {
    if (panel.folded) foldPanel(false);
    showTab(name);
    try { localStorage.setItem("studio.tab", name); } catch (e) { /* not kept */ }
}
function showTab(name) {
    if (name === "effects" && document.body.classList.contains("no-effects")) name = "mixer";
    document.querySelectorAll(".tabs [data-tab]").forEach((b) => b.classList.toggle("on", b.dataset.tab === name));
    document.querySelectorAll(".pane").forEach((p) => p.classList.toggle("on", p.id === name));
    if (name === "notes") editor.refresh();
    if (name === "effects") effects.draw();
    $("#presets-open").hidden = name !== "device" && name !== "effects";
    $("#detail-title").textContent = name === "device" ? ((shownKit() || {}).title || (state.stem ? shown(state.stem) : "")) : name === "meters" ? metersTitle() : "";
}
document.querySelectorAll(".tabs [data-tab]").forEach((b) => b.addEventListener("click", () => tab(b.dataset.tab)));

const editor = new NoteEditor($("#notes"), {
    piece: () => state.piece, studio: () => state.studio,
    entry: () => songEntries()[state.chosen],
    editEntry: () => ensureSections()[state.chosen],
    audition: (n, after) => engine.audition(n, after),
    index: () => `${state.track}/${state.chosen}`, chordScale: () => chordScale(),
    clips: () => state.picked,
    order: () => inOrder(layout()), rows: () => layout(), shownAs: (stem) => shown(stem), about: aboutSound,
    effects: () => effectBank.spec, dials: (def) => movable(def),
    named: (stems) => { const g = groupOf([...stems]); return g >= 0 ? layout()[g].name : null; },
    setLoop: (clip, bars) => { clip.loop = bars; timeline.draw(); editor.refresh(); },
    whole: () => { state.picked = null; choose(state.chosen, false); },
    words: async () => null,
    begin, commit, cancel, colour, copied: () => { state.copied = null; }, shown: () => keys.refresh(),
    track: () => state.track, findSound, again: () => engine.again(), playPause: () => playPause(), playing: () => engine.playing,
});
window.studio.editor = editor;

// ---- the transport ----
$("#play").addEventListener("click", playPause);
$("#stop").addEventListener("click", stop);
function setLoop(on) { engine.loop = on; $("#loop").classList.toggle("on", on); }
$("#loop").addEventListener("click", () => {
    setLoop(!engine.loop);
    try { localStorage.setItem("studio.loop", engine.loop ? "1" : "0"); } catch (e) { /* not kept */ }
});
try { setLoop(localStorage.getItem("studio.loop") === "1"); } catch (e) { /* off */ }
$("#undo").addEventListener("click", undo);
$("#redo").addEventListener("click", redo);

// The Delete key is for the side last pressed: a clip in the arrangement, or notes in the panel under it.
let inArrangement = false;
// Copy and Duplicate too, but that an instrument's or a group's name counts for its clips.
let onClips = false;
window.addEventListener("pointerdown", (e) => {
    if (e.target.closest("#timeline")) onClips = true;
    else if (e.target.closest("#detail")) onClips = false;
    if (e.target.closest("#timeline, #mixer")) pressedGroup = !!e.target.closest(".tl-row.group, .strip.group, .group-name");
    if (e.target.closest("#arrangement")) inArrangement = !e.target.closest(".tl-head, .bar-tools");
    else if (e.target.closest("#detail")) inArrangement = false;
}, true);
window.addEventListener("keydown", (e) => {
    if (e.target.tagName === "INPUT" || e.target.closest?.(".np-body") || !$("#dialog").hidden || !$("#inst").hidden || !$("#finder").hidden || !$("#changes-box").hidden) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); findTrack(); return; }
    if (e.key === " ") { e.preventDefault(); playPause(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "g") { e.preventDefault(); e.shiftKey ? ungroup() : group(); }
    else if (e.key === "l" || e.key === "L") $("#loop").click();
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); save(); }
    else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); inArrangement && state.picked ? deleteClips() : editor.deleteSelected(); }
    // One clipboard: clips or notes, whichever was copied last.
    else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "v" && canPaste()) { e.preventDefault(); pasteClips(); }
    else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && ["c", "d"].includes(e.key.toLowerCase()) && state.piece && (onClips || !$("#notes").classList.contains("on"))) {
        if (e.key.toLowerCase() === "c" && String(getSelection())) return; // Text of the page.
        e.preventDefault();
        e.key.toLowerCase() === "c" ? copyClips() : duplicateClips();
    }
    else if ($("#notes").classList.contains("on") && (e.ctrlKey || e.metaKey) && ["c", "v", "d", "a"].includes(e.key.toLowerCase())) {
        e.preventDefault(); inArrangement = onClips = false;
        ({c: () => editor.copy(), v: () => editor.paste(), d: () => editor.duplicate(), a: () => editor.selectAll()})[e.key.toLowerCase()]();
    }
    else if ($("#notes").classList.contains("on") && e.key.startsWith("Arrow")) {
        e.preventDefault(); inArrangement = onClips = false;
        const big = e.shiftKey, fine = e.ctrlKey || e.metaKey ? 1 / 12 : 1; // Off the grid by a twelfth of a step.
        if (e.key === "ArrowLeft") editor.nudge(big ? -16 : -fine, 0);
        if (e.key === "ArrowRight") editor.nudge(big ? 16 : fine, 0);
        if (e.key === "ArrowUp") editor.nudge(0, big ? 12 : 1);
        if (e.key === "ArrowDown") editor.nudge(0, big ? -12 : -1);
    }
});
window.addEventListener("resize", () => { sizePanel(false); sizeSide(false); sizeHeads(false); if (state.piece) changed(); });

// ---- what is said of something done ----
// `done` from 0 to 1 shows a bar; `act` is a button under it, {label, run}.
function showJob(title, log, {done = null, act = null} = {}) {
    $("#job").hidden = false; $("#job-title").textContent = title; $("#job-log").textContent = log;
    $("#job-bar").hidden = done === null; $("#job-bar i").style.width = `${(done || 0) * 100}%`;
    $("#job-do").hidden = !act; if (act) { const b = $("#job-do button"); b.textContent = act.label; b.onclick = act.run; }
}
$("#job-close").addEventListener("click", () => { $("#job").hidden = true; });

// The whole track as an audio file, worked out beside what plays, which goes on (export.js).
const minutes = (s) => { const n = Math.round(s); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`; };
$("#audio").addEventListener("click", async () => {
    if (!state.track || state.exporting) return;
    const {track, version} = state;
    let stopped = false, shown = -1;
    state.exporting = true; $("#audio").disabled = true;
    const title = `Saving ${track} as audio`, act = {label: "Cancel", run: () => { stopped = true; }};
    const show = (x) => { const p = Math.floor(x * 100); if (p !== shown && !stopped) { const first = shown < 0; shown = p; if (first || !$("#job").hidden) showJob(title, x ? `${p}%` : "Getting the sounds ready…", {done: x, act}); } };
    show(0);
    try {
        const made = await renderTrack(engine, {progress: show, stopped: () => stopped});
        if (!made) { $("#job").hidden = true; return; }
        showJob(title, "Writing the file…", {done: 1});
        const {bytes, cut} = wavOf(made);
        const r = await fetch(`/api/audio?${new URLSearchParams({track: await nowCalled(track), version})}`, {method: "POST", headers: {"Content-Type": "audio/wav"}, body: bytes});
        const saved = await r.json().catch(() => ({error: r.statusText}));
        if (!r.ok) throw new Error(saved.error || r.statusText);
        const own = window.studioApp;
        showJob(`Saved ${saved.file}`, `${minutes(made.seconds)}, 24-bit WAV at 48 kHz\n${saved.path}${cut ? "\n\nIts loudest moments are past full scale and were cut off there. Turn the Master fader down and save it again." : ""}`,
            {act: own && {label: "Show in folder", run: () => own.show(saved.path)}});
    } catch (e) { console.error(e); showJob(`Could not save ${track} as audio`, e.message); }
    finally { state.exporting = false; $("#audio").disabled = false; }
});
// Its name, if it was given another meanwhile.
async function nowCalled(track) { return (await api(`/api/moved?${new URLSearchParams({track})}`)).track || track; }
// Renaming the whole track, every version of it; it is then opened again under its new name.
$("#rename").addEventListener("click", async () => {
    if (!state.track) return;
    const was = state.track, version = state.version;
    const name = await ask(`A new name for ${was} (small letters, digits and dashes). Its notes and history go with it.`, {input: was, ok: "Rename"});
    if (!name || name.trim() === was) return;
    try {
        await save();
        if (state.unsaved || unsent.size) throw new Error("your last changes could not be saved.");
        status("Renaming…");
        state.opening = (state.opening || 0) + 1;   // `strayed` does not look meanwhile
        let made;
        try { made = await api("/api/rename", {track: was, name}); named(made.track); }
        finally { state.opening--; }
        await loadTracks();
        await tryOpen(made.track, version, state.chosen);
    } catch (e) { await tell("Could not rename it: " + e.message); status("Saved"); }
});

$("#delete").addEventListener("click", async () => {
    if (!state.track) return;
    $("#dialog-ok").classList.add("danger");
    const yes = await ask(`Delete the track ${state.track}, and any audio files saved from it? This cannot be undone.`, {ok: "Delete"});
    $("#dialog-ok").classList.remove("danger");
    if (!yes) return;
    try {
        engine.stop();
        clearTimeout(state.saveTimer);
        await api("/api/delete", {track: state.track, version: state.version});
        state.track = state.version = state.piece = state.studio = state.machines = null;
        $("#instruments").hidden = $("#changes").hidden = true;
        steps.clear();
        stepList.toggle(false);
        for (const b of ["#undo", "#redo", "#history"]) $(b).disabled = true;
        location.hash = "";
        document.title = "Playnode Studio";
        unsent.clear(); clearTimeout(padTimer);
        notepad.load(null, null);
        timeline.clear();
        $("#mixer").innerHTML = $("#device").innerHTML = "";
        status("Deleted");
        await loadTracks();
        nameTrack(); showFeel();
    } catch (e) { await ask("Could not delete it: " + e.message); }
});

// ---- the Meters tab (of what is heard): spectrum, spectrogram, loudness, stereo ----
const meter = {frames: [], intSum: 0, intN: 0, peak: 0, clips: 0, hist: [], holds: null, corr: 0, lastHist: 0, mixFrames: [], mixSum: 0, mixN: 0};
const kBuf = [new Float32Array(4096), new Float32Array(4096)];
const fineSpec = new Float32Array(8192), mixSpec = new Float32Array(8192);
function resetMeters() { meter.intSum = meter.intN = meter.peak = meter.clips = meter.mixSum = meter.mixN = 0; meter.hist = []; }
$("#m-reset").addEventListener("click", resetMeters);
// What they are of: "" the mix, a channel ("stem:" and its name), a return track ("(echo)"), or a group ("group:" and its name), whose channels
// are looked up as they are now. One that has gone, or another track opened, is the mix again.
let metersOf = "", metersList = null;
const metersNames = () => {
    if (metersOf.startsWith("stem:")) { const s = metersOf.slice(5); return state.piece.stems.includes(s) && !removedOf(state.studio).has(s) ? [s] : null; }
    if (metersOf.startsWith("group:")) return layout().find((r) => isGroup(r) && r.name === metersOf.slice(6))?.rows || null;
    return metersOf && state.piece.returns[metersOf.slice(1, -1)] ? [metersOf] : null;
};
const metersTitle = () => !metersOf ? "the mix, after the desk and the master" : `${$("#m-source").selectedOptions[0]?.textContent || ""}, before the desk`;
function syncMeters() {
    const list = layout(), groups = list.filter(isGroup), stems = inOrder(list), returns = Object.keys(state.piece.returns).map((w) => [`(${w})`, returnName(state.studio, w)]);
    if (!metersNames()) metersOf = "";
    const names = metersNames(), says = JSON.stringify([state.track, metersOf, names, groups.map((g) => g.name), stems.map(shown), returns]);
    if (says === metersList) return;
    metersList = says;
    const pick = $("#m-source"), part = (label, options) => options.length ? [Object.assign(document.createElement("optgroup"), {label}), options] : null;
    pick.replaceChildren(new Option("The whole mix", ""), ...[part("Groups", groups.map((g) => new Option(g.name, "group:" + g.name))), part("Channels", stems.map((s) => new Option(shown(s), "stem:" + s))),
        part("Return tracks", returns.map(([w, name]) => new Option(name, w)))].filter(Boolean).map(([g, options]) => { g.append(...options); return g; }));
    pick.value = metersOf;
    engine.meterOf(names);
    resetMeters(); meter.frames = []; meter.holds = null;
    if ($("#meters").classList.contains("on")) $("#detail-title").textContent = metersTitle();
}
$("#m-source").addEventListener("change", () => { metersOf = $("#m-source").value; $("#m-source").blur(); syncMeters(); });
function showMeters(of) { metersOf = of; syncMeters(); tab("meters"); }
// In a channel's or a group's menu: of one channel, or of the group that is chosen whole.
function metersItem(stems) {
    const g = layout()[groupOf(stems)], whole = g && isGroup(g) && g.rows.length === stems.length;
    return (stems.length === 1 || whole) && {label: "Show meters", run: () => showMeters(whole && stems.length > 1 ? "group:" + g.name : "stem:" + stems[0])};
}
const lufs = (z) => z > 1e-10 ? -0.691 + 10 * Math.log10(z) : -Infinity;
const fmt = (v, d = 1) => isFinite(v) ? v.toFixed(d) : "–";
function fit(c) {
    const dpr = window.devicePixelRatio || 1, w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    return [c.getContext("2d"), w, h];
}
function measureLoudness(now, playing) {
    // Mean square of each K-weighted channel over the last 85 ms; momentary is the last 400 ms, short-term 3 s.
    let z = 0;
    for (let ch = 0; ch < 2; ch++) {
        engine.kWeighted[ch].getFloatTimeDomainData(kBuf[ch]);
        let ms = 0; for (const x of kBuf[ch]) ms += x * x; z += ms / kBuf[ch].length;
    }
    meter.frames.push([now, z]);
    while (meter.frames.length && meter.frames[0][0] < now - 3000) meter.frames.shift();
    const mean = (ms) => { const f = meter.frames.filter((x) => x[0] >= now - ms); return f.reduce((a, x) => a + x[1], 0) / Math.max(1, f.length); };
    let mz = 0; for (const a of engine.kMix) { a.getFloatTimeDomainData(kBuf[0]); let ms = 0; for (const x of kBuf[0]) ms += x * x; mz += ms / kBuf[0].length; }
    const mf = meter.mixFrames; mf.push([now, mz]); while (mf.length && mf[0][0] < now - 3000) mf.shift();
    const last = mf.filter((x) => x[0] >= now - 400), mix = last.reduce((a, x) => a + x[1], 0) / Math.max(1, last.length), mixShort = lufs(mf.reduce((a, x) => a + x[1], 0) / Math.max(1, mf.length));
    if (playing && lufs(mix) > -70) { meter.mixSum += mix; meter.mixN++; }
    const mom = lufs(mean(400)), short = lufs(mean(3000));
    if (playing && mom > -70) { meter.intSum += mean(400); meter.intN++; }   // the absolute gate; no relative gate
    // Peak and clips, from what is heard itself.
    for (const a of [0, 1].map((ch) => engine.analysers[engine.meterFrom + ch])) {
        a.getFloatTimeDomainData(buf.l);
        let p = 0; for (const x of buf.l) p = Math.max(p, Math.abs(x));
        meter.peak = Math.max(meter.peak, p);
        if (p >= 0.999 && playing) meter.clips++;
    }
    if (now - meter.lastHist > 100) { meter.hist.push([mom, short, mixShort]); meter.lastHist = now; if (meter.hist.length > 600) meter.hist.shift(); }
    return {mom, short, int: meter.intN ? lufs(meter.intSum / meter.intN) : -Infinity, mix: lufs(mix)};
}
function drawMeters(l) {
    $("#m-mom").textContent = fmt(l.mom); $("#m-short").textContent = fmt(l.short); $("#m-int").textContent = fmt(l.int);
    $("#m-peak").textContent = meter.peak > 0 ? fmt(20 * Math.log10(meter.peak)) : "–"; $("#m-clips").textContent = meter.clips;
    $("#m-clips").style.color = meter.clips ? "#ef5350" : "";
    // Spectrum: 20 Hz-20 kHz on a log scale, -90 to 0 dB, with a peak that holds and falls slowly.
    engine.fine.getFloatFrequencyData(fineSpec); engine.fineMix.getFloatFrequencyData(mixSpec);
    const nyq = engine.ctx.sampleRate / 2, [g, w, h] = fit($("#m-spectrum")), cols = Math.min(400, w);
    if (!meter.holds || meter.holds.length !== cols) meter.holds = new Float32Array(cols).fill(-120);
    g.clearRect(0, 0, w, h);
    g.strokeStyle = "#2a2a2e"; g.fillStyle = "#6a6a70"; g.font = `${10 * (window.devicePixelRatio || 1)}px system-ui`;
    for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) {
        const x = Math.log(f / 20) / Math.log(1000) * w; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke();
        g.fillText(f >= 1000 ? f / 1000 + "k" : f, x + 2, h - 3);
    }
    for (const d of [-20, -40, -60, -80]) { const y = -d / 90 * h; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    const col = new Float32Array(cols);
    for (let i = 0; i < cols; i++) {
        const f0 = 20 * Math.pow(1000, i / cols), f1 = 20 * Math.pow(1000, (i + 1) / cols);
        const b0 = Math.floor(f0 / nyq * fineSpec.length), b1 = Math.max(b0 + 1, Math.ceil(f1 / nyq * fineSpec.length));
        let v = -120; for (let b = b0; b < b1 && b < fineSpec.length; b++) v = Math.max(v, fineSpec[b]);
        col[i] = v; meter.holds[i] = Math.max(v, meter.holds[i] - 0.4);
    }
    const ys = (v) => Math.min(h, Math.max(0, -v / 90 * h)), one = metersNames(), tint = !metersOf ? "#ffad33" : metersOf.startsWith("stem:") ? colour(one[0]) : "#5fd0c0";
    // A channel stands in its own colour before the mix, in grey.
    if (metersOf) {
        g.beginPath(); g.moveTo(0, h);
        for (let i = 0; i < cols; i++) {
            const b0 = Math.floor(20 * Math.pow(1000, i / cols) / nyq * mixSpec.length), b1 = Math.max(b0 + 1, Math.ceil(20 * Math.pow(1000, (i + 1) / cols) / nyq * mixSpec.length));
            let v = -120; for (let b = b0; b < b1 && b < mixSpec.length; b++) v = Math.max(v, mixSpec[b]);
            g.lineTo(i / cols * w, ys(v));
        }
        g.lineTo(w, h); g.closePath(); g.fillStyle = "rgba(190,190,200,0.28)"; g.fill(); g.strokeStyle = "rgba(210,210,220,0.6)"; g.lineWidth = 1; g.stroke();
    }
    g.beginPath(); g.moveTo(0, h);
    for (let i = 0; i < cols; i++) g.lineTo(i / cols * w, ys(col[i]));
    g.lineTo(w, h); g.closePath(); g.fillStyle = tint; g.globalAlpha = metersOf ? 0.5 : 0.35; g.fill(); g.globalAlpha = 1;
    g.beginPath(); for (let i = 0; i < cols; i++) i ? g.lineTo(i / cols * w, ys(meter.holds[i])) : g.moveTo(0, ys(meter.holds[i]));
    g.strokeStyle = metersOf ? tint : "#ffd080"; g.lineWidth = 1; g.stroke();
    const key = [metersOf && ["the mix", "#c4c4cc"], metersOf && [$("#m-source").selectedOptions[0]?.textContent || "", tint]].filter(Boolean);
    let kx = w - 6; for (const [text, colr] of key.reverse()) { kx -= g.measureText(text).width; g.fillStyle = colr; g.fillText(text, kx, 12 * (window.devicePixelRatio || 1)); kx -= 12; }
    // Spectrogram: one column a frame, scrolling left.
    const [gg, gw, gh] = fit($("#m-gram"));
    gg.drawImage(gg.canvas, -1, 0);
    for (let y = 0; y < gh; y++) {
        const i = Math.floor((1 - y / gh) * (cols - 1)), v = Math.max(0, Math.min(1, (col[i] + 90) / 80));
        gg.fillStyle = `hsl(${30 + v * 20}, ${60 + v * 40}%, ${v * v * 70}%)`; gg.fillRect(gw - 1, y, 1, 1);
    }
    // Loudness over the last minute: short-term (amber) and momentary (dim), -40 to 0 LUFS.
    const [lg, lw, lh] = fit($("#m-loudhist"));
    lg.clearRect(0, 0, lw, lh); lg.strokeStyle = "#2a2a2e";
    for (const d of [-10, -20, -30]) { const y = -d / 40 * lh; lg.beginPath(); lg.moveTo(0, y); lg.lineTo(lw, y); lg.stroke(); }
    [...(metersOf ? [[2, "#a0a0aa"]] : []), [0, "#5a5a60"], [1, metersOf ? tint : "#ffad33"]].forEach(([k, colr]) => {
        lg.beginPath(); lg.strokeStyle = colr;
        meter.hist.forEach((v, i) => { const x = lw - (meter.hist.length - i) * lw / 600, y = Math.min(lh, Math.max(0, -v[k] / 40 * lh)); i ? lg.lineTo(x, y) : lg.moveTo(x, y); });
        lg.stroke();
    });
    // What the desk, its glue compressor and the limiter take off, 0 to 12 dB, with the last second's most held.
    const [rg, rw, rh] = fit($("#m-red")), red = engine.reduction;
    const live = red && performance.now() - red.at < 500;
    $("#m-red-note").textContent = live ? "(the desk, on the whole mix)" : state.piece && state.piece.defaults.master && state.piece.defaults.master.push !== undefined ? "(the desk: play to see it)" : "";
    rg.clearRect(0, 0, rw, rh);
    meter.redHold = meter.redHold || {desk: 0, glue: 0, limiter: 0};
    const dpr = window.devicePixelRatio || 1;
    rg.font = `${10 * dpr}px system-ui`;
    ["desk", "glue", "limiter"].forEach((k, i) => {
        const v = live ? red[k] || 0 : 0;
        meter.redHold[k] = Math.max(v, meter.redHold[k] - 0.05);
        const y = i * rh / 3, bh = rh / 3 - 3 * dpr, x0 = 52 * dpr, bw = rw - x0 - 40 * dpr;
        rg.fillStyle = "#8b8b90"; rg.fillText({desk: "overload", glue: "glue", limiter: "limiter"}[k], 2, y + bh - 2);
        rg.fillStyle = "#26262a"; rg.fillRect(x0, y + 1, bw, bh);
        rg.fillStyle = k === "limiter" ? "#ef5350" : "#ffad33"; rg.fillRect(x0, y + 1, Math.min(1, v / 12) * bw, bh);
        rg.fillStyle = "#ffd080"; rg.fillRect(x0 + Math.min(1, meter.redHold[k] / 12) * bw, y + 1, 2 * dpr, bh);
        rg.fillStyle = "#d8d8d8"; rg.fillText(live ? v.toFixed(1) + " dB" : "–", x0 + bw + 4 * dpr, y + bh - 2);
    });
    // Vectorscope: mid up, side across, the last 43 ms, fading; and the correlation of left and right.
    engine.analysers[engine.meterFrom].getFloatTimeDomainData(buf.l); engine.analysers[engine.meterFrom + 1].getFloatTimeDomainData(buf.r);
    const [sg, sw, sh] = fit($("#m-scope"));
    sg.fillStyle = "rgba(17,17,19,0.35)"; sg.fillRect(0, 0, sw, sh);
    sg.strokeStyle = "#2a2a2e"; sg.beginPath(); sg.moveTo(sw / 2, 0); sg.lineTo(sw / 2, sh); sg.moveTo(0, sh / 2); sg.lineTo(sw, sh / 2); sg.stroke();
    sg.fillStyle = "rgba(255,190,90,0.6)";
    let lr = 0, ll = 0, rr = 0;
    for (let i = 0; i < buf.l.length; i++) {
        const L = buf.l[i], R = buf.r[i]; lr += L * R; ll += L * L; rr += R * R;
        if (i % 2) continue;
        const x = sw / 2 + (L - R) * 0.7071 * sw * 0.45, y = sh / 2 - (L + R) * 0.7071 * sh * 0.45;
        sg.fillRect(x, y, 1.5, 1.5);
    }
    const c = ll > 1e-9 && rr > 1e-9 ? lr / Math.sqrt(ll * rr) : 0;
    meter.corr = meter.corr * 0.85 + c * 0.15;
    $("#m-corr").textContent = (ll > 1e-9 ? meter.corr.toFixed(2) : "");
    const [cg, cw, ch] = fit($("#m-corrbar"));
    cg.clearRect(0, 0, cw, ch); cg.fillStyle = "#2a2a2e"; cg.fillRect(cw / 2 - 1, 0, 2, ch);
    cg.fillStyle = meter.corr < 0 ? "#ef5350" : "#5fd068";
    const x0 = cw / 2, x1 = cw / 2 + meter.corr * cw / 2; cg.fillRect(Math.min(x0, x1), 2, Math.abs(x1 - x0), ch - 4);
}

// ---- meters, scopes and the playhead, drawn every frame ----
const buf = {l: new Float32Array(2048), r: new Float32Array(2048)};
const spectrum = new Uint8Array(1024);
let masterHold = 0;
function segColour(f) { return f > 0.93 ? "#ef5350" : f > 0.75 ? "#f2c14e" : "#5fd068"; }
function drawMeter(c, peak, hold) {
    if (c.width !== c.clientWidth || c.height !== c.clientHeight) { c.width = c.clientWidth; c.height = c.clientHeight; }
    const g = c.getContext("2d"), w = c.width, h = c.height;
    g.clearRect(0, 0, w, h);
    const db = 20 * Math.log10(Math.max(peak, 1e-5));
    const f = Math.max(0, Math.min(1, (db + 48) / 48)); // -48 dB to 0 dB
    const segs = 16;
    for (let s = 0; s < segs; s++) {
        const lit = (s + 1) / segs <= f + 0.001;
        g.fillStyle = lit ? segColour((s + 1) / segs) : "#26262a";
        const y = h - (s + 1) * (h / segs);
        g.fillRect(1, y + 1, w - 2, h / segs - 1.5);
    }
    const hf = Math.max(0, Math.min(1, (20 * Math.log10(Math.max(hold, 1e-5)) + 48) / 48));
    if (hf > 0) { g.fillStyle = segColour(hf); g.fillRect(1, h - hf * h, w - 2, 2); }
}
// The wave in `buf`, left and right together.
function drawScope(c, stroke) {
    if (c.width !== c.clientWidth || c.height !== c.clientHeight) { c.width = c.clientWidth; c.height = c.clientHeight; }
    const g = c.getContext("2d"), w = c.width, h = c.height, n = 1024;
    g.clearRect(0, 0, w, h);
    g.strokeStyle = stroke;
    g.lineWidth = 1.2;
    g.beginPath();
    // Start on an upward zero crossing so the wave stands still.
    let start = 0;
    for (let i = 1; i < n; i++) if (buf.l[i - 1] <= 0 && buf.l[i] > 0) { start = i; break; }
    for (let i = 0; i < n; i++) {
        const v = (buf.l[start + i] + buf.r[start + i]) / 2;
        const x = i / (n - 1) * w, y = h / 2 - v * h * 0.48;
        i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.stroke();
}
// The playhead, the time and the Play button.
const clock = (seconds) => { const t = Math.floor(Math.max(0, seconds) * 10 + 1e-6); return `${Math.floor(t / 600)}:${String(Math.floor(t / 10) % 60).padStart(2, "0")}.${t % 10}`; };
function setText(el, text) { if (el.textContent !== text) el.textContent = text; }
function drawPlayhead() {
    const list = songEntries().map((e) => entryInfo(state.piece, e)), at = head(), info = list[at.entry];
    if (!info) return;
    const beats = info.bars * 4, beat = Math.max(0, Math.min(at.beat, beats)), playing = engine.playing && !engine.ended;
    timeline.playhead(at.entry, beat, playing, showHead);
    showHead = false;
    editor.drawHead(at.entry === state.chosen ? beat : null);
    // Sections that are off take no time.
    const all = songEntries(), long = (n) => all.slice(0, n).reduce((t, e, i) => t + (list[i].off ? 0 : secondsOf(state.piece, e)), 0);
    setText($("#time"), clock(long(at.entry) + (info.off ? 0 : secondsOf(state.piece, all[at.entry], beat))));
    setText($("#length"), clock(long(all.length)));
    const pace = ((all[at.entry] || {}).auto || {})[TEMPO];
    setText($("#bpm"), `${pace && pace.length ? Math.round(autoValue(pace, beat)) : state.piece.bpm} BPM`);
    const b = Math.min(beat + 1e-6, beats - 1e-3);
    setText($("#pos"), `${info.name} · ${Math.floor(b / 4) + 1}.${Math.floor(b % 4) + 1}`);
    if ($("#play").classList.contains("playing") !== playing) {
        $("#play").classList.toggle("playing", playing);
        $("#play").title = $("#play").ariaLabel = playing ? "Pause (space)" : "Play (space)";
    }
}
function frame() {
    requestAnimationFrame(frame);
    if (state.piece) { drawPlayhead(); for (const p of $("#device").children) if (p.frame) p.frame(); }
    if (!engine.analysers || !engine.position || !state.piece) return;
    const playing = engine.playing;
    syncMeters();
    const loud = measureLoudness(performance.now(), playing);
    if ($("#meters").classList.contains("on")) drawMeters(loud);
    const mixing = $("#mixer").classList.contains("on");
    if (mixing) effects.frameSlots();
    if ($("#effects").classList.contains("on")) effects.frame();
    const sums = timeline.rows.filter((row) => row.group !== null).map((row) => ({row, l: new Float32Array(buf.l.length), r: new Float32Array(buf.r.length)}));
    for (const stem of [...state.piece.stems, "(mix)"]) {
        const r = rows[stem];
        if (!r) continue;
        const peak = engine.read(r.pair, buf);
        if (peak === null) continue;
        r.hold = Math.max(peak, r.hold * 0.97);
        for (const m of [r.meter, mixing ? r.stripMeter : null]) if (m) drawMeter(m, peak, r.hold);
        if (r.scope) drawScope(r.scope, colour(stem));
        for (const s of sums) if (s.row.stems.includes(stem)) for (let i = 0; i < buf.l.length; i++) { s.l[i] += buf.l[i]; s.r[i] += buf.r[i]; }
    }
    for (const [which, r] of mixing ? Object.entries(returnStrips) : []) {
        const pair = state.piece.returns[which].pair; // Given when the track goes to the engine, which can be after its strip is drawn.
        const peak = pair ? engine.read(pair, buf) : null;
        if (peak !== null) drawMeter(r.meter, peak, r.hold = Math.max(peak, r.hold * 0.97));
    }
    // A group's: its stems added together, as they are heard before the desk.
    for (const {row, l, r} of sums) {
        buf.l.set(l); buf.r.set(r);
        let peak = 0;
        for (let i = 0; i < l.length; i++) peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]));
        row.hold = Math.max(peak, (row.hold || 0) * 0.97);
        drawMeter(row.el.querySelector(".tl-head .meter"), peak, row.hold);
        const own = groupStrips.get(row.group);
        if (mixing && own) drawMeter(own.meter, peak, row.hold);
        drawScope(row.el.querySelector(".tl-head .scope"), "#d6d6dc");
    }
    // The mix: left and right peak, and its spectrum.
    const peak = engine.read(0, buf);
    masterHold = Math.max(peak, masterHold * 0.98);
    const mc = $("#master"), mg = mc.getContext("2d");
    mg.clearRect(0, 0, mc.width, mc.height);
    let pl = 0, pr = 0;
    for (let i = 0; i < buf.l.length; i++) { pl = Math.max(pl, Math.abs(buf.l[i])); pr = Math.max(pr, Math.abs(buf.r[i])); }
    [pl, pr].forEach((p, k) => {
        const f = Math.max(0, Math.min(1, (20 * Math.log10(Math.max(p, 1e-5)) + 48) / 48));
        const segs = 20, sw = mc.width / segs;
        for (let s = 0; s < segs; s++) {
            mg.fillStyle = (s + 1) / segs <= f + 0.001 ? segColour((s + 1) / segs) : "#26262a";
            mg.fillRect(s * sw + 1, 2 + k * 12, sw - 1.5, 10);
        }
    });
    const [sg, sw, sh] = fit($("#spectrum"));
    engine.analysers[0].getByteFrequencyData(spectrum);
    sg.clearRect(0, 0, sw, sh);
    const bands = 48, nyq = engine.ctx.sampleRate / 2;
    for (let b = 0; b < bands; b++) {
        const f0 = 30 * Math.pow(18000 / 30, b / bands), f1 = 30 * Math.pow(18000 / 30, (b + 1) / bands);
        const i0 = Math.floor(f0 / nyq * 1024), i1 = Math.max(i0 + 1, Math.floor(f1 / nyq * 1024));
        let v = 0;
        for (let i = i0; i < i1; i++) v = Math.max(v, spectrum[i]);
        const h = v / 255 * sh;
        sg.fillStyle = `hsl(${30 + b * 2}, 80%, ${45 + v / 255 * 20}%)`;
        sg.fillRect(b * sw / bands + 0.5, sh - h, sw / bands - 1, h);
    }
}

// A focus ring is for finding one's way with Tab. A browser also puts one on the button last clicked, at any key or on
// coming back to the page, so rings show only once Tab has been pressed, until the next click or leaving the page.
window.addEventListener("keydown", (e) => { if (e.key === "Tab" && !e.altKey && !e.ctrlKey && !e.metaKey) document.documentElement.dataset.tabbing = ""; }, true);
for (const t of ["pointerdown", "blur"]) window.addEventListener(t, (e) => { if (t !== "blur" || e.target === window) delete document.documentElement.dataset.tabbing; }, true);

// ---- starting ----
async function start() {
    await loadTracks();
    const [t, v] = decodeURIComponent(location.hash.slice(1)).split("/");
    if (!(t && v && await tryOpen(t, v)) && !state.track) { if (state.tracks.length) finder.show(); else newTrack(); } // (nothing to open yet)
    requestAnimationFrame(frame);
}
try {
    const was = localStorage.getItem("studio.tab");
    if ([...document.querySelectorAll(".tabs [data-tab]")].some((b) => b.dataset.tab === was)) showTab(was);
} catch (e) { /* the Mixer */ }
start();

// The engine waits for the browser to allow sound, which it does at a click or a key; the header says so until then.
const engineNote = $("#engine-note");
function engineFailed(e) { console.error(e); engineNote.textContent = "The engine did not start: " + e.message; engineNote.hidden = false; }
const wakers = ["pointerdown", "pointerup", "click", "keydown"], wake = () => engine.wake();
for (const t of wakers) window.addEventListener(t, wake, true);
engine.on((type) => {
    if (type === "load" && !engine.refused) engineNote.hidden = true;
    if (type === "refused") { engineNote.textContent = engine.refused === 1 ? "The engine had no room for one of this track's sounds: it will be silent" : `The engine had no room for ${engine.refused} of this track's sounds: they will be silent`; engineNote.hidden = false; }
});
engine.boot().catch(engineFailed);
const saying = setTimeout(() => { engineNote.hidden = false; }, 250); // Not where sound is allowed from the start.
engine.awake.then(() => {
    clearTimeout(saying);
    engineNote.hidden = true;
    for (const t of wakers) window.removeEventListener(t, wake, true);
});
