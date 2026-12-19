(() => {
    const tabs = [...document.querySelectorAll("[data-category-tab]")];
    const rows = [...document.querySelectorAll("[data-activity-category]")];
    const totals = document.querySelectorAll("[data-status-total]");
    const heading = document.querySelector(".activities-column-head");
    const empty = document.querySelector("[data-category-empty]");
    const announcement = document.querySelector("[data-category-announcement]");

    // Switch between categories in the sample list without loading another page.
    function selectCategory(category) {
        const selected = tabs.find(tab => tab.dataset.categoryTab === category) || tabs[0];
        for (const tab of tabs) {
            tab.classList.toggle("button--secondary", tab !== selected);
            if (tab === selected) tab.setAttribute("aria-current", "page");
            else tab.removeAttribute("aria-current");
        }

        const key = selected.dataset.categoryTab;
        const counts = new Map();
        let visible = 0;
        for (const row of rows) {
            row.hidden = Boolean(key && row.dataset.activityCategory !== key);
            if (row.hidden) continue;
            visible++;
            const status = row.dataset.activityStatus;
            counts.set(status, (counts.get(status) || 0) + 1);
        }
        for (const total of totals) total.textContent = counts.get(total.dataset.statusTotal) || 0;
        heading.hidden = !visible;
        empty.hidden = Boolean(visible);
        announcement.textContent = visible === 1 ? "1 activity shown." : `${visible} activities shown.`;
    }

    for (const tab of tabs) {
        tab.addEventListener("click", event => {
            // Let modified clicks open the category link normally.
            if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            if (location.href !== tab.href) history.pushState(null, "", tab.href);
            selectCategory(tab.dataset.categoryTab);
        });
    }
    // Restore the selected category when Back or Forward changes the URL.
    window.addEventListener("popstate", () => {
        selectCategory(new URLSearchParams(location.search).get("category") || "");
    });

    function syncCreatedRow(activityId) {
        if (!activityId) return;
        for (let index = rows.length - 1; index >= 0; index--) {
            if (rows[index].dataset.activityId === String(activityId)) rows.splice(index, 1);
        }
        const row = document.querySelector(
            `[data-activity-id="${CSS.escape(String(activityId))}"]`
        );
        if (row && !rows.includes(row)) rows.push(row);
        selectCategory(new URLSearchParams(location.search).get("category") || "");
    }

    document.addEventListener("sidequest:activity-create", (event) => {
        syncCreatedRow(event.detail && event.detail.id);
    });
    document.addEventListener("sidequest:activities-loaded", () => {
        rows.splice(
            0,
            rows.length,
            ...document.querySelectorAll(".activities-list [data-activity-category]")
        );
        selectCategory(new URLSearchParams(location.search).get("category") || "");
    });
    document.addEventListener("sidequest:activity-update", (event) => {
        syncCreatedRow(event.detail && event.detail.id);
    });
    document.addEventListener("sidequest:activity-delete", (event) => {
        const detail = event.detail || {};
        const activityId = detail.id || (detail.activity && detail.activity.id);
        if (!activityId) return;
        for (let index = rows.length - 1; index >= 0; index--) {
            if (rows[index].dataset.activityId === String(activityId)) rows.splice(index, 1);
        }
        selectCategory(new URLSearchParams(location.search).get("category") || "");
    });
})();
