// Activity changes can originate on a different workspace page or tab.
(() => {
    "use strict";
    const channel = window.BroadcastChannel && new BroadcastChannel("sidequest-garden");
    function invalidate() {
        document.dispatchEvent(new Event("sidequest:garden-refresh"));
    }
    if (channel) channel.onmessage = invalidate;

    // A saved toggle also emits activity-update. Publish only once.
    for (const name of ["activity-create", "activity-update", "activity-delete", "activity-toggle-saved"]) {
        document.addEventListener("sidequest:" + name, (event) => {
            if (name === "activity-update" && event.detail?.completionChange) return;
            invalidate();
            channel?.postMessage("refresh");
        });
    }
    document.addEventListener("sidequest:garden-goal-update", () => channel?.postMessage("refresh"));
})();
