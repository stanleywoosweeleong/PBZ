# 榴莲PBZ催花 · PBZ Durian Flowering · Pembungaan Durian PBZ

An offline guide for durian growers on flower induction with PBZ (paclobutrazol, sold under names such as Cultar), built from published Thai, Vietnamese and Cambodian practice and research (no Lao guide was found, and the app says so). It covers what PBZ does, a readiness check before spraying, a season date planner (Musang King, Monthong, Ri6), the steps of one season, a mixing calculator (10% / 15% powder, 25% liquid or any other product; 过山泵 or knapsack; per tank, per tree, total, fertiliser after spraying), a GA3 calculator, how each country does it, signs of overuse, how to recover, residues and limits. 中文 (default) / English / Malay / Tiếng Việt / ភាសាខ្មែរ. The Vietnamese and Khmer text is a machine-assisted translation kept as word lists keyed by the English (the same approach as the Tiger Stripe app); numbers, units and citations are unchanged, and corrections from Vietnamese and Cambodian growers are welcome. Every figure links to its source; where no source was found the app says so instead of guessing.

Live: https://stanleywoosweeleong.github.io/PBZ/

## Files
- `index.html` – the whole app (text, drawings, logic)
- `sw.js` – offline copy that updates itself (a new `index.html` is only saved if it names the app and ends with `</html>`, so a cut-off download or a Wi-Fi login page can't replace it; a download that hangs is given up after 60 seconds and the saved app stays); looks only in its own cache (`pbzguide-shell`) and its own folder, so it never touches the other apps on this address
- `manifest.webmanifest` (own id `/PBZ/`), `icons/pbz-*`, `og.png` – install icons and WhatsApp preview picture
- `2026-1215_pbz-guide.html` – dated copy of this version
- `tests/calc.test.js` – calculator and planner checks, not part of the app; run `node tests/calc.test.js` before pushing a change to the calculator
- `tests/i18n.test.js` – checks that every English sentence has a Vietnamese and a Khmer entry (an edited English sentence otherwise shows in English); run `node tests/i18n.test.js` after changing any text

## After every change
Just push. There is no version number to bump. GitHub Pages takes a minute or two to publish; installed copies open instantly from the saved version and show a "new version is ready" bar with a Refresh button once the new `index.html` has been downloaded.
