(() => {
    const root = document.documentElement;
    const key = "sidequest-theme";
    const modes = ["light", "dark", "cozy", "system"];
    const accountTheme = root.dataset.accountTheme;
    const fallback = modes.includes(accountTheme) ? accountTheme : "light";
    const darkSystem = window.matchMedia("(prefers-color-scheme: dark)");

    function effectiveTheme(mode) {
        return mode === "system" ? (darkSystem.matches ? "dark" : "light") : mode;
    }

    // Read the saved theme before the stylesheets load.
    function applySavedTheme() {
        try {
            const saved = localStorage.getItem(key);
            root.dataset.theme = effectiveTheme(modes.includes(saved) ? saved : fallback);
        } catch {
            // Keep the current theme if this browser blocks storage.
        }
    }

    function syncChoice() {
        const choice = document.querySelector("[data-theme-choice]");
        if (choice) choice.value = root.dataset.theme;
    }

    // The signed-in account's theme replaces one left by another device or person.
    if (modes.includes(accountTheme)) {
        try {
            localStorage.setItem(key, accountTheme);
        } catch {
            // The account theme still applies on this page.
        }
    }
    root.dataset.theme = effectiveTheme(fallback);
    darkSystem.addEventListener?.("change", applySavedTheme);
    applySavedTheme();
    document.addEventListener("DOMContentLoaded", syncChoice);
    // Recheck the saved theme when browser history restores a page.
    window.addEventListener("pageshow", () => {
        applySavedTheme();
        syncChoice();
    });

    document.addEventListener("change", event => {
        if (!event.target.matches("[data-theme-choice]")) return;
        const theme = event.target.value;
        if (!modes.includes(theme)) return;
        root.dataset.theme = effectiveTheme(theme);
        try {
            localStorage.setItem(key, theme);
        } catch {
            // The selected theme still applies on this page.
        }
    });
})();
