// npm start: the studio from source, for a browser. PORT chooses the port, and STUDIO_DIR the folder the tracks are kept in.
import { startServer, tracksFolder } from "./server.js";

const port = Number(process.env.PORT ?? 8379), dir = process.env.STUDIO_DIR || tracksFolder();
try {
    const { url } = await startServer({ port, dir });
    console.log(`Playnode Studio is at ${url} (Ctrl-C stops it). Tracks are kept in ${dir}`);
} catch (e) {
    console.error(e.code === "EADDRINUSE" ? `Port ${port} is in use. Choose another: PORT=8380 npm start` : e.message);
    process.exitCode = 1;
}
