// The studio as an app: its own server, on a free port, and one window that shows it.
import { mkdirSync } from "node:fs";
import { resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, shell } from "electron";
import { startServer, tracksFolder } from "./server.js";

const MAC = process.platform === "darwin";
let url, win;

// On a Mac the window has no title bar of its own: the page's top bar is it, 40 px high (web/studio.css, #top), with the
// three buttons in it. They keep their size when the page is made larger or smaller, so they are put in the middle of it again.
function placeButtons() { if (MAC && win) win.setWindowButtonPosition({ x: 14, y: Math.max(4, Math.round((40 * win.webContents.getZoomFactor() - 14) / 2)) }); }

function open() {
    win = new BrowserWindow({
        width: 1280, height: 820, minWidth: 800, minHeight: 500, backgroundColor: "#17181a", title: "Playnode Studio",
        // Windows and macOS take it from the app itself.
        ...(MAC ? { titleBarStyle: "hiddenInset", titleBarOverlay: true, trafficLightPosition: { x: 14, y: 13 } } : {}),
        ...(process.platform === "linux" ? { icon: fileURLToPath(new URL("icon.png", import.meta.url)) } : {}),
        webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, preload: fileURLToPath(new URL("preload.cjs", import.meta.url)) },
    });
    // The page has a menu button of its own. The bar is kept, out of sight, for its keys; a Mac's is not in the window.
    if (!MAC) win.setMenuBarVisibility(false);
    win.on("closed", () => { win = null; });
    // The window only ever shows the studio. Links to anywhere else open in the person's browser.
    win.webContents.setWindowOpenHandler(({ url: to }) => {
        if (/^https:/.test(to)) shell.openExternal(to);
        return { action: "deny" };
    });
    win.webContents.on("will-navigate", (e) => { if (new URL(e.url).origin !== new URL(url).origin) e.preventDefault(); });
    win.loadURL(url);
}

async function start() {
    nativeTheme.themeSource = "dark"; // The studio is dark whatever the system is: so are its window, menus and questions.
    const dir = process.env.STUDIO_DIR || tracksFolder(app.getPath("documents"));
    const showTracks = () => { mkdirSync(dir, { recursive: true }); shell.openPath(dir); };
    const zoom = (by) => { const w = win.webContents; w.setZoomLevel(by ? Math.max(-4, Math.min(4, w.getZoomLevel() + by)) : 0); };
    const asked = {
        folder: showTracks, full: () => win.setFullScreen(!win.isFullScreen()), quit: () => app.quit(),
        bar: placeButtons, larger: () => zoom(0.5), smaller: () => zoom(-0.5), actual: () => zoom(0),
    };
    ipcMain.on("studio", (e, what) => { if (win && e.sender === win.webContents && Object.hasOwn(asked, what)) asked[what](); });
    // A file of a track's, shown in its folder: only one that is in the tracks' own.
    ipcMain.on("show", (e, path) => { if (win && e.sender === win.webContents && typeof path === "string" && resolve(path).startsWith(resolve(dir) + sep)) shell.showItemInFolder(resolve(path)); });
    Menu.setApplicationMenu(Menu.buildFromTemplate([
        ...(MAC ? [{ role: "appMenu" }] : [{ role: "fileMenu" }]),
        { role: "editMenu" }, { role: "viewMenu" }, { role: "windowMenu" },
        { role: "help", submenu: [
            { label: "Your tracks' folder", click: showTracks },
            { label: "Playnode", click: () => shell.openExternal("https://playnode.net") },
            { label: "Source code", click: () => shell.openExternal("https://github.com/stever/playnode-studio") },
        ] },
    ]));
    // The same port each time, so that what the page keeps for itself (the panel shown, the section chosen) is there again.
    ({ url } = await startServer({ port: 28379, dir }).catch((e) => { if (e.code === "EADDRINUSE") return startServer({ dir }); throw e; }));
    open();
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
    app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
    app.on("window-all-closed", () => { if (!MAC) app.quit(); });
    app.on("activate", () => { if (url && !win) open(); });
    // Not awaited here: Electron is not ready until this file has finished loading.
    app.whenReady().then(start).catch((e) => { dialog.showErrorBox("Playnode Studio could not start", e.message); app.exit(1); });
}
