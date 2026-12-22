/* Built-in avatar artwork and colors, shared by the header and Profile & Settings. */
(() => {
    "use strict";

    const svg = (paths) =>
        `<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;

    const svgs = {
        sprout: svg('<path d="M12 20V10"/><path d="M12 13c-3.5 0-6-2.2-6-5.5 3.3 0 6 2 6 5.5Z"/><path d="M12 10c0-3.5 2.7-5.5 6-5.5 0 3.3-2.5 5.5-6 5.5Z"/>'),
        flower: svg('<circle cx="12" cy="12" r="2.2"/><path d="M12 9.8C10.5 7 11.2 4.5 13 4.5s2.2 2.5.5 5.3"/><path d="M14.1 11.2c2.8-1.4 5.2-.6 5.2 1.2s-2.4 2.3-5.2.8"/><path d="M13.3 13.8c1.5 2.8.8 5.2-1 5.2s-2.3-2.4-.7-5.2"/><path d="M10.7 13.8c-2.8 1.5-5.2.8-5.2-1s2.4-2.3 5.2-.7"/><path d="M9.9 11.2C7.1 9.7 7.8 7.3 9.6 7.3s2.3 2.4.8 5.2"/>'),
        moon: svg('<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5Z"/>'),
        star: svg('<path d="m12 3.6 2.5 5.1 5.6.8-4.1 4 1 5.6-5-2.6-5 2.6 1-5.6-4.1-4 5.6-.8L12 3.6Z"/>'),
        leaf: svg('<path d="M19 5c-7 0-13 4-13 11 0 1.2.3 2.2.8 3 1 .5 2 .8 3.2.8 7 0 10-6 9-14.8Z"/><path d="M6.5 18.5 15 10"/>'),
        sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6"/>'),
    };

    const presetColors = {
        sprout: "forest",
        flower: "blush",
        moon: "lavender",
        star: "amber",
        leaf: "forest",
        sun: "peach",
    };

    const colors = {
        forest: { bg: "#dce8dc", fg: "#235340" },
        blush: { bg: "#f3dcd8", fg: "#235340" },
        lavender: { bg: "#dcdff0", fg: "#235340" },
        amber: { bg: "#f4e7c3", fg: "#235340" },
        peach: { bg: "#f5dec4", fg: "#235340" },
    };

    const link = document.querySelector("[data-header-avatar]");

    // Show the saved photo, preset, or initials in the header account link.
    function renderHeader({ avatar_url: url, avatar_preset: preset, avatar_color: color, initials }) {
        if (!link) return;
        applyColor(color);
        const content = document.createElement(url ? "img" : "span");
        if (url) {
            content.src = url;
            content.alt = "";
        } else {
            content.setAttribute("aria-hidden", "true");
            if (svgs[preset]) content.innerHTML = svgs[preset];
            else content.textContent = initials;
        }
        link.replaceChildren(content);
    }

    function applyColor(color) {
        const scheme = colors[color] || colors.forest;
        link.style.backgroundColor = scheme.bg;
        link.style.color = scheme.fg;
    }

    // The server renders photos and initials. Presets need the artwork above.
    if (link && link.dataset.avatarPreset) {
        renderHeader({ avatar_preset: link.dataset.avatarPreset, avatar_color: link.dataset.avatarColor });
    } else if (link) {
        applyColor(link.dataset.avatarColor);
    }

    window.SideQuestAvatars = { svgs, presetColors, colors, renderHeader };
})();
