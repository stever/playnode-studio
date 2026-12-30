import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { PLACES, ROOT, startServer } from "../app/server.js";

let server;
let dir;
before(async () => { dir = await mkdtemp(join(tmpdir(), "studio-")); server = await startServer({ dir }); });
after(async () => { await server.close(); await rm(dir, { recursive: true }); });

// Plain http, since fetch tidies a path and will not set Host.
const get = (path, headers = {}, method = "GET") => new Promise((resolve, reject) => {
    const { hostname, port } = new URL(server.url);
    request({ hostname, port, path, headers, method }, (res) => { res.resume(); res.on("end", () => resolve(res)); }).on("error", reject).end();
});

test("the page is isolated, as the engine needs", async () => {
    const r = await get("/");
    assert.equal(r.statusCode, 200);
    assert.equal(r.headers["cross-origin-opener-policy"], "same-origin");
    assert.equal(r.headers["cross-origin-embedder-policy"], "require-corp");
});

test("the engine is served", async () => {
    assert.equal((await get("/supersonic/supersonic.js")).statusCode, 200);
    const wasm = await get("/supersonic-core/wasm/clockwork-scsynth.wasm");
    assert.equal(wasm.statusCode, 200);
    assert.equal(wasm.headers["content-type"], "application/wasm");
});

test("nothing outside the page's folders is served", async () => {
    for (const path of ["/../package.json", "/%2e%2e/package.json", "/..%2fpackage.json", "/..%5cpackage.json", "/supersonic/..%2fpackage.json", "/cm/electron/package.json", "/cm/crelt/..%2f..%2fpackage.json", "/base/../package.json", "/api/nothing", "/nothing"])
        assert.equal((await get(path)).statusCode, 404, path);
    assert.equal((await get("/%zz")).statusCode, 400);
});

test("the notes' editor is served", async () => {
    const page = await readFile(join(ROOT, "web", "index.html"), "utf8"), parts = page.match(/"\/cm\/[^"]+"/g);
    assert.ok(parts.length > 10);
    for (const p of parts) assert.equal((await get(JSON.parse(p))).statusCode, 200, p);
});

test("only the studio's own page may write", async () => {
    const own = { "Content-Type": "application/json" };
    assert.equal((await get("/api/rack", { "Content-Type": "text/plain" }, "POST")).statusCode, 403);
    assert.equal((await get("/api/rack", { ...own, Origin: "https://example.com" }, "POST")).statusCode, 403);
    assert.equal((await get("/api/rack", { ...own, Host: "example.com" }, "POST")).statusCode, 403);
    assert.equal((await get("/api/rack", own, "POST")).statusCode, 400); // (nothing was sent)
    assert.deepEqual(await readdir(dir), []);
});

test("a track's audio is kept in its folder, and never over what was there", async () => {
    const post = (path, type, body, headers = {}) => fetch(server.url + path, { method: "POST", headers: { "Content-Type": type, ...headers }, body });
    await post("api/rack", "application/json", JSON.stringify({ track: "sung", bpm: 120, machines: ["dunt"] }));
    const to = "api/audio?track=sung&version=2-studio", wav = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(200000, 7)]);
    for (const file of ["sung.wav", "sung-2.wav"]) {
        const r = await post(to, "audio/wav", wav);
        assert.equal((await r.json()).file, file);
        assert.deepEqual(await readFile(join(dir, "sung", "audio", file)), wav);
    }
    assert.equal((await post(to, "audio/wav", Buffer.from("not one"))).status, 400);
    assert.equal((await post(to, "audio/wav", Buffer.alloc(0))).status, 400);
    assert.equal((await post("api/audio?track=../sung&version=2-studio", "audio/wav", wav)).status, 400);
    assert.equal((await post("api/audio?track=none&version=2-studio", "audio/wav", wav)).status, 400);
    assert.equal((await post(to, "text/plain", wav)).status, 403);
    assert.equal((await post(to, "audio/wav", wav, { Origin: "https://example.com" })).status, 403);
    assert.deepEqual((await readdir(join(dir, "sung", "audio"))).sort(), ["sung-2.wav", "sung.wav"]);
    await rm(join(dir, "sung"), { recursive: true });
});

test("another host's name is refused", async () => {
    assert.equal((await get("/", { Host: "example.com" })).statusCode, 403);
    assert.equal((await get("/", {}, "PUT")).statusCode, 405);
});

test("every folder of ours that is served is in the packaged app", async () => {
    const { build } = JSON.parse(await readFile(join(ROOT, "package.json"), "utf8"));
    for (const [at, dir] of PLACES) {
        const top = relative(ROOT, dir).split(sep)[0];
        assert.ok(top === "node_modules" || build.files.includes(top), at); // (packages go in by themselves)
    }
});
