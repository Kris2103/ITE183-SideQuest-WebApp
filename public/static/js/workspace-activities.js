((root) => {
    "use strict";

    const CATEGORY_LABELS = {
        academics: "Academics",
        extracurriculars: "Extracurriculars",
        sidequests: "Sidequests",
    };
    const STATUS_LABELS = {
        scheduled: "Scheduled",
        in_progress: "In progress",
        completed: "Completed",
    };

    function normalizeActivities(activities) {
        if (!Array.isArray(activities)) return [];
        const byId = new Map();
        activities.forEach((activity) => {
            if (!activity || typeof activity !== "object" || activity.id == null) return;
            const id = String(activity.id).trim();
            if (!id) return;
            byId.set(id, { ...activity, id });
        });
        return [...byId.values()];
    }

    function activityQuery(search) {
        const source = new URLSearchParams(search || "");
        const params = new URLSearchParams();
        for (const key of ["q", "category", "status"]) {
            const value = source.get(key);
            if (value) params.set(key, value);
        }
        const dateFrom = source.get("date_from") || source.get("due_from");
        const dateTo = source.get("date_to") || source.get("due_to");
        if (dateFrom) params.set("date_from", dateFrom);
        if (dateTo) params.set("date_to", dateTo);
        return params;
    }

    function matchesFilters(activity, params) {
        const search = (params.get("q") || "").trim().toLowerCase();
        const category = params.get("category");
        const status = params.get("status");
        const dateFrom = params.get("date_from");
        const dateTo = params.get("date_to");
        const scheduledDate = String(activity.scheduled_date || "");
        return (
            (!search || String(activity.title || "").toLowerCase().includes(search)) &&
            (!category || activity.category === category) &&
            (!status || activity.status === status) &&
            (!dateFrom || scheduledDate >= dateFrom) &&
            (!dateTo || scheduledDate <= dateTo)
        );
    }

    function createSyncController({ fetcher, render, writeCache, clearCache, search = "" }) {
        const params = activityQuery(search);
        const query = params.toString();
        const filtered = Boolean(query);
        let activities = [];
        let authoritative = false;
        let state = "loading";
        let error = null;
        let requestNumber = 0;
        let activeRequest = null;

        function notify() {
            render({
                activities: activities.slice(),
                authoritative,
                state,
                error,
            });
        }

        function visibleActivities() {
            return filtered ? activities.filter((activity) => matchesFilters(activity, params)) : activities;
        }

        async function refresh({ showLoading = true } = {}) {
            const currentRequest = ++requestNumber;
            if (activeRequest) activeRequest.abort();
            const controller = new AbortController();
            activeRequest = controller;
            if (showLoading) {
                state = activities.length ? "refreshing" : "loading";
                error = null;
                notify();
            }

            try {
                const response = await fetcher(`/api/activities${query ? `?${query}` : ""}`, {
                    headers: { Accept: "application/json" },
                    signal: controller.signal,
                });
                let body;
                try {
                    body = await response.json();
                } catch (_) {
                    throw new Error("The activity service returned an invalid response.");
                }
                if (!response.ok || !body || !Array.isArray(body.activities)) {
                    throw new Error(
                        body && typeof body.error === "string"
                            ? body.error
                            : "Could not load activities."
                    );
                }
                if (currentRequest !== requestNumber) return { status: "stale" };

                activities = normalizeActivities(body.activities);
                authoritative = true;
                state = "success";
                error = null;
                if (filtered) {
                    clearCache();
                } else {
                    writeCache(activities);
                }
                notify();
                return { status: "success", activities: visibleActivities() };
            } catch (requestError) {
                if (currentRequest !== requestNumber) return { status: "stale" };
                state = "error";
                error =
                    requestError instanceof Error
                        ? requestError.message
                        : "Could not load activities.";
                notify();
                return { status: "error", error };
            } finally {
                if (currentRequest === requestNumber) activeRequest = null;
            }
        }

        async function initialize(cachedActivities = []) {
            activities = filtered ? [] : normalizeActivities(cachedActivities);
            authoritative = false;
            state = "loading";
            error = null;
            notify();
            return refresh({ showLoading: false });
        }

        async function applyMutation(type, detail = {}) {
            if (type === "delete") {
                const id = String(detail.id || "");
                activities = activities.filter((activity) => activity.id !== id);
            } else {
                const activity = detail.activity || detail;
                if (activity && activity.id != null) {
                    const id = String(activity.id);
                    activities = activities.filter((item) => item.id !== id);
                    if (matchesFilters(activity, params)) {
                        activities.push({ ...activity, id });
                    }
                }
            }
            activities = normalizeActivities(activities);
            if (!filtered) writeCache(activities);
            state = authoritative ? "success" : "loading";
            error = null;
            notify();
            return refresh({ showLoading: authoritative });
        }

        return {
            initialize,
            refresh,
            applyMutation,
            getActivities: () => visibleActivities().slice(),
        };
    }

    function dateKey(date) {
        return [
            date.getUTCFullYear(),
            String(date.getUTCMonth() + 1).padStart(2, "0"),
            String(date.getUTCDate()).padStart(2, "0"),
        ].join("-");
    }

    function parseDateKey(value) {
        const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!match) return null;
        const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
        return dateKey(date) === value ? date : null;
    }

    function formatLocalDate(value, options) {
        const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!match) return String(value || "");
        const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
        return date.toLocaleDateString("en-US", options);
    }

    function formatActivityTime(value) {
        const match = String(value || "").match(/^(\d{1,2}):(\d{2})/);
        if (!match) return String(value || "");
        const date = new Date(Date.UTC(2000, 0, 1, Number(match[1]), Number(match[2])));
        return date.toLocaleTimeString("en-US", {
            hour: "numeric",
            minute: "2-digit",
            timeZone: "UTC",
        });
    }

    function activityOrder(left, right) {
        return (
            String(left.scheduled_date || "").localeCompare(String(right.scheduled_date || "")) ||
            String(left.scheduled_time || "").localeCompare(String(right.scheduled_time || "")) ||
            String(left.title || "").localeCompare(String(right.title || ""))
        );
    }

    function monthProgress(records, today) {
        // Group by scheduled date. Goal targets and garden rewards belong to analytics.
        const prefix = today.slice(0, 7) + "-";
        const scheduled = records.filter((activity) => activity.scheduled_date?.startsWith(prefix));
        return {
            total: scheduled.length,
            completed: scheduled.filter((activity) => activity.status === "completed").length,
        };
    }

    function upcomingDeadlines(records, today, timeZone, now = new Date()) {
        const time = new Intl.DateTimeFormat("en-GB", {
            timeZone, hourCycle: "h23", hour: "2-digit", minute: "2-digit", second: "2-digit",
        }).format(now);
        return records
            .filter(({ status, scheduled_date: date, scheduled_time: due }) => {
                if (status === "completed") return false;
                if (date !== today) return date > today;
                if (!due) return true;
                return (due.length === 5 ? due + ":00" : due) >= time;
            })
            .sort(activityOrder)
            .slice(0, 5);
    }

    function createCalendarRenderer(rootElement) {
        const isCalendar = rootElement.dataset.workspaceActivityView === "calendar";
        const today = rootElement.dataset.today || "";
        const currentDate = parseDateKey(today) || new Date();
        let month = {
            year: Number(rootElement.dataset.calendarYear) || currentDate.getUTCFullYear(),
            month: Number(rootElement.dataset.calendarMonth) || currentDate.getUTCMonth() + 1,
        };
        let selectedDate = isCalendar ? today : "";
        let currentActivities = [];
        let authoritative = false;

        const statusElement = rootElement.querySelector("[data-workspace-activity-status]");
        const errorElement = rootElement.querySelector("[data-workspace-activity-error]");
        const agendaHeading = rootElement.querySelector("[data-calendar-agenda-heading]");
        const agendaList = rootElement.querySelector("[data-calendar-agenda-list]");
        const agendaEmpty = rootElement.querySelector("[data-calendar-agenda-empty]");
        const monthEmpty = rootElement.querySelector("[data-calendar-month-empty]");
        const todayHeading = rootElement.querySelector("[data-overview-today-label]");
        const todayList = rootElement.querySelector("[data-overview-today-list]");
        const todayEmpty = rootElement.querySelector("[data-overview-today-empty]");
        const upcomingList = rootElement.querySelector("[data-upcoming-list]");
        const upcomingEmpty = rootElement.querySelector("[data-upcoming-empty]");

        function monthLabel() {
            return new Date(Date.UTC(month.year, month.month - 1, 1)).toLocaleDateString("en-US", {
                month: "long",
                year: "numeric",
                timeZone: "UTC",
            });
        }

        function monthActivities() {
            const monthKey = `${month.year}-${String(month.month).padStart(2, "0")}`;
            return currentActivities
                .filter((activity) => String(activity.scheduled_date || "").startsWith(`${monthKey}-`))
                .sort(activityOrder);
        }

        function activitiesForDate(date) {
            return currentActivities
                .filter((activity) => activity.scheduled_date === date)
                .sort(activityOrder);
        }

        function createEvent(activity) {
            const event = document.createElement("span");
            event.className = `calendar-event category-${activity.category}`;
            event.dataset.activityId = String(activity.id);
            event.dataset.activityDate = String(activity.scheduled_date || "");
            event.dataset.activityTitle = String(activity.title || "");
            event.dataset.activityCategory = String(activity.category || "");
            event.dataset.activityStatus = String(activity.status || "scheduled");
            event.classList.toggle("is-completed", activity.status === "completed");
            event.title = String(activity.title || "");
            event.textContent = String(activity.title || "");
            return event;
        }

        function renderGrid(grid, gridMonth, selected) {
            if (!grid) return;
            const first = new Date(Date.UTC(gridMonth.year, gridMonth.month - 1, 1));
            const start = new Date(first);
            start.setUTCDate(first.getUTCDate() - first.getUTCDay());
            const preview = grid.classList.contains("month-grid--preview");
            const visible = currentActivities
                .filter((activity) => String(activity.scheduled_date || "").startsWith(
                    `${gridMonth.year}-${String(gridMonth.month).padStart(2, "0")}-`
                ))
                .sort(activityOrder);
            const byDate = new Map();
            visible.forEach((activity) => {
                if (!byDate.has(activity.scheduled_date)) byDate.set(activity.scheduled_date, []);
                byDate.get(activity.scheduled_date).push(activity);
            });

            const body = grid.tBodies[0];
            if (!body) return;
            body.replaceChildren();
            for (let weekIndex = 0; weekIndex < 6; weekIndex += 1) {
                const row = document.createElement("tr");
                for (let weekday = 0; weekday < 7; weekday += 1) {
                    const day = new Date(start);
                    day.setUTCDate(start.getUTCDate() + weekIndex * 7 + weekday);
                    const isoDate = dateKey(day);
                    const cell = document.createElement("td");
                    cell.className = "month-cell";
                    if (day.getUTCMonth() + 1 !== gridMonth.month) cell.classList.add("outside");
                    if (isoDate === selected) cell.classList.add("selected-day");
                    cell.dataset.calendarCell = "";
                    cell.dataset.date = isoDate;
                    cell.tabIndex = isCalendar ? 0 : -1;
                    cell.setAttribute("aria-selected", String(isoDate === selected));
                    const dayLabel = document.createElement("span");
                    dayLabel.className = "day-number";
                    if (isoDate === today) dayLabel.setAttribute("aria-current", "date");
                    dayLabel.textContent = String(day.getUTCDate());
                    cell.appendChild(dayLabel);

                    const entries = byDate.get(isoDate) || [];
                    const shown = preview ? entries.slice(0, 1) : entries.slice(0, 2);
                    shown.forEach((activity) => cell.appendChild(createEvent(activity)));
                    if (entries.length > shown.length) {
                        const overflow = document.createElement("span");
                        overflow.className = "calendar-overflow";
                        overflow.textContent = `+${entries.length - shown.length} more`;
                        cell.appendChild(overflow);
                    }
                    row.appendChild(cell);
                }
                body.appendChild(row);
            }
            grid.dataset.calendarMonth = `${gridMonth.year}-${String(gridMonth.month).padStart(2, "0")}`;
            grid.setAttribute("aria-label", monthLabel());
        }

        function buildAgendaItem(activity, showDetails) {
            const item = document.createElement("li");
            item.dataset.agendaItem = "";
            item.dataset.activityId = String(activity.id);
            item.dataset.activityDate = String(activity.scheduled_date || "");
            item.dataset.activityTitle = String(activity.title || "");
            item.dataset.activityCategory = String(activity.category || "");
            item.dataset.activityCategoryLabel = CATEGORY_LABELS[activity.category] || activity.category;
            item.dataset.activityTime = String(activity.scheduled_time || "");
            item.dataset.activityDifficulty = String(activity.difficulty || "");
            item.dataset.activityNotes = String(activity.notes || "");
            item.dataset.activityStatus = String(activity.status || "scheduled");
            item.dataset.prevStatus = String(activity.previous_status || "");
            item.classList.toggle("is-completed", activity.status === "completed");

            const label = document.createElement("label");
            label.className = "checkbox";
            const checkbox = document.createElement("input");
            checkbox.type = "checkbox";
            checkbox.dataset.agendaCheckbox = "";
            checkbox.checked = activity.status === "completed";
            checkbox.setAttribute(
                "aria-label",
                checkbox.checked
                    ? `Undo completion for ${activity.title}`
                    : `Mark ${activity.title} complete`
            );
            label.appendChild(checkbox);

            const details = document.createElement("div");
            const title = document.createElement("strong");
            title.textContent = String(activity.title || "");
            const metadata = document.createElement("small");
            const time = formatActivityTime(activity.scheduled_time);
            metadata.textContent = [time, CATEGORY_LABELS[activity.category] || activity.category]
                .filter(Boolean)
                .join(" · ");
            const status = document.createElement("span");
            status.className = `status status-${activity.status || "scheduled"}`;
            status.textContent = STATUS_LABELS[activity.status] || "Scheduled";
            details.append(title, metadata, status);
            item.append(label, details);

            if (showDetails) {
                const button = document.createElement("button");
                button.type = "button";
                button.className = "button button--secondary";
                button.dataset.agendaView = "";
                button.textContent = "View details";
                item.appendChild(button);
            }
            return item;
        }

        function replaceAgenda(list, empty, records, showDetails) {
            if (!list) return;
            list.replaceChildren(...records.map((activity) => buildAgendaItem(activity, showDetails)));
            if (empty) empty.hidden = !authoritative || records.length > 0;
        }

        function renderOverview(records, viewState) {
            rootElement.querySelectorAll("[data-category-count]").forEach((count) => {
                const category = count.dataset.categoryCount;
                const openCount = records.filter(
                    (activity) => activity.category === category && activity.status !== "completed"
                ).length;
                count.textContent =
                    !authoritative && records.length === 0
                        ? viewState === "error"
                            ? "Unavailable"
                            : "Loading..."
                        : `${openCount} open`;
            });

            const { total, completed } = monthProgress(records, today);
            const summary = rootElement.querySelector("[data-progress-summary]");
            const meter = rootElement.querySelector("[data-progress-meter]");
            if (summary) {
                summary.textContent = total
                    ? `Completed ${completed} of ${total} scheduled this month`
                    : authoritative
                      ? "No activities scheduled this month."
                      : viewState === "error"
                        ? "Activity progress unavailable."
                        : "Loading activity progress...";
            }
            if (meter) {
                meter.max = Math.max(total, 1);
                meter.value = completed;
                meter.setAttribute(
                    "aria-label",
                    total
                        ? `Completed ${completed} of ${total} scheduled this month`
                        : "No activities scheduled this month"
                );
            }

            const todayActivities = activitiesForDate(today);
            if (todayHeading) {
                todayHeading.textContent = formatLocalDate(today, {
                    weekday: "long",
                    month: "long",
                    day: "numeric",
                });
            }
            replaceAgenda(todayList, todayEmpty, todayActivities, false);

            if (upcomingList) {
                const upcoming = upcomingDeadlines(records, today, rootElement.dataset.timezone);
                upcomingList.replaceChildren();
                upcoming.forEach((activity) => {
                    const item = document.createElement("li");
                    item.dataset.activityId = String(activity.id);
                    const link = document.createElement("a");
                    link.className = "calendar-entry-link";
                    link.href = `/activities?category=${encodeURIComponent(activity.category)}`;
                    link.dataset.activityId = String(activity.id);
                    const category = document.createElement("span");
                    category.className = `category-chip category-${activity.category}`;
                    category.textContent = CATEGORY_LABELS[activity.category] || activity.category;
                    const details = document.createElement("div");
                    const title = document.createElement("strong");
                    title.textContent = String(activity.title || "");
                    const date = document.createElement("small");
                    date.textContent = formatLocalDate(activity.scheduled_date, {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                    });
                    details.append(title, date);
                    link.append(category, details);
                    item.appendChild(link);
                    upcomingList.appendChild(item);
                });
                if (upcomingEmpty) upcomingEmpty.hidden = !authoritative || upcoming.length > 0;
            }
        }

        function renderView(snapshot) {
            currentActivities = snapshot.activities;
            authoritative = snapshot.authoritative;

            if (statusElement) {
                const messages = {
                    loading: "Loading activities...",
                    refreshing: "Refreshing activities...",
                    success: "",
                    error: "",
                };
                statusElement.textContent = messages[snapshot.state] || "";
                statusElement.hidden = !statusElement.textContent;
            }
            if (errorElement) {
                errorElement.textContent = snapshot.state === "error"
                    ? currentActivities.length
                        ? `Could not refresh activities. Showing saved activities from this session. ${snapshot.error || ""}`.trim()
                        : `Could not load activities. ${snapshot.error || ""}`.trim()
                    : "";
                errorElement.hidden = snapshot.state !== "error";
            }

            const monthLabelText = monthLabel();
            rootElement.querySelectorAll("[data-calendar-month-label]").forEach((heading) => {
                heading.textContent = monthLabelText;
            });
            rootElement.querySelectorAll("[data-calendar-grid]").forEach((grid) => {
                const gridMonth = grid.dataset.preview === "true"
                    ? {
                          year: currentDate.getUTCFullYear(),
                          month: currentDate.getUTCMonth() + 1,
                      }
                    : month;
                renderGrid(grid, gridMonth, gridMonth.year === month.year && gridMonth.month === month.month ? selectedDate : today);
            });

            const monthRecords = monthActivities();
            if (monthEmpty) monthEmpty.hidden = !authoritative || monthRecords.length > 0;
            if (isCalendar) {
                if (agendaHeading) {
                    agendaHeading.textContent = formatLocalDate(selectedDate, {
                        weekday: "long",
                        month: "long",
                        day: "numeric",
                    });
                }
                replaceAgenda(agendaList, agendaEmpty, activitiesForDate(selectedDate), true);
            }
            renderOverview(currentActivities, snapshot.state);
        }

        if (isCalendar) {
            rootElement.addEventListener("click", (event) => {
                const stepButton = event.target.closest("[data-calendar-month-step]");
                if (stepButton) {
                    month.month += Number(stepButton.dataset.calendarMonthStep);
                    if (month.month < 1) {
                        month.year -= 1;
                        month.month = 12;
                    } else if (month.month > 12) {
                        month.year += 1;
                        month.month = 1;
                    }
                    selectedDate =
                        month.year === currentDate.getUTCFullYear() &&
                        month.month === currentDate.getUTCMonth() + 1
                            ? today
                            : `${month.year}-${String(month.month).padStart(2, "0")}-01`;
                    renderView({
                        activities: currentActivities,
                        authoritative,
                        state: authoritative ? "success" : "loading",
                        error: null,
                    });
                    return;
                }
                if (event.target.closest("[data-calendar-today]")) {
                    month = {
                        year: currentDate.getUTCFullYear(),
                        month: currentDate.getUTCMonth() + 1,
                    };
                    selectedDate = today;
                    renderView({
                        activities: currentActivities,
                        authoritative,
                        state: authoritative ? "success" : "loading",
                        error: null,
                    });
                    return;
                }
                const cell = event.target.closest("[data-calendar-cell]");
                if (cell && isCalendar) {
                    selectedDate = cell.dataset.date;
                    renderView({
                        activities: currentActivities,
                        authoritative,
                        state: authoritative ? "success" : "loading",
                        error: null,
                    });
                }
            });
            rootElement.addEventListener("keydown", (event) => {
                const cell = event.target.closest("[data-calendar-cell]");
                if (cell && (event.key === "Enter" || event.key === " ")) {
                    event.preventDefault();
                    cell.click();
                }
            });
        }

        return renderView;
    }

    function initializeWorkspaceActivities() {
        const rootElement = document.querySelector("[data-workspace-activity-view]");
        if (!rootElement || !root.ActivityModals) return;
        const render = createCalendarRenderer(rootElement);
        const controller = createSyncController({
            fetcher: root.fetch.bind(root),
            render,
            writeCache: (activities) => root.ActivityModals.cacheActivityCollection(activities),
            clearCache: () => root.ActivityModals.cacheActivityCollection([]),
            search: root.location.search,
        });
        root.SideQuestWorkspaceActivities = controller;

        document.addEventListener("sidequest:activity-create", (event) => {
            controller.applyMutation("upsert", event.detail || {});
        });
        document.addEventListener("sidequest:activity-update", (event) => {
            controller.applyMutation("upsert", event.detail || {});
        });
        document.addEventListener("sidequest:activity-delete", (event) => {
            controller.applyMutation("delete", event.detail || {});
        });

        root.addEventListener("pageshow", (event) => {
            if (event.persisted) controller.refresh();
        });
        root.addEventListener("load", () => {
            controller.initialize(root.ActivityModals.readCachedActivities());
        });
    }

    root.SideQuestWorkspaceActivitySync = {
        activityQuery,
        monthProgress,
        upcomingDeadlines,
        createSyncController,
        normalizeActivities,
    };
    if (typeof module === "object" && module.exports) {
        module.exports = root.SideQuestWorkspaceActivitySync;
    }
    if (root.document) initializeWorkspaceActivities();
})(typeof globalThis === "undefined" ? this : globalThis);
