// What a release needs to know: `version`, the one in package.json; `notes`, what CHANGELOG.md says of it; `check`, that both are fit for one.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
export const version = () => JSON.parse(read("package.json")).version;
// The part of the change log under "## <version>", to the next such heading; null where there is none, or nothing in it.
export function notes(of = version(), log = read("CHANGELOG.md")) {
    const parts = log.split(/^## /m).slice(1), mine = parts.find((p) => p.split(/\s/, 1)[0] === of);
    return (mine && mine.slice(mine.indexOf("\n") + 1).trim()) || null;
}
export function faults() {
    const v = version(), lock = JSON.parse(read("package-lock.json"));
    return [
        !/^\d+\.\d+\.\d+$/.test(v) && `package.json: "${v}" is not a version like 0.1.0`,
        (lock.version !== v || lock.packages[""].version !== v) && `package-lock.json has another version than package.json (${v}): use npm version`,
        !notes() && `CHANGELOG.md says nothing under "## ${v}"`,
    ].filter(Boolean);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const wrong = faults(), say = { version, notes, check: () => `${version()} is ready to release` }[process.argv[2]];
    if (!say) { console.error("node tools/release.js version | notes | check"); process.exitCode = 1; }
    else if (wrong.length) { console.error(wrong.join("\n")); process.exitCode = 1; }
    else console.log(say());
}
