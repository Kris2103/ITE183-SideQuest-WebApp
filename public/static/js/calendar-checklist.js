/* Member 2: Calendar Date Selection & Interactive Day Checklist + Member 4 Hooks */
(() => {
    "use strict";

    if (window.__sqCalendarChecklistInitialized) return;
    window.__sqCalendarChecklistInitialized = true;

    const panel = document.getElementById("calendar-day-panel");
    const headingEl = document.getElementById("calendar-day-heading");
    const countEl = document.getElementById("calendar-day-count");
    const listEl = document.getElementById("calendar-day-list");
    const emptyEl = document.getElementById("calendar-day-empty");
    const headerAddBtn = document.getElementById("calendar-day-add-btn");
    const emptyAddBtn = document.getElementById("calendar-empty-add-btn");

    if (!panel || !headingEl || !listEl) return;

    const STATUS_LABELS = {
        scheduled: "Scheduled",
        in_progress: "In progress",
        completed: "Completed",
    };

    // Fallback sample items matching the visible December 2026 calendar
    // (replaced automatically if #calendar-activities-data JSON is provided by Member 4)
    const SAMPLE_ACTIVITIES = [
        { id: "dec-1-1", date: "2026-12-01", title: "Outline science project", time: "3:00 PM", category: "Academics", status: "scheduled" },
        { id: "dec-2-1", date: "2026-12-02", title: "Finish a chapter", time: "4:30 PM", category: "Sidequests", status: "scheduled" },
        { id: "dec-3-1", date: "2026-12-03", title: "Evening walk", time: "6:00 PM", category: "Sidequests", status: "scheduled" },
        { id: "dec-4-1", date: "2026-12-04", title: "Prepare volunteer booth", time: "2:00 PM", category: "Extracurriculars", status: "scheduled" },
        { id: "dec-4-2", date: "2026-12-04", title: "Review algebra notes", time: "5:30 PM", category: "Academics", status: "in_progress" },
        { id: "dec-5-1", date: "2026-12-05", title: "Repair a backpack", time: "10:00 AM", category: "Sidequests", status: "scheduled" },
        { id: "dec-6-1", date: "2026-12-06", title: "Book a group study room", time: "1:00 PM", category: "Academics", status: "scheduled" },
        { id: "dec-7-1", date: "2026-12-07", title: "Draft club proposal", time: "3:30 PM", category: "Extracurriculars", status: "scheduled" },
        { id: "dec-9-1", date: "2026-12-09", title: "Sketch a weekend project", time: "7:00 PM", category: "Sidequests", status: "scheduled" },
    ];

    function normalizeStatus(rawStatus) {
        const key = String(rawStatus || "scheduled").trim().toLowerCase().replace(/\s+/g, "_");
        return STATUS_LABELS[key] ? key : "scheduled";
    }

    function normalizeActivity(item) {
        const status = normalizeStatus(item.status);
        const categoryKey = String(item.category || "").toLowerCase();
        const categoryLabel =
            item.categoryLabel ||
            {
                academics: "Academics",
                extracurriculars: "Extracurriculars",
                sidequests: "Sidequests",
            }[categoryKey] ||
            item.category ||
            "Academics";
        const previousStatus =
            item.previousStatus && normalizeStatus(item.previousStatus) !== "completed"
                ? normalizeStatus(item.previousStatus)
                : status === "completed"
                  ? "scheduled"
                  : status;

        return {
            id: String(item.id),
            date: String(item.date || ""),
            title: String(item.title || "Untitled activity"),
            time: String(item.time || ""),
            category: String(categoryLabel),
            notes: String(item.notes || ""),
            status,
            previousStatus,
        };
    }

    function loadInitialActivities() {
        const jsonEl = document.getElementById("calendar-activities-data");
        if (jsonEl && jsonEl.textContent.trim()) {
            try {
                const parsed = JSON.parse(jsonEl.textContent);
                if (Array.isArray(parsed)) {
                    return parsed.map(normalizeActivity);
                }
            } catch (_) {
                // Fall back to sample data if template JSON cannot be parsed
            }
        }
        return SAMPLE_ACTIVITIES.map(normalizeActivity);
    }

    let activities = loadInitialActivities();
    let selectedDate = panel.dataset.selectedDate || "2026-12-04";

    // Member 4 backend hooks
    const hooks = {
        onSelectDate: null,
        onToggleComplete: null,
        onOpenDetails: null,
        onOpenCreateForDate: null,
    };

    function emit(hookName, eventName, detail) {
        if (typeof hooks[hookName] === "function") {
            hooks[hookName](detail);
        }
        document.dispatchEvent(new CustomEvent(eventName, { detail }));
    }

    function formatLongDate(isoDate) {
        const parts = String(isoDate || "").split("-").map(Number);
        if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
        const localDate = new Date(parts[0], parts[1] - 1, parts[2]);
        return localDate.toLocaleDateString("en-US", {
            weekday: "long",
            month: "long",
            day: "numeric",
        });
    }

    function syncSelectedDateCell() {
        document.querySelectorAll("[data-date]").forEach((cell) => {
            const isSelected = cell.dataset.date === selectedDate;
            cell.classList.toggle("is-selected", isSelected);
            cell.setAttribute("aria-selected", String(isSelected));
        });
    }

    function syncGridPill(activity) {
        const selector = `[data-activity-id="${CSS.escape(activity.id)}"], [data-event-id="${CSS.escape(activity.id)}"]`;
        document.querySelectorAll(selector).forEach((pill) => {
            pill.classList.toggle("is-completed", activity.status === "completed");
        });
    }

    function syncAllGridPills() {
        activities.forEach(syncGridPill);
    }

    function toggleActivityCompletion(activityId, checked) {
        const activity = activities.find((item) => item.id === String(activityId));
        if (!activity) return;

        const rollbackStatus = activity.status;
        if (checked) {
            if (activity.status !== "completed") {
                activity.previousStatus = activity.status;
            }
            activity.status = "completed";
        } else {
            // Undo restores exact prior status (Scheduled vs In progress)
            activity.status =
                activity.previousStatus && activity.previousStatus !== "completed"
                    ? activity.previousStatus
                    : "scheduled";
        }

        syncGridPill(activity);
        renderSelectedDayPanel();

        emit("onToggleComplete", "sidequest:activity-toggle-complete", {
            id: activity.id,
            title: activity.title,
            date: activity.date,
            status: activity.status,
            previousStatus: activity.previousStatus,
            rollbackStatus,
            completed: activity.status === "completed",
            activity: { ...activity },
        });
    }

    function openActivityDetails(activity) {
        if (window.ActivityModals && typeof window.ActivityModals.openView === "function") {
            window.ActivityModals.openView({ ...activity });
            return;
        }
        emit("onOpenDetails", "sidequest:activity-open-details", { activity: { ...activity } });
    }

    function openCreateForSelectedDate() {
        if (window.ActivityModals && typeof window.ActivityModals.openCreate === "function") {
            window.ActivityModals.openCreate({ date: selectedDate });
            return;
        }
        emit("onOpenCreateForDate", "sidequest:activity-open-create", { date: selectedDate });
    }

    function buildChecklistRow(activity) {
        const isDone = activity.status === "completed";
        const checkboxId = `cal-check-${activity.id}`;

        const li = document.createElement("li");
        li.className = `calendar-checklist-item${isDone ? " is-completed" : ""}`;
        li.dataset.activityRow = activity.id;

        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.id = checkboxId;
        checkbox.className = "calendar-checklist-checkbox";
        checkbox.checked = isDone;
        checkbox.setAttribute(
            "aria-label",
            isDone ? `Undo completion for ${activity.title}` : `Mark ${activity.title} as completed`
        );
        checkbox.addEventListener("change", () => {
            toggleActivityCompletion(activity.id, checkbox.checked);
        });

        const main = document.createElement("div");
        main.className = "calendar-checklist-main";

        const label = document.createElement("label");
        label.htmlFor = checkboxId;
        label.className = "calendar-checklist-title";
        label.textContent = activity.title;

        const meta = document.createElement("span");
        meta.className = "calendar-checklist-meta";
        meta.textContent = [activity.time, activity.category].filter(Boolean).join(" · ");

        const badges = document.createElement("div");
        badges.className = "calendar-checklist-badges";

        const statusBadge = document.createElement("span");
        statusBadge.className = `sq-status-badge sq-status-badge--${activity.status}`;
        statusBadge.textContent = STATUS_LABELS[activity.status] || "Scheduled";
        badges.appendChild(statusBadge);

        main.append(label, meta, badges);

        const detailsBtn = document.createElement("button");
        detailsBtn.type = "button";
        detailsBtn.className = "button button--secondary calendar-checklist-details-btn";
        detailsBtn.textContent = "View details";
        detailsBtn.addEventListener("click", () => openActivityDetails(activity));

        li.append(checkbox, main, detailsBtn);
        return li;
    }

    function renderSelectedDayPanel() {
        const dayItems = activities.filter((item) => item.date === selectedDate);
        const doneCount = dayItems.filter((item) => item.status === "completed").length;

        panel.dataset.selectedDate = selectedDate;
        headingEl.textContent = formatLongDate(selectedDate);

        if (countEl) {
            if (dayItems.length > 0) {
                countEl.textContent = `${doneCount} of ${dayItems.length} completed`;
                countEl.hidden = false;
            } else {
                countEl.textContent = "";
                countEl.hidden = true;
            }
        }

        if (headerAddBtn) {
            headerAddBtn.hidden = dayItems.length === 0;
        }

        listEl.innerHTML = "";

        if (dayItems.length === 0) {
            listEl.hidden = true;
            if (emptyEl) emptyEl.hidden = false;
        } else {
            listEl.hidden = false;
            if (emptyEl) emptyEl.hidden = true;
            dayItems.forEach((item) => listEl.appendChild(buildChecklistRow(item)));
        }
    }

    function selectDate(isoDate, shouldScroll = false) {
        if (!isoDate) return;
        selectedDate = isoDate;
        syncSelectedDateCell();
        renderSelectedDayPanel();

        if (shouldScroll && window.innerWidth <= 900) {
            panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }

        emit("onSelectDate", "sidequest:calendar-date-select", {
            date: selectedDate,
            activities: activities.filter((item) => item.date === selectedDate),
        });
    }

    // Click and keyboard selection on every calendar date cell
    document.addEventListener("click", (event) => {
        const cell = event.target.closest("[data-date]");
        if (!cell || cell.closest("#calendar-day-panel")) return;
        selectDate(cell.dataset.date, true);
    });

    document.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        const cell = event.target.closest("[data-date]");
        if (!cell || cell.tagName === "BUTTON" || cell.tagName === "A") return;
        event.preventDefault();
        selectDate(cell.dataset.date, true);
    });

    if (headerAddBtn) headerAddBtn.addEventListener("click", openCreateForSelectedDate);
    if (emptyAddBtn) emptyAddBtn.addEventListener("click", openCreateForSelectedDate);

    // Keep checklist in sync with Create / Update / Delete modal events
    document.addEventListener("sidequest:activity-create", (event) => {
        const detail = event.detail;
        if (!detail || !detail.date) return;
        const created = normalizeActivity({
            ...detail,
            id: detail.id || `temp-${Date.now()}`,
        });
        activities.push(created);
        if (created.date === selectedDate) {
            renderSelectedDayPanel();
        }
    });

    document.addEventListener("sidequest:activity-update", (event) => {
        const detail = event.detail;
        if (!detail || !detail.id) return;
        const idx = activities.findIndex((item) => item.id === String(detail.id));
        if (idx >= 0) {
            activities[idx] = normalizeActivity({ ...activities[idx], ...detail });
            syncGridPill(activities[idx]);
            renderSelectedDayPanel();
        }
    });

    document.addEventListener("sidequest:activity-delete", (event) => {
        const targetId = event.detail?.id || event.detail?.activity?.id;
        if (!targetId) return;
        activities = activities.filter((item) => item.id !== String(targetId));
        renderSelectedDayPanel();
    });

    document.addEventListener("sidequest:activity-toggle-rollback", (event) => {
        const detail = event.detail || {};
        const activity = activities.find((item) => item.id === String(detail.id || ""));
        if (!activity) return;
        activity.status = normalizeStatus(detail.status);
        activity.previousStatus =
            activity.status === "completed"
                ? normalizeStatus(detail.previousStatus) || "scheduled"
                : activity.status;
        syncGridPill(activity);
        renderSelectedDayPanel();
    });

    // Initial sync
    syncSelectedDateCell();
    syncAllGridPills();
    renderSelectedDayPanel();

    // Public API for Member 4 backend integration
    window.CalendarChecklist = {
        registerHooks(customHooks = {}) {
            Object.assign(hooks, customHooks);
        },
        setActivities(nextActivities = []) {
            activities = Array.isArray(nextActivities) ? nextActivities.map(normalizeActivity) : [];
            syncAllGridPills();
            renderSelectedDayPanel();
        },
        selectDate,
        toggleComplete: toggleActivityCompletion,
    };
})();