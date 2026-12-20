(() => {
    "use strict";

    const root = document.querySelector("[data-insights-root]");
    if (!root) return;

    const status = root.querySelector("[data-insights-status]");
    const error = root.querySelector("[data-insights-error]");
    let activeMonth = null;
    let requestNumber = 0;
    let refreshTimer = null;

    function percentage(value) {
        return `${Number(value) || 0}%`;
    }

    function setText(selector, value) {
        const element = root.querySelector(selector);
        if (element) element.textContent = String(value);
    }

    function createMeter(value, max, label) {
        const meter = document.createElement("meter");
        meter.className = "insight-track";
        meter.min = 0;
        meter.max = Math.max(Number(max) || 0, 1);
        meter.value = Math.min(Number(value) || 0, meter.max);
        meter.setAttribute("aria-label", label);
        return meter;
    }

    function renderWeekly(weekly) {
        const list = root.querySelector("[data-insight-weekly]");
        if (!list) return;
        list.replaceChildren();
        const max = Math.max(0, ...weekly.map((item) => item.count));
        weekly.forEach((item) => {
            const row = document.createElement("li");
            const label = document.createElement("span");
            label.textContent = item.label;
            const count = document.createElement("strong");
            count.textContent = String(item.count);
            row.append(label, createMeter(item.count, max, `${item.count} completions`), count);
            list.append(row);
        });
    }

    function renderWeekdays(weekdays) {
        const list = root.querySelector("[data-insight-weekdays]");
        if (!list) return;
        list.replaceChildren();
        const max = Math.max(0, ...weekdays.map((item) => item.count));
        weekdays.forEach((item) => {
            const row = document.createElement("li");
            const count = document.createElement("strong");
            count.textContent = String(item.count);
            const label = document.createElement("span");
            label.textContent = item.label;
            row.append(count, createMeter(item.count, max, `${item.count} completions`), label);
            list.append(row);
        });
    }

    function renderCategories(categories) {
        const list = root.querySelector("[data-insight-categories]");
        if (!list) return;
        list.replaceChildren();
        categories.forEach((category) => {
            const row = document.createElement("li");
            row.className = `insight-${category.key}`;

            const chip = document.createElement("span");
            chip.className = `category-chip category-${category.key}`;
            chip.textContent = category.label;

            const summary = document.createElement("p");
            const completed = document.createElement("strong");
            completed.textContent = String(category.completed);
            summary.append(
                completed,
                document.createTextNode(
                    ` of ${category.total} completed · ${percentage(category.rate)}`
                )
            );

            const meter = createMeter(
                category.completed,
                category.total,
                `${category.label}: ${category.completed} of ${category.total} completed`
            );
            const detail = document.createElement("small");
            detail.textContent = `${category.completed} of ${category.total} activities completed · ${percentage(category.rate)}`;
            row.append(chip, summary, meter, detail);
            list.append(row);
        });
    }

    function render(data) {
        setText("[data-insights-month]", `${data.month_label} · ${data.timezone}`);
        setText("[data-insight-total]", data.totals.total);
        setText("[data-insight-completed]", data.totals.completed);
        setText("[data-insight-scheduled]", data.totals.scheduled);
        setText("[data-insight-in-progress]", data.totals.in_progress);
        setText("[data-insight-completion-rate]", percentage(data.totals.completion_rate));
        setText("[data-insight-monthly-completed]", data.monthly.completed);
        setText("[data-insight-monthly-change]", data.monthly.change_label);
        setText("[data-insight-active-days]", data.monthly.active_days);
        renderWeekly(data.weekly);
        renderWeekdays(data.weekdays);
        renderCategories(data.categories);
    }

    async function loadInsights(month = activeMonth) {
        const currentRequest = ++requestNumber;
        activeMonth = month;
        if (status) status.textContent = "Loading activity insights…";
        if (error) error.hidden = true;

        const query = month ? `?month=${encodeURIComponent(month)}` : "";
        try {
            const response = await fetch(`/api/insights${query}`, {
                headers: { Accept: "application/json" },
            });
            let body;
            try {
                body = await response.json();
            } catch (_) {
                throw new Error("The insights service returned an invalid response.");
            }
            if (!response.ok || !body?.insights) {
                throw new Error(body?.error || "Activity insights could not be loaded.");
            }
            if (currentRequest !== requestNumber) return;
            render(body.insights);
            if (status) status.textContent = `Insights updated for ${body.insights.month_label}.`;
        } catch (requestError) {
            if (currentRequest !== requestNumber) return;
            if (status) status.textContent = "";
            if (error) {
                error.textContent = requestError.message;
                error.hidden = false;
            }
        }
    }

    function refreshSoon() {
        window.clearTimeout(refreshTimer);
        refreshTimer = window.setTimeout(() => loadInsights(), 80);
    }

    document.addEventListener("sidequest:garden-month-change", (event) => {
        const month = event.detail?.month;
        if (typeof month === "string") loadInsights(month);
    });

    [
        "sidequest:activity-create",
        "sidequest:activity-update",
        "sidequest:activity-delete",
        "sidequest:activity-toggle-saved",
    ].forEach((eventName) => {
        document.addEventListener(eventName, refreshSoon);
    });

    loadInsights();
})();
