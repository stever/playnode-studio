// What the page may ask of the window it is in (web/js/main.js, the menu at the top left). In a browser there is no `studioApp`.
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("studioApp", { platform: process.platform, ask: (what) => ipcRenderer.send("studio", what), show: (path) => ipcRenderer.send("show", path) });
