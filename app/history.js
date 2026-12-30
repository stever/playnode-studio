// Every state a track has been in, as a tree, kept in the track's own folder:
//   history/steps.jsonl  a line for each step, only ever added to: its id, the step it was made from, its label, when, the track's
//                        machines, and the text of its studio.json, as what differs from the step before (`head` and `tail` are how
//                        many characters are the same at the start and the end), with a whole text now and then
//   history/at.json      the step the track is at, the hash of what was last written to its files, and which way Redo goes from each step
// Undo goes to a step's parent, and an edit after an undo starts another branch: nothing is dropped. Where the files are found to be
// otherwise than they were left (changed by hand), that becomes a step too.
import { createHash, randomUUID } from "node:crypto";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { put, readJson, Refused } from "./files.js";

const FULL = 40; // A whole text at least this often along a branch.

const sorted = (x) => Array.isArray(x) ? x.map(sorted) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x;
const digest = (studio, machines) => createHash("sha1").update(JSON.stringify(sorted([studio, machines]))).digest("hex");

export class History {
    constructor(dir) { this.log = join(dir, "history", "steps.jsonl"); this.at = join(dir, "history", "at.json"); }

    static async open(dir) {
        const h = new History(dir);
        h.steps = new Map();
        let text = "";
        try { text = await readFile(h.log, "utf8"); } catch (e) { if (e.code !== "ENOENT") throw e; }
        for (const line of text.split("\n")) {
            if (!line) continue;
            let s;
            try { s = JSON.parse(line); } catch { continue; } // One that was cut off as it was written.
            // One made from a step that was lost cannot be read back, unless it is whole.
            if (s.parent && !h.steps.has(s.parent)) { if (s.head !== undefined) continue; s.parent = null; }
            h.steps.set(s.id, s);
        }
        const { head = null, hash = null, next = {} } = await readJson(h.at, {});
        Object.assign(h, { head: h.steps.has(head) ? head : null, hash, next });
        return h;
    }

    text(id) {
        const chain = [];
        for (let s = this.steps.get(id); ; s = this.steps.get(s.parent)) {
            if (!s) throw new Refused("That step is not in the history.");
            chain.push(s);
            if (s.head === undefined) break;
        }
        let text = chain.pop().text;
        for (const s of chain.reverse()) text = text.slice(0, s.head) + s.text + text.slice(text.length - s.tail);
        return text;
    }

    async add({ id, parent, label, at, text }, machines) {
        if (this.steps.has(id)) return;
        const step = { id, parent: this.steps.has(parent) ? parent : null, label, at, machines, depth: 0, text };
        if (step.parent) {
            const was = this.text(step.parent), room = Math.min(was.length, text.length);
            let head = 0, tail = 0;
            while (head < room && was[head] === text[head]) head++;
            while (tail < room - head && was[was.length - 1 - tail] === text[text.length - 1 - tail]) tail++;
            const depth = this.steps.get(step.parent).depth + 1, part = text.slice(head, text.length - tail);
            if (depth < FULL && part.length < text.length / 2) Object.assign(step, { depth, head, tail, text: part });
        }
        await mkdir(dirname(this.log), { recursive: true });
        await appendFile(this.log, `\n${JSON.stringify(step)}`); // (the new line first, so that one cut off does not spoil the next)
        this.steps.set(id, step);
    }

    async settle(head, studio, machines) {
        if (this.steps.has(head)) {
            this.head = head;
            this.hash = digest(studio, machines);
            for (let s = this.steps.get(head); s.parent; s = this.steps.get(s.parent)) this.next[s.parent] = s.id; // Redo goes back the way it came.
        }
        await put(this.at, JSON.stringify({ head: this.head, hash: this.hash, next: this.next }));
    }

    // A change the server made to the files, or found in them: a new step, or a move to one there is.
    async step(label, studio, machines, to) {
        if (!to) await this.add({ id: to = randomUUID(), parent: this.head, label, at: Date.now() / 1000, text: JSON.stringify(studio) }, machines);
        await this.settle(to, studio, machines);
    }

    // The page's new steps, the one it is at, and which way Redo now goes, [[id, next]].
    async save(studio, machines, { nodes = [], head, next = [] }) {
        for (const n of nodes) await this.add({ id: String(n.id), parent: n.parent, label: String(n.label), at: Number(n.at), text: String(n.text) }, machines);
        for (const [from, to] of next) if (this.steps.has(from) && this.steps.has(to)) this.next[from] = to;
        await this.settle(head, studio, machines);
    }

    // The tree as the page needs it, without the texts, oldest first.
    async tree(studio, machines) {
        if (!this.head) await this.step("As first opened", studio, machines);
        else if (this.hash !== digest(studio, machines)) await this.step("Changed outside the studio", studio, machines);
        return { head: this.head, nodes: [...this.steps.values()].map((s) => [s.id, s.parent, s.label, s.at, this.next[s.id] ?? null]) };
    }

    state(id) { return { text: this.text(id), machines: this.steps.get(id).machines }; }
}
