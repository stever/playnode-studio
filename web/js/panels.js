// panels.js — how large the instruments' own panels are drawn: as large as the Instrument tab has room for, so they follow the
// panel under the arrangement as it is dragged. They are all one height, but for one that says it is higher (data-high), which is drawn that much smaller, so that the whole of it is in view and it stands as high as the others.
const HIGH = 412, WIDE = 1264, STRIP = 74; // the height they have (studio.css, --panel-h), the widest of them, and the channel's strip beside it, which is drawn as large as they are
const GAP = 8, EDGE = 20;                // between a panel and the strip; the space around them all
const LEAST = 0.7, MOST = 2;            // smaller than this could not be read: the tab scrolls instead

export function fitPanels(pane) {
    const fit = () => {
        const w = pane.offsetWidth - EDGE, h = pane.offsetHeight - EDGE;
        if (w <= 0 || h <= 0) return; // Its tab is hidden.
        const tall = Math.max(HIGH, ...[...pane.querySelectorAll(":scope > [data-high]")].map((p) => +p.dataset.high));
        const most = Math.min((w - GAP) / (WIDE + STRIP), h / tall);
        pane.style.setProperty("--fit", Math.max(LEAST * HIGH / tall, Math.min(MOST, Math.floor(most * 200) / 200)));
        // A scrollbar from before takes room, which can push the strip under and so keep itself there: laid out once without it.
        pane.style.overflow = "hidden"; pane.offsetHeight; pane.style.overflow = "";
    };
    new ResizeObserver(fit).observe(pane);
    new MutationObserver(fit).observe(pane, {childList: true}); // Another instrument is shown.
}
