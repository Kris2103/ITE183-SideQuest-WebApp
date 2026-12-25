(() => {
    const workspace = document.querySelector("[data-workspace]");
    if (!workspace) return;

    const desktopToggle = workspace.querySelector("[data-desktop-nav]");
    const mobileToggle = workspace.querySelector("[data-mobile-nav]");
    const sidebar = workspace.querySelector("#workspace-navigation");
    const compact = matchMedia("(max-width: 768px)");
    const preference = "sidequest-sidebar";

    // Keep the sidebar width and its toggle label in sync.
    function setCollapsed(collapsed) {
        workspace.classList.toggle("is-collapsed", collapsed);
        document.documentElement.toggleAttribute("data-sidebar-collapsed", collapsed);
        desktopToggle.setAttribute("aria-expanded", String(!collapsed));
        const label = collapsed ? "Expand sidebar" : "Collapse sidebar";
        desktopToggle.setAttribute("aria-label", label);
        desktopToggle.title = label;
    }

    // Restore the saved desktop preference when storage is available.
    try {
        setCollapsed(localStorage.getItem(preference) === "collapsed");
    } catch {
        // The toggle still works when browser storage is unavailable.
    }

    desktopToggle.addEventListener("click", () => {
        const collapsed = desktopToggle.getAttribute("aria-expanded") === "true";
        setCollapsed(collapsed);
        try {
            localStorage.setItem(preference, collapsed ? "collapsed" : "expanded");
        } catch {
            // Keep the preference for the current page.
        }
    });

    // Keep the mobile dropdown and its toggle state in sync.
    function setMobileOpen(open) {
        sidebar.classList.toggle("is-open", open);
        mobileToggle.setAttribute("aria-expanded", String(open));
        mobileToggle.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
    }

    function isMobileOpen() {
        return mobileToggle.getAttribute("aria-expanded") === "true";
    }

    // Move keyboard users into the menu when it opens.
    mobileToggle.addEventListener("click", () => {
        const open = !isMobileOpen();
        setMobileOpen(open);
        if (open && mobileToggle.matches(":focus-visible")) {
            const link = sidebar.querySelector("a[aria-current]") || sidebar.querySelector("a");
            link?.focus();
        }
    });

    // Dismiss the mobile menu on outside click, link activation, or Escape.
    document.addEventListener("click", event => {
        if (isMobileOpen() && !sidebar.contains(event.target) && !mobileToggle.contains(event.target)) {
            setMobileOpen(false);
        }
    });

    sidebar.addEventListener("click", event => {
        if (isMobileOpen() && event.target.closest("a")) {
            setMobileOpen(false);
            mobileToggle.focus();
        }
    });

    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && isMobileOpen()) {
            setMobileOpen(false);
            mobileToggle.focus();
        }
    });

    // Reset the dropdown when crossing the desktop breakpoint.
    compact.addEventListener("change", () => setMobileOpen(false));
})();
