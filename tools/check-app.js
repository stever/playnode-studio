// Starts the app that is in dist/ (npm run dist), makes a track in it and has it worked out as audio, with no sound card needed.
// With CHECK_PICTURES=<folder>, on a Mac, it also takes pictures of the window, as itself, larger, smaller and in full screen.
// It fails if the window does not open, the page is not this version, or the track is silent. Nothing of the person's is touched.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { version } from "./release.js";

const dist = fileURLToPath(new URL("../dist/", import.meta.url)), PORT = 9471;
const places = {
    linux: ["linux-unpacked/playnode-studio"], win32: ["win-unpacked/Playnode Studio.exe"],
    darwin: (process.arch === "arm64" ? ["mac-arm64"] : ["mac"]).map((d) => `${d}/Playnode Studio.app/Contents/MacOS/Playnode Studio`),
}[process.platform] || [];
const app = places.map((p) => join(dist, p)).find(existsSync);
if (!app) { console.error(`No app for this system in dist/ (${existsSync(dist) ? readdirSync(dist).join(", ") : "no such folder"}). Run npm run dist first.`); process.exit(1); }

const dir = mkdtempSync(join(tmpdir(), "studio-check-")), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const run = spawn(app, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${join(dir, "profile")}`, "--mute-audio", ...(process.platform === "linux" ? ["--no-sandbox"] : [])],
    { env: { ...process.env, STUDIO_DIR: join(dir, "tracks") }, stdio: ["ignore", "pipe", "pipe"] });
let failed = null, said = "";
for (const s of [run.stdout, run.stderr]) s.on("data", (d) => { said = (said + d).slice(-3000); });
run.on("error", (e) => { failed = e; });
const gone = new Promise((r) => run.on("exit", r));

// In the page: a new track, as a person makes one, and then its audio.
const inPage = async () => {
    const until = async (what, find) => { for (let i = 0; i < 300; i++) { const x = await find(); if (x) return x; await new Promise((r) => setTimeout(r, 100)); } throw new Error(`Never came: ${what}`); };
    const card = await until("the list of instruments", () => document.querySelector('.ic-card[data-id="haar"]'));
    card.click();
    const name = document.querySelector(".i-name");
    name.value = "check"; name.dispatchEvent(new Event("input", { bubbles: true }));
    document.querySelector(".i-ok").click();
    await until("the new track", () => window.studio.state.piece && window.studio.state.track === "check");
    await until("the drums' row", () => document.querySelector(".tl-row"));
    const { renderTrack } = await import("/js/export.js"), made = await renderTrack(window.studio.engine), about = await (await fetch("/api/about")).json();
    let peak = 0;
    for (const c of made.channels) for (const x of c) peak = Math.max(peak, Math.abs(x));
    return { version: about.version, seconds: made.channels[0].length / made.rate, peak };
};

try {
    let page;
    for (let i = 0; i < 300 && !page && !failed && run.exitCode === null; i++) {
        await wait(200);
        try { page = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === "page" && t.url.startsWith("http")); } catch { /* not up yet */ }
    }
    if (!page) throw failed || new Error("The window did not open");
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error("The page could not be reached")); });
    let count = 0;
    const asked = new Map();
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (asked.has(d.id)) asked.get(d.id)(d); };
    const evaluate = (expression) => new Promise((ok, no) => {
        asked.set(++count, ok);
        setTimeout(() => no(new Error("No answer from the page in two minutes")), 120000).unref();
        ws.send(JSON.stringify({ id: count, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true, userGesture: true } }));
    });
    // The window is there before its page is: until then there is nothing in it to ask.
    let ready = false;
    for (let i = 0; i < 300 && !ready; i++) { ready = (await evaluate("document.readyState === 'complete' && !!window.studio")).result?.result?.value === true; if (!ready) await wait(200); }
    if (!ready) throw new Error("The page did not load");
    const answer = await evaluate(`(${inPage})()`);
    if (process.env.CHECK_PICTURES && process.platform === "darwin") {
        const bar = `(() => { const at = (s) => Math.round(document.querySelector(s).getBoundingClientRect().left * devicePixelRatio / window.dpr0); return "menu button at " + at("#burger") + ", zoom " + (devicePixelRatio / window.dpr0).toFixed(2) + ", full screen " + (innerHeight === screen.height); })()`;
        mkdirSync(process.env.CHECK_PICTURES, { recursive: true });
        await evaluate("window.dpr0 = devicePixelRatio");
        for (const [name, ...does] of [["plain"], ["larger", "larger", "larger"], ["smaller", "actual", "smaller", "smaller"], ["full", "actual", "full"], ["back", "full"]]) {
            for (const what of does) { await evaluate(`window.studioApp.ask("${what}")`); await wait(300); }
            await wait(2500);
            console.log(name, (await evaluate(bar)).result?.result?.value);
            try { execFileSync("screencapture", ["-x", join(process.env.CHECK_PICTURES, `${name}.png`)]); } catch (e) { console.log(`No picture: ${e.message}`); }
        }
    }
    ws.close();
    const bad = answer.error || answer.result.exceptionDetails;
    if (bad) throw new Error(bad.exception?.description || bad.message || "The page failed");
    const { value } = answer.result.result;
    if (value.version !== version()) throw new Error(`The app says it is ${value.version}, and package.json ${version()}`);
    if (!(value.peak > 0.01)) throw new Error("The track is silent");
    console.log(`Playnode Studio ${value.version} on ${process.platform}: a track of ${value.seconds.toFixed(1)} s, peak ${value.peak.toFixed(2)}`);
} catch (e) { console.error(`${e.message}\n${said}`); process.exitCode = 1; }
run.kill();
await Promise.race([gone, wait(5000)]);
try { rmSync(dir, { recursive: true, maxRetries: 5, retryDelay: 300 }); } catch { /* Windows may still hold a file of it */ }
process.exit();
