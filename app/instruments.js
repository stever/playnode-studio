// The instruments this studio has. An instrument is a folder in instruments/ holding an instrument.json, and it
// is only used if instruments/approved.json names it. Anything else in there is an error, not something to skip:
// an instrument that has not been approved must not be in the repository or in a build at all. So it is with the effects.
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

export async function readInstruments(root) {
    const dir = join(root, "instruments");
    const { approved } = JSON.parse(await readFile(join(dir, "approved.json"), "utf8"));
    const folders = (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort();
    const extra = folders.filter((id) => !approved.includes(id));
    if (extra.length) throw new Error(`Not approved, so may not be here: ${extra.join(", ")} (instruments/approved.json)`);
    const missing = approved.filter((id) => !folders.includes(id));
    if (missing.length) throw new Error(`Approved, but not here: ${missing.join(", ")} (instruments/)`);
    return Promise.all(folders.map(async (id) => ({ ...JSON.parse(await readFile(join(dir, id, "instrument.json"), "utf8")), id })));
}

// The effects a channel can have (effects/effects.json), and which of them a new track's return tracks begin with.
export async function readEffects(root) {
    const { effects } = JSON.parse(await readFile(join(root, "instruments", "approved.json"), "utf8"));
    const { devices, returns } = JSON.parse(await readFile(join(root, "effects", "effects.json"), "utf8")), here = Object.keys(devices);
    const extra = here.filter((id) => !effects.includes(id)), missing = effects.filter((id) => !here.includes(id));
    if (extra.length || missing.length) throw new Error(`The effects are not those approved: ${[...extra, ...missing].join(", ")} (instruments/approved.json)`);
    return { devices, returns };
}
