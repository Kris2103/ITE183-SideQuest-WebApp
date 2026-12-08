(() => {
    const root = document.documentElement;
    const key = "sidequest-theme";
    const fallback = root.dataset.theme === "dark" ? "dark" : "light";

    // Read the saved theme before the stylesheets load.
    function applySavedTheme() {
        try {
            const saved = localStorage.getItem(key);
            root.dataset.theme = saved === "light" || saved === "dark" ? saved : fallback;
        } catch {
            // Keep the current theme if this browser blocks storage.
        }
    }

    function syncChoice() {
        const choice = document.querySelector("[data-theme-choice]");
        if (choice) choice.value = root.dataset.theme;
    }

    root.dataset.theme = fallback;
    applySavedTheme();
    document.addEventListener("DOMContentLoaded", syncChoice);
    // Recheck the saved theme when browser history restores a page.
    window.addEventListener("pageshow", () => {
        applySavedTheme();
        syncChoice();
    });

    // Member 5 should supply the saved account theme on load and save changes from this handler.
    document.addEventListener("change", event => {
        if (!event.target.matches("[data-theme-choice]")) return;
        const theme = event.target.value;
        if (theme !== "light" && theme !== "dark") return;
        root.dataset.theme = theme;
        try {
            localStorage.setItem(key, theme);
        } catch {
            // The selected theme still applies on this page.
        }
    });
})();
