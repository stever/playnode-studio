// menu.js — a context menu. showMenu(event, items), where an item is {label, key, about, run, off, on, danger, mono}: `about` a few words on it, in grey; `key` the
// shortcut shown at its right, `off` greyed, `on` ticked, `mono` in letters of one width (a row of steps), `colour` a square of it before the label; null draws a line, and a line at an end is dropped.
let open = null;

export function closeMenu() { if (open) open(); }

export function showMenu(e, items) {
    e.preventDefault();
    e.stopPropagation();
    closeMenu();
    const back = document.createElement("div"), menu = document.createElement("div"), had = document.activeElement;
    back.className = "menu-back";
    menu.className = "menu";
    menu.setAttribute("role", "menu");
    const list = items.filter((x) => x !== undefined && x !== false && x !== "").filter((x, i, a) => x !== null || (i > 0 && i < a.length - 1 && a[i - 1] !== null));
    const buttons = [];
    for (const item of list) {
        if (item === null) { const line = document.createElement("div"); line.className = "menu-line"; menu.appendChild(line); continue; }
        const b = document.createElement("button");
        b.type = "button";
        b.setAttribute("role", "menuitem");
        b.className = (item.danger ? "danger" : "") + (item.mono ? " mono" : "");
        b.disabled = !!item.off;
        b.innerHTML = `<span class="tick"></span><span class="label"></span><span class="key"></span>`;
        b.children[0].textContent = item.on ? "✓" : "";
        b.children[1].textContent = item.label;
        b.children[2].textContent = item.key || "";
        if (item.about) { const a = document.createElement("span"); a.className = "about"; a.textContent = b.title = item.about; b.children[1].after(a); }
        if (item.colour) { const c = document.createElement("i"); c.className = "colour"; c.style.background = item.colour; b.children[0].after(c); }
        b.addEventListener("click", () => { closeMenu(); item.run(); });
        b.addEventListener("pointerenter", () => { if (!b.disabled) b.focus(); });
        if (!b.disabled) buttons.push(b);
        menu.appendChild(b);
    }
    const key = (ev) => {
        // While it is open the keys are the menu's, not the page's.
        ev.stopPropagation();
        const at = buttons.indexOf(document.activeElement), n = buttons.length;
        const go = {ArrowDown: at + 1, ArrowUp: at < 0 ? n - 1 : at - 1, Home: 0, End: n - 1}[ev.key];
        if (ev.key === "Escape" || ev.key === "Tab") { ev.preventDefault(); closeMenu(); }
        else if (go !== undefined && n) { ev.preventDefault(); buttons[(go + n) % n].focus(); }
        else if (ev.key !== "Enter" && ev.key !== " ") ev.preventDefault();
    };
    open = () => {
        open = null;
        back.remove();
        window.removeEventListener("keydown", key, true);
        window.removeEventListener("resize", closeMenu);
        window.removeEventListener("blur", closeMenu);
        if (had && had !== document.body && had.isConnected) had.focus({preventScroll: true});
    };
    // A press outside only closes it; the right button there opens the menu of what is under it.
    back.addEventListener("pointerdown", (ev) => { if (ev.target === back && ev.button !== 2) closeMenu(); });
    back.addEventListener("wheel", (ev) => { if (ev.target === back) closeMenu(); }, {passive: true});
    back.addEventListener("contextmenu", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (ev.target !== back) return;
        closeMenu();
        const under = document.elementFromPoint(ev.clientX, ev.clientY);
        if (under) under.dispatchEvent(new MouseEvent("contextmenu", {bubbles: true, cancelable: true, clientX: ev.clientX, clientY: ev.clientY, button: 2}));
    });
    window.addEventListener("keydown", key, true);
    window.addEventListener("resize", closeMenu);
    window.addEventListener("blur", closeMenu);
    back.appendChild(menu);
    document.body.appendChild(back);
    // Kept inside the window: to the left of the pointer, or up, where there is no room.
    const w = menu.offsetWidth, h = menu.offsetHeight;
    menu.style.left = Math.max(4, e.clientX + w > innerWidth - 4 ? e.clientX - w : e.clientX) + "px";
    menu.style.top = Math.max(4, e.clientY + h > innerHeight - 4 ? Math.min(e.clientY, innerHeight - 4) - h : e.clientY) + "px";
    menu.tabIndex = -1;
    menu.focus({preventScroll: true});
}
