// The studio's server: the page, the engine, the instruments and the person's tracks, to this machine only. Run from source it is
// started by serve.js, for a browser; in the app main.js starts it, for the app's own window.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { Refused } from "./files.js";
import { readEffects, readInstruments } from "./instruments.js";
import { Tracks } from "./tracks.js";

export const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

const TYPES = {
    ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
    ".json": "application/json", ".map": "application/json", ".svg": "image/svg+xml", ".wasm": "application/wasm",
};

// Where each path is served from, the longest first.
export const PLACES = [
    ["/supersonic-core/", join(ROOT, "node_modules", "supersonic-scsynth-core")],
    ["/supersonic/", join(ROOT, "node_modules", "supersonic-scsynth", "dist")],
    ["/cm/", join(ROOT, "node_modules")],
    ["/instruments/", join(ROOT, "instruments")],
    ["/effects/", join(ROOT, "effects", "compiled")],
    ["/synths/", join(ROOT, "synths", "compiled")],
    ["/", join(ROOT, "web")],
];

const HEADERS = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    // The engine shares memory between threads, which a browser only allows a page that is isolated like this.
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Embedder-Policy": "require-corp",
    "Cross-Origin-Resource-Policy": "same-origin",
};

// The packages the notes' text editor is made of (the import map in web/index.html); no other is served.
const EDITOR = /^\/cm\/(@codemirror\/|@lezer\/|@marijn\/find-cluster-break\/|crelt\/|style-mod\/|w3c-keyname\/)/;

function fileFor(path) {
    const [prefix, dir] = PLACES.find(([p]) => path.startsWith(p));
    if (prefix === "/cm/" && !EDITOR.test(path)) return null;
    const file = normalize(join(dir, path.slice(prefix.length) || "index.html"));
    return file.startsWith(dir + sep) ? file : null;
}

const MOST = 64e6; // The longest thing the page may send, in bytes.
async function bodyOf(req) {
    const parts = [];
    let size = 0;
    for await (const part of req) {
        if ((size += part.length) > MOST) throw new Refused("That is too much to save at once.");
        parts.push(part);
    }
    try { const b = JSON.parse(Buffer.concat(parts).toString("utf8")); if (b && typeof b === "object") return b; } catch { /* said below */ }
    throw new Refused("That could not be read.");
}

export const tracksFolder = (documents = join(homedir(), "Documents")) => join(documents, "Playnode Studio");

// `dir` is the folder the tracks are kept in.
export async function startServer({ port = 0, dir = tracksFolder() } = {}) {
    const instruments = await readInstruments(ROOT), effects = await readEffects(ROOT), tracks = new Tracks(dir, instruments, effects.returns);
    const voices = new Map(instruments.flatMap((i) => (i.kind === "drums" ? i.voices.map((v) => v.name) : [i.id]).map((v) => [v, i.id])));
    let hosts;

    // One thing at a time is done to the tracks, so that two pages do not write over each other's half-done work.
    let last = Promise.resolve();
    const inTurn = (fn) => { const now = last.then(fn); last = now.catch(() => {}); return now; };

    const READ = {
        "/api/about": async () => ({ version: JSON.parse(await readFile(join(ROOT, "package.json"), "utf8")).version }),
        "/api/tracks": () => tracks.list(),
        "/api/session": (q) => tracks.session(q.track, q.version),
        "/api/history": (q) => tracks.state(q.track, q.version, q.node),
        "/api/moved": (q) => ({ track: tracks.moved.get(q.track) ?? null }), // What a track the page has open is called now.
        "/api/machines": () => tracks.catalogue,
        "/api/presets": () => tracks.presets(),
        "/api/sounds": () => tracks.sounds(),
        "/api/effects": () => ({ ...effects, defs: [...["fx_tap", "fx_return"].map((n) => `/synths/${n}.scsyndef`), ...Object.keys(effects.devices).map((n) => `/effects/fx_${n}.scsyndef`)] }),
    };
    const WRITE = {
        "/api/rack": (b) => tracks.make(b.track, b.bpm, b.machines),
        "/api/instruments": (b) => tracks.setMachines(b.track, b.version, b.machines, b.studio, b.label, b.node),
        "/api/save": (b) => tracks.save(b.track, b.version, b.studio, b.history),
        "/api/notes": (b) => tracks.writeNotes(b.track, b.version, b.notes),
        "/api/rename": (b) => tracks.rename(b.track, b.name),
        "/api/delete": (b) => tracks.delete(b.track, b.version),
        "/api/presets": (b) => tracks.presets(b),
    };

    const server = createServer(async (req, res) => {
        const send = (code, type, body) => {
            res.writeHead(code, { ...HEADERS, "Content-Type": type });
            res.end(req.method === "HEAD" ? undefined : body);
        };
        try {
            // Another site's name pointed at this machine must not be able to read the studio.
            if (!hosts.includes(req.headers.host)) return send(403, "text/plain", "Not this machine's name");
            const url = new URL(req.url, "http://localhost"), path = decodeURIComponent(url.pathname);
            const json = async (what) => send(200, TYPES[".json"], JSON.stringify(await inTurn(what)));
            const ours = !req.headers.origin || hosts.some((h) => req.headers.origin === `http://${h}`);
            // (As with JSON below, a page elsewhere cannot send this kind unasked.)
            if (req.method === "POST" && path === "/api/audio") {
                if (req.headers["content-type"] !== "audio/wav" || !ours) return send(403, "text/plain", "Only the studio's own page may save");
                return await json(() => tracks.saveAudio(url.searchParams.get("track"), url.searchParams.get("version"), req));
            }
            if (req.method === "POST") {
                // A page elsewhere can send a form here unasked, but not JSON, nor from an address of ours.
                if (!/^application\/json\b/.test(req.headers["content-type"] ?? "") || !ours) return send(403, "text/plain", "Only the studio's own page may write");
                if (!Object.hasOwn(WRITE, path)) return send(404, TYPES[".json"], JSON.stringify({ error: "not found" }));
                const body = await bodyOf(req);
                return await json(() => WRITE[path](body));
            }
            if (req.method !== "GET" && req.method !== "HEAD") return send(405, "text/plain", "Only reading and saving");
            if (Object.hasOwn(READ, path)) return await json(() => READ[path](Object.fromEntries(url.searchParams)));
            if (path.startsWith("/api/")) return send(404, TYPES[".json"], JSON.stringify({ error: "not found" }));
            // A track's base, and its synths, which are the mixer's and its instruments'.
            const base = path.match(/^\/base\/([a-z0-9-]+)\/(?:(bundle\.json)|synthdefs\/(\w+)\.scsyndef)$/);
            if (base?.[2]) return await json(() => tracks.bundle(base[1]));
            if (base) return send(200, "application/octet-stream", await readFile(voices.has(base[3]) ? join(ROOT, "instruments", voices.get(base[3]), "synthdefs", `${base[3]}.scsyndef`) : join(ROOT, "synths", "compiled", `${base[3]}.scsyndef`)));
            // And its studio.json as it is on the disk, which the page looks at for changes made by hand.
            const own = path.match(/^\/tracks\/([^/]+)\/([^/]+)\/studio\.json$/);
            if (own) return send(200, TYPES[".json"], await inTurn(async () => readFile(join(await tracks.version(own[1], own[2]), "studio.json"))));
            const file = path.includes("\0") ? null : fileFor(path);
            if (!file) return send(404, "text/plain", "Not found");
            return send(200, TYPES[extname(file)] ?? "application/octet-stream", await readFile(file));
        } catch (e) {
            if (e instanceof Refused) return send(400, TYPES[".json"], JSON.stringify({ error: e.message }));
            if (e instanceof URIError || e.code === "ERR_INVALID_URL") return send(400, "text/plain", "Not a path");
            if (e.code === "ENOENT" || e.code === "EISDIR" || e.code === "ENOTDIR") return send(404, "text/plain", "Not found");
            console.error(e);
            return send(500, TYPES[".json"], JSON.stringify({ error: `The studio could not do that: ${e.message}` }));
        }
    });
    await new Promise((resolve, reject) => server.once("error", reject).listen(port, "127.0.0.1", resolve));
    const at = server.address().port;
    hosts = [`127.0.0.1:${at}`, `localhost:${at}`];
    return { url: `http://127.0.0.1:${at}/`, close: () => new Promise((done) => { server.close(done); server.closeAllConnections(); }) };
}
