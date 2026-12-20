(() => {
    "use strict";

    const root = document.querySelector("[data-insights-root]");
    if (!root) return;

    const status = root.querySelector("[data-insights-status]");
    const error = root.querySelector("[data-insights-error]");
    const content = root.querySelector("[data-insights-content]");
    const retry = root.querySelector("[data-insights-retry]");
    let failedMonth = null;
    let renderedMonth = null;
    let requestNumber = 0;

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

    function completionLabel(item) {
        return `${item.label}, ${item.count} ${item.count === 1 ? "completion" : "completions"}`;
    }

    function validInsights(data, month) {
        const count = n => Number.isSafeInteger(n) && n >= 0;
        const label = value => typeof value === "string" && value.trim() !== "";
        const rate = n => Number.isFinite(n) && n >= 0 && n <= 100;
        const { totals, categories, monthly, weekly, weekdays } = data || {};
        if (data?.month !== month || !label(data.month_label) || !label(data.timezone) ||
            !totals || !monthly || !Array.isArray(categories) || categories.length !== 3 ||
            !Array.isArray(weekly) || weekly.length < 4 || weekly.length > 6 ||
            !Array.isArray(weekdays) || weekdays.length !== 7) return false;

        const keys = ["academics", "extracurriculars", "sidequests"];
        return [totals.total, totals.completed, totals.scheduled, totals.in_progress,
            monthly.completed, monthly.active_days, monthly.previous_completed].every(count) &&
            totals.total === totals.completed + totals.scheduled + totals.in_progress &&
            rate(totals.completion_rate) && label(monthly.previous_label) &&
            (monthly.previous_completed ? Number.isFinite(monthly.change_percent)
                : monthly.change_percent === null || monthly.change_percent === 0) &&
            keys.every(key => categories.some(c => c?.key === key && label(c.label) &&
                count(c.completed) && count(c.total) && c.completed <= c.total && rate(c.rate))) &&
            [weekly, weekdays].every(series => series.every(item => label(item?.label) && count(item.count)) &&
                series.reduce((sum, item) => sum + item.count, 0) === monthly.completed);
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
            row.append(label, createMeter(item.count, max, completionLabel(item)), count);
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
            row.append(count, createMeter(item.count, max, completionLabel(item)), label);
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
            row.append(chip, summary, meter);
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
        const { change_percent: change, previous_completed: previous, previous_label: label } = data.monthly;
        const comparison = previous ? `${change > 0 ? "+" : ""}${change}%`
            : data.monthly.completed ? "New completions" : "No change";
        setText("[data-insight-monthly-change]", comparison);
        setText("[data-insight-previous]", `${previous} completed in ${label}`);
        for (const node of root.querySelectorAll("[data-insight-period]")) {
            node.textContent = data.month_label;
        }
        setText("[data-insight-active-days]", data.monthly.active_days);
        renderWeekly(data.weekly);
        renderWeekdays(data.weekdays);
        renderCategories(data.categories);
    }

    async function loadInsights(month) {
        const currentRequest = ++requestNumber;
        failedMonth = null;
        retry.hidden = true;
        error.hidden = true;
        // Keep the page height stable during a same-month refresh.
        if (month !== renderedMonth) {
            content.hidden = true;
            setText("[data-insights-month]", "");
        }
        status.textContent = "Loading activity insights…";

        try {
            const response = await fetch(`/api/insights?month=${encodeURIComponent(month)}`, {
                headers: { Accept: "application/json" },
            });
            const body = await response.json().catch(() => null);
            if (currentRequest !== requestNumber) return;
            if (!response.ok || !body?.ok || !validInsights(body.insights, month)) {
                throw new Error("Invalid insights response");
            }
            render(body.insights);
            renderedMonth = month;
            content.hidden = false;
            status.textContent = `Insights updated for ${body.insights.month_label}.`;
        } catch {
            if (currentRequest !== requestNumber) return;
            content.hidden = true;
            failedMonth = month;
            status.textContent = "";
            error.textContent = `Activity insights for ${month} could not be loaded.`;
            error.hidden = false;
            retry.hidden = false;
        }
    }

    retry.querySelector("button").addEventListener("click", () => {
        if (failedMonth) loadInsights(failedMonth);
    });

    // Garden already coalesces mutations, cross-tab messages, focus and rollover.
    document.addEventListener("sidequest:garden-loaded", event => {
        loadInsights(event.detail.month);
    });
})();
