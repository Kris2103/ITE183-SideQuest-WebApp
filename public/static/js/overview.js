(() => {
    const greeting = document.querySelector("[data-overview-greeting]");
    if (!greeting) return;

    const name = greeting.dataset.displayName;
    let timer;

    // Read the local clock and update again at the next greeting boundary.
    function refreshGreeting() {
        clearTimeout(timer);
        const now = new Date();
        const hour = now.getHours();
        const next = new Date(now);

        if (hour < 12) {
            greeting.textContent = `Good morning, ${name}.`;
            next.setHours(12, 0, 0, 0);
        } else if (hour < 18) {
            greeting.textContent = `Good afternoon, ${name}.`;
            next.setHours(18, 0, 0, 0);
        } else {
            greeting.textContent = `Good evening, ${name}.`;
            next.setHours(24, 0, 0, 0);
        }

        timer = setTimeout(refreshGreeting, next - now);
    }

    // Refresh when a sleeping tab or cached page becomes active again.
    document.addEventListener("visibilitychange", () => {
        if (!document.hidden) refreshGreeting();
    });
    window.addEventListener("pageshow", refreshGreeting);
    refreshGreeting();
})();
