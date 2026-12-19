/* Member 2: Frontend Modal Interactions, Agenda Checklist, Notifications & Integration Hooks */
(() => {
    "use strict";

    // Bind modal listeners once per page.
    if (window.__sqActivityModalsInitialized) return;
    window.__sqActivityModalsInitialized = true;

    const modals = {
        create: document.getElementById("create-activity-modal"),
        edit: document.getElementById("edit-activity-modal"),
        view: document.getElementById("view-activity-modal"),
        delete: document.getElementById("delete-activity-modal"),
        notifications: document.getElementById("notifications-modal"),
    };

    const createForm = document.getElementById("create-activity-form");
    const editForm = document.getElementById("edit-activity-form");
    const notifTrigger = document.querySelector("[data-notifications-trigger]");

    let activeActivity = null;
    let lastTrigger = null;
    let activeNotifFilter = "all";

    const API_DIFFICULTY_LABELS = {
        easy: "Easy",
        medium: "Medium",
        hard: "Hard",
    };
    const CATEGORY_LABELS = {
        academics: "Academics",
        extracurriculars: "Extracurriculars",
        sidequests: "Sidequests",
    };

    // Member 3 & Member 5 integration hooks
    const hooks = {
        onCreate: null,
        onUpdate: null,
        onDelete: null,
        onToggleComplete: null,
        onNotificationsRead: null,
    };

    function emit(hookName, eventName, detail) {
        if (typeof hooks[hookName] === "function") {
            hooks[hookName](detail);
        }
        document.dispatchEvent(new CustomEvent(eventName, { detail }));
    }

    function openDialog(dialog, trigger = null) {
        if (!dialog) return;
        lastTrigger = trigger || document.activeElement;
        if (dialog === modals.notifications && notifTrigger) {
            notifTrigger.setAttribute("aria-expanded", "true");
        }
        if (typeof dialog.showModal === "function") {
            if (!dialog.open) dialog.showModal();
        } else {
            dialog.setAttribute("open", "");
        }
    }

    function closeDialog(dialog) {
        if (!dialog) return;
        if (dialog === modals.notifications && notifTrigger) {
            notifTrigger.setAttribute("aria-expanded", "false");
        }
        if (typeof dialog.close === "function") {
            if (dialog.open) dialog.close();
        } else {
            dialog.removeAttribute("open");
        }
        if (lastTrigger && typeof lastTrigger.focus === "function") {
            lastTrigger.focus();
            lastTrigger = null;
        }
    }

    function closeAllDialogs() {
        Object.values(modals).forEach((dialog) => closeDialog(dialog));
    }

    function clearCreateApiError() {
        const error = createForm && createForm.querySelector("[data-create-api-error]");
        if (error) {
            error.textContent = "";
            error.hidden = true;
        }
    }

    function showCreateApiError(message) {
        if (!createForm) return;
        let error = createForm.querySelector("[data-create-api-error]");
        if (!error) {
            error = document.createElement("p");
            error.className = "sq-form-summary-error";
            error.setAttribute("role", "alert");
            error.dataset.createApiError = "";
            const body = createForm.querySelector(".sq-modal-body");
            if (body) body.prepend(error);
            else createForm.prepend(error);
        }
        error.textContent = message;
        error.hidden = false;
    }

    function showModalApiError(form, key, message) {
        if (!form) return;
        const attribute = `data-${key}-api-error`;
        let error = form.querySelector(`[${attribute}]`);
        if (!error) {
            error = document.createElement("p");
            error.className = "sq-form-summary-error";
            error.setAttribute("role", "alert");
            error.setAttribute(attribute, "");
            const body = form.querySelector(".sq-modal-body");
            if (body) body.prepend(error);
            else form.prepend(error);
        }
        error.textContent = message;
        error.hidden = false;
    }

    function clearModalApiError(form, key) {
        const error = form && form.querySelector(`[data-${key}-api-error]`);
        if (error) {
            error.textContent = "";
            error.hidden = true;
        }
    }

    function showSyncWarning(message) {
        if (window.SideQuestUI && typeof window.SideQuestUI.showToast === "function") {
            window.SideQuestUI.showToast({
                type: "warning",
                title: "Activity saved",
                message,
            });
        }
    }

    function csrfTokenValue() {
        return document.querySelector('#create-activity-form [name="csrf_token"]')?.value || "";
    }

    async function sendActivityRequest(url, method, payload) {
        const csrfToken = csrfTokenValue();
        if (!csrfToken) {
            throw new Error("Your security token is missing. Reload the page and try again.");
        }
        const options = {
            method,
            headers: { "X-CSRF-Token": csrfToken },
        };
        if (payload) {
            options.headers["Content-Type"] = "application/json";
            options.body = JSON.stringify(payload);
        }

        const response = await fetch(url, options);
        if (response.redirected) {
            throw new Error("Your session may have expired. Sign in again and retry.");
        }
        const responseText = await response.text();
        let responseBody = {};
        try {
            const parsed = JSON.parse(responseText);
            if (parsed && typeof parsed === "object") responseBody = parsed;
        } catch (_) {
            // Non-JSON responses use the standard message below.
        }
        if (!response.ok) {
            throw new Error(
                responseBody.error || (response.status === 400
                    ? "The request was rejected. Reload the page and try again."
                    : "The activity request failed.")
            );
        }
        if (!responseBody.activity || !responseBody.activity.id) {
            throw new Error("The server did not return the saved activity.");
        }
        return responseBody.activity;
    }

    function activityFromApi(activity) {
        return {
            ...activity,
            date: activity.scheduled_date,
            categoryLabel: CATEGORY_LABELS[activity.category] || activity.category,
            difficultyLabel: formatDifficultyLabel(activity.difficulty),
            statusLabel:
                activity.status === "in_progress"
                    ? "In progress"
                    : activity.status === "completed"
                      ? "Completed"
                      : "Scheduled",
        };
    }

    function formatActivityDate(isoDate) {
        const match = String(isoDate || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (!match) return String(isoDate || "");
        const localDate = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
        return localDate.toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
        });
    }

    function createdActivitiesCacheKey() {
        const token = createForm && createForm.querySelector('[name="csrf_token"]')?.value;
        return token ? `sidequest-created-activities:${token}` : null;
    }

    function readCreatedActivities() {
        const key = createdActivitiesCacheKey();
        if (!key) return [];
        try {
            const value = sessionStorage.getItem(key);
            if (!value) return [];
            const activities = JSON.parse(value);
            if (!Array.isArray(activities)) throw new Error("Invalid activity cache.");
            return activities.filter((activity) => activity && activity.id);
        } catch (error) {
            if (window.SideQuestUI && typeof window.SideQuestUI.showToast === "function") {
                window.SideQuestUI.showToast({
                    type: "error",
                    title: "Activity sync unavailable",
                    message: "Created activities could not be restored on this page.",
                });
            }
            return [];
        }
    }

    function cacheCreatedActivity(activity) {
        const key = createdActivitiesCacheKey();
        if (!key) return false;
        try {
            const activities = readCreatedActivities();
            const updated = activities.filter((item) => item.id !== activity.id);
            updated.push(activity);
            sessionStorage.setItem(key, JSON.stringify(updated));
            return true;
        } catch (error) {
            return false;
        }
    }

    function updateCachedActivity(activity) {
        const key = createdActivitiesCacheKey();
        if (!key) return false;
        try {
            const activities = readCreatedActivities();
            if (!activities.some((item) => item.id === activity.id)) return false;
            sessionStorage.setItem(
                key,
                JSON.stringify(activities.map((item) => (item.id === activity.id ? activity : item)))
            );
            return true;
        } catch (_) {
            return false;
        }
    }

    function removeCachedActivity(activityId) {
        const key = createdActivitiesCacheKey();
        if (!key) return false;
        try {
            const activities = readCreatedActivities();
            sessionStorage.setItem(
                key,
                JSON.stringify(activities.filter((item) => item.id !== String(activityId)))
            );
            return true;
        } catch (_) {
            return false;
        }
    }

    function cacheActivityCollection(activities) {
        const key = createdActivitiesCacheKey();
        if (!key) return false;
        try {
            sessionStorage.setItem(key, JSON.stringify(activities));
            return true;
        } catch (_) {
            return false;
        }
    }

    function appendTextElement(parent, tagName, className, text) {
        const element = document.createElement(tagName);
        if (className) element.className = className;
        element.textContent = text;
        parent.appendChild(element);
        return element;
    }

    function createActivityRow(activity, difficultyLabel) {
        const row = document.createElement("article");
        row.className = "activities-row";
        row.dataset.activityId = activity.id;
        row.dataset.activityCategory = activity.category;
        row.dataset.activityStatus = activity.status;
        row.dataset.previousStatus = activity.previous_status || "";
        row.dataset.activityDifficulty = activity.difficulty;
        row.dataset.activityNotes = activity.notes || "";
        row.setAttribute("aria-labelledby", `activity-title-${activity.id}`);

        const name = document.createElement("div");
        name.className = "activities-name";
        const checkboxLabel = document.createElement("label");
        checkboxLabel.className = "checkbox";
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.disabled = true;
        checkbox.setAttribute("aria-label", `Mark ${activity.title} complete`);
        checkboxLabel.appendChild(checkbox);
        const titleContainer = document.createElement("div");
        appendTextElement(titleContainer, "h3", "", activity.title).id = `activity-title-${activity.id}`;
        appendTextElement(titleContainer, "p", "", activity.description || "");
        name.append(checkboxLabel, titleContainer);

        const categoryContainer = document.createElement("div");
        appendTextElement(
            categoryContainer,
            "span",
            `category-chip category-${activity.category}`,
            CATEGORY_LABELS[activity.category] || activity.category
        );

        const dueDate = document.createElement("div");
        const time = appendTextElement(dueDate, "time", "", formatActivityDate(activity.scheduled_date));
        time.dateTime = activity.scheduled_date;
        appendTextElement(dueDate, "small", "", `${difficultyLabel} difficulty`);

        const statusContainer = document.createElement("div");
        const statusLabel = activity.status.replace("_", " ");
        appendTextElement(
            statusContainer,
            "span",
            `status status-${activity.status}`,
            statusLabel.replace(/^\w/, (letter) => letter.toUpperCase())
        );

        const actions = document.createElement("div");
        actions.className = "activities-actions";
        const menuTrigger = appendTextElement(actions, "button", "button button--secondary", "Actions ");
        menuTrigger.type = "button";
        menuTrigger.dataset.activityMenuTrigger = "";
        menuTrigger.setAttribute("aria-label", `Actions for ${activity.title}`);
        menuTrigger.setAttribute("aria-haspopup", "menu");
        menuTrigger.setAttribute("aria-controls", `activity-action-menu-${activity.id}`);
        menuTrigger.setAttribute("aria-expanded", "false");
        appendTextElement(menuTrigger, "span", "", "▾").setAttribute("aria-hidden", "true");

        const menu = document.createElement("div");
        menu.id = `activity-action-menu-${activity.id}`;
        menu.className = "activity-action-menu";
        menu.setAttribute("role", "menu");
        menu.setAttribute("aria-label", `Actions for ${activity.title}`);
        menu.hidden = true;
        for (const [action, label] of [
            ["view", "View Details"],
            ["edit", "Edit"],
            ["delete", "Delete"],
        ]) {
            const item = appendTextElement(menu, "button", "", label);
            item.type = "button";
            item.setAttribute("role", "menuitem");
            item.tabIndex = -1;
            item.dataset.activityAction = action;
        }
        actions.appendChild(menu);

        row.append(name, categoryContainer, dueDate, statusContainer, actions);
        return row;
    }

    function synchronizeCreatedActivity(activity, difficultyLabel) {
        const list = document.querySelector(".activities-list");
        if (list && !list.querySelector(`[data-activity-id="${CSS.escape(activity.id)}"]`)) {
            const row = createActivityRow(activity, difficultyLabel);
            list.appendChild(row);
            const heading = list.querySelector(".activities-column-head");
            if (heading) heading.hidden = false;
            const empty = document.querySelector("[data-category-empty]");
            if (empty) empty.hidden = true;
            const total = document.querySelector(`[data-status-total="${activity.status}"]`);
            if (total) total.textContent = String(Number(total.textContent || 0) + 1);
        }
    }

    function removeRenderedActivity(activityId) {
        const escapedId = CSS.escape(String(activityId));
        const row = document.querySelector(`.activities-list [data-activity-id="${escapedId}"]`);
        if (row) {
            const status = row.dataset.activityStatus;
            const total = document.querySelector(`[data-status-total="${status}"]`);
            if (total) total.textContent = String(Math.max(0, Number(total.textContent || 0) - 1));
            row.remove();
        }
        const heading = document.querySelector(".activities-column-head");
        const list = document.querySelector(".activities-list");
        const hasRows = Boolean(list && list.querySelector(".activities-row:not(.activities-column-head)"));
        if (heading) heading.hidden = !hasRows;
        const empty = document.querySelector("[data-category-empty]");
        if (empty) empty.hidden = hasRows;
    }

    function renderActivities(activities = []) {
        const list = document.querySelector(".activities-list");
        if (!list) return;
        list.querySelectorAll(".activities-row:not(.activities-column-head)").forEach((row) => row.remove());

        const rendered = [];
        for (const rawActivity of activities) {
            if (!rawActivity || !rawActivity.id) continue;
            const activity = activityFromApi(rawActivity);
            const row = createActivityRow(activity, formatDifficultyLabel(activity.difficulty));
            list.appendChild(row);
            rendered.push(rawActivity);
        }

        const heading = list.querySelector(".activities-column-head");
        if (heading) heading.hidden = rendered.length === 0;
        const empty = document.querySelector("[data-category-empty]");
        if (empty) empty.hidden = true;
        document.dispatchEvent(
            new CustomEvent("sidequest:activities-loaded", {
                detail: { activities: rendered },
            })
        );
    }

    function updateRenderedActivityStatus(activity) {
        if (!activity || !activity.id) return;
        const selector = `[data-activity-id="${CSS.escape(String(activity.id))}"]`;
        document.querySelectorAll(selector).forEach((element) => {
            if (element.classList.contains("calendar-event")) {
                element.classList.toggle("is-completed", activity.status === "completed");
                return;
            }
            const isRow = element.classList.contains("activities-row");
            const isAgendaItem = element.hasAttribute("data-agenda-item");
            if (!isRow && !isAgendaItem) return;

            if (isRow) {
                element.dataset.activityStatus = activity.status;
                element.dataset.previousStatus = activity.previous_status || "";
            } else {
                element.dataset.activityStatus = activity.status;
                element.dataset.prevStatus = activity.previous_status || "";
            }
            element.classList.toggle("is-completed", activity.status === "completed");
            const badge = element.querySelector(".status");
            if (badge) {
                badge.className = `status status-${activity.status}`;
                badge.textContent = activity.statusLabel;
            }
            const checkbox = element.querySelector('input[type="checkbox"]');
            if (checkbox) {
                checkbox.checked = activity.status === "completed";
                const title =
                    element.dataset.activityTitle ||
                    element.querySelector(".activities-name h3")?.textContent.trim() ||
                    "activity";
                checkbox.setAttribute(
                    "aria-label",
                    activity.status === "completed"
                        ? `Undo completion for ${title}`
                        : `Mark ${title} as completed`
                );
            }
        });
    }

    function rollbackActivityToggle(detail, error) {
        const rollbackStatus =
            detail.rollbackStatus ||
            (detail.status === "completed" ? detail.previousStatus || "scheduled" : "completed");
        const activity = detail.activity || {};
        const rollbackActivity = {
            id: String(detail.id || ""),
            category: detail.category || activity.category,
            status: rollbackStatus,
            previous_status:
                rollbackStatus === "completed"
                    ? detail.previousStatus || activity.previousStatus || "scheduled"
                    : null,
            statusLabel:
                rollbackStatus === "in_progress"
                    ? "In progress"
                    : rollbackStatus === "completed"
                      ? "Completed"
                      : "Scheduled",
        };
        if (!rollbackActivity.id && activity.agendaElement) {
            setAgendaItemCompleted(
                activity.agendaElement,
                rollbackStatus === "completed",
                false
            );
        }
        updateRenderedActivityStatus(rollbackActivity);
        document.dispatchEvent(
            new CustomEvent("sidequest:activity-toggle-rollback", {
                detail: {
                    id: rollbackActivity.id,
                    status: rollbackStatus,
                    previousStatus: rollbackActivity.previous_status,
                },
            })
        );
        if (window.SideQuestUI && typeof window.SideQuestUI.showToast === "function") {
            window.SideQuestUI.showToast({
                type: "error",
                title: "Could not update activity",
                message: error instanceof Error ? error.message : "Try again.",
            });
        }
    }

    // Notifications state helpers
    function syncNotificationIndicators() {
        const list = document.getElementById("notifications-list");
        const emptyState = document.getElementById("notifications-empty");
        const emptyTitle = document.getElementById("notifications-empty-title");
        const emptyDesc = document.getElementById("notifications-empty-desc");
        const badgeDot = document.querySelector("[data-notif-badge]");
        const countLabel = document.querySelector("[data-notif-count]");
        const markAllBtn = document.getElementById("mark-all-notifications-read");

        if (!list) return;
        const items = Array.from(list.querySelectorAll(".sq-notif-item"));
        const unreadItems = items.filter((item) => item.classList.contains("is-unread"));
        const unreadCount = unreadItems.length;

        let visibleCount = 0;
        items.forEach((item) => {
            const shouldShow = activeNotifFilter === "all" || item.classList.contains("is-unread");
            item.hidden = !shouldShow;
            if (shouldShow) visibleCount += 1;
        });

        if (emptyState) {
            emptyState.hidden = visibleCount > 0;
            if (emptyTitle) {
                emptyTitle.textContent =
                    activeNotifFilter === "unread" ? "You’re all caught up" : "No notifications yet";
            }
            if (emptyDesc) {
                emptyDesc.textContent =
                    activeNotifFilter === "unread"
                        ? "You have read all of your notifications."
                        : "Activity reminders and updates will appear here.";
            }
        }

        if (badgeDot) badgeDot.hidden = unreadCount === 0;
        if (countLabel) {
            countLabel.textContent = unreadCount > 0 ? `${unreadCount} new` : "All read";
            countLabel.classList.toggle("is-clear", unreadCount === 0);
        }
        if (markAllBtn) {
            markAllBtn.disabled = unreadCount === 0;
        }
    }

    function openNotificationsModal(trigger) {
        if (!modals.notifications) return;
        syncNotificationIndicators();
        openDialog(modals.notifications, trigger);
    }

    // Clear and display inline validation messages
    function clearErrors(form) {
        if (!form) return;
        form.querySelectorAll(".field.has-error").forEach((field) => field.classList.remove("has-error"));
        form.querySelectorAll("[aria-invalid]").forEach((el) => el.removeAttribute("aria-invalid"));
        form.querySelectorAll(".sq-error").forEach((span) => {
            span.textContent = "";
        });
    }

    function setFieldError(form, fieldName, message) {
        const input = form.querySelector(`[name="${fieldName}"]`);
        const errorSpan = form.querySelector(`[data-error-for="${fieldName}"]`);
        const fieldWrapper = input ? input.closest(".field") : null;

        if (fieldWrapper) fieldWrapper.classList.add("has-error");
        if (input) input.setAttribute("aria-invalid", "true");
        if (errorSpan) errorSpan.textContent = message;
        return input;
    }

    function validateForm(form, requiredFields) {
        clearErrors(form);
        let firstInvalid = null;

        requiredFields.forEach((fieldName) => {
            const input = form.querySelector(`[name="${fieldName}"]`);
            if (!input || !input.value.trim()) {
                const invalidEl = setFieldError(form, fieldName, "This field is required.");
                if (!firstInvalid) firstInvalid = invalidEl;
            }
        });

        if (firstInvalid) {
            firstInvalid.focus();
            return false;
        }
        return true;
    }

    // Live error clearing on input/change
    [createForm, editForm].forEach((form) => {
        if (!form) return;
        ["input", "change"].forEach((evtName) => {
            form.addEventListener(evtName, (event) => {
                const target = event.target;
                if (!target || !target.name) return;
                if (target.value.trim()) {
                    const wrapper = target.closest(".field");
                    const errorSpan = form.querySelector(`[data-error-for="${target.name}"]`);
                    if (wrapper) wrapper.classList.remove("has-error");
                    target.removeAttribute("aria-invalid");
                    if (errorSpan) errorSpan.textContent = "";
                }
            });
        });
    });

    function formatDifficultyLabel(value) {
        return API_DIFFICULTY_LABELS[value] || value;
    }

    function parseAgendaDate(dayHeadingText, monthHeadingText) {
        const months = {
            january: "01",
            february: "02",
            march: "03",
            april: "04",
            may: "05",
            june: "06",
            july: "07",
            august: "08",
            september: "09",
            october: "10",
            november: "11",
            december: "12",
        };
        const dayMatch = (dayHeadingText || "").match(/([A-Za-z]+)\s+(\d{1,2})/);
        const yearMatch = (monthHeadingText || "").match(/(\d{4})/);
        if (!dayMatch) return "";
        const monthNum = months[dayMatch[1].toLowerCase()];
        if (!monthNum) return "";
        const dayNum = String(parseInt(dayMatch[2], 10)).padStart(2, "0");
        const year = yearMatch ? yearMatch[1] : String(new Date().getFullYear());
        return `${year}-${monthNum}-${dayNum}`;
    }

    // Extract activity details from a row in activities/rows.html
    function readRowData(row) {
        const titleEl = row.querySelector(".activities-name h3");
        const categoryChip = row.querySelector(".category-chip");
        const timeEl = row.querySelector("time");
        const diffEl = row.querySelector("small");
        const statusEl = row.querySelector(".status");

        const rawDiff =
            row.dataset.activityDifficulty ||
            (diffEl ? diffEl.textContent.replace(/\s*difficulty\s*$/i, "").trim() : "");

        return {
            id: row.dataset.activityId || (titleEl ? titleEl.id : ""),
            title: titleEl ? titleEl.textContent.trim() : "",
            category: row.dataset.activityCategory || "",
            categoryLabel: categoryChip ? categoryChip.textContent.trim() : "",
            date: timeEl ? timeEl.getAttribute("datetime") || "" : "",
            dateLabel: timeEl ? timeEl.textContent.trim() : "",
            difficulty: rawDiff,
            difficultyLabel: formatDifficultyLabel(rawDiff),
            status: row.dataset.activityStatus || "scheduled",
            previousStatus: row.dataset.previousStatus || "",
            statusLabel: statusEl ? statusEl.textContent.trim() : "",
            notes: row.dataset.activityNotes || "",
            rowElement: row,
        };
    }

    // Read the agenda item rendered by workspace-activities.js.
    function readAgendaItemData(item) {
        const titleEl = item.querySelector("strong");
        const statusEl = item.querySelector(".status");
        const selectedHeading = document.querySelector("#selected-day h2");
        const monthHeading = document.querySelector(".planner-heading h2");

        const dayLabel = selectedHeading ? selectedHeading.textContent.trim() : "";
        const monthLabel = monthHeading ? monthHeading.textContent.trim() : "";
        const rawDiff = item.dataset.activityDifficulty || "";

        return {
            id: item.dataset.activityId || "",
            title: item.dataset.activityTitle || (titleEl ? titleEl.textContent.trim() : ""),
            category: item.dataset.activityCategory || "",
            categoryLabel: item.dataset.activityCategoryLabel || "",
            date: item.dataset.activityDate || parseAgendaDate(dayLabel, monthLabel),
            dateLabel: dayLabel,
            difficulty: rawDiff,
            difficultyLabel: formatDifficultyLabel(rawDiff),
            status: item.dataset.activityStatus || "scheduled",
            previousStatus: item.dataset.prevStatus || "",
            statusLabel: statusEl ? statusEl.textContent.trim() : "",
            notes: item.dataset.activityNotes || "",
            agendaElement: item,
        };
    }

    // Sync agenda list item checkbox, status badge, and strikethrough styling
    function setAgendaItemCompleted(item, isCompleted, shouldEmit = true) {
        if (!item) return;
        const previousStatus = item.dataset.activityStatus || "scheduled";
        if (isCompleted && previousStatus !== "completed") {
            item.dataset.prevStatus = previousStatus;
        }
        const nextStatus = isCompleted ? "completed" : item.dataset.prevStatus || "scheduled";
        const nextLabel = nextStatus.replace("_", " ").replace(/^\w/, (c) => c.toUpperCase());

        item.dataset.activityStatus = nextStatus;
        item.classList.toggle("is-completed", isCompleted);

        const checkbox = item.querySelector("[data-agenda-checkbox]");
        if (checkbox) checkbox.checked = isCompleted;

        const statusBadge = item.querySelector(".status");
        if (statusBadge) {
            statusBadge.className = `status status-${nextStatus}`;
            statusBadge.textContent = nextLabel;
        }

        if (shouldEmit) {
            const data = readAgendaItemData(item);
            emit("onToggleComplete", "sidequest:activity-toggle-complete", {
                id: data.id,
                previousStatus,
                status: nextStatus,
                rollbackStatus: previousStatus,
                activity: data,
            });
        }
    }

    // 1. Open Create Modal
    function openCreateModal(trigger) {
        if (!modals.create || !createForm) return;
        createForm.reset();
        clearErrors(createForm);
        clearCreateApiError();
        openDialog(modals.create, trigger);
        const titleInput = document.getElementById("create-title");
        if (titleInput) titleInput.focus();
    }

    // 2. Open View Details Modal (supports both Activities rows and Calendar agenda items)
    function openViewModal(targetEl, trigger) {
        if (!modals.view || !targetEl) return;
        activeActivity = targetEl.matches("[data-agenda-item]")
            ? readAgendaItemData(targetEl)
            : readRowData(targetEl);

        document.getElementById("view-title").textContent = activeActivity.title;
        document.getElementById("view-status").textContent = activeActivity.statusLabel || activeActivity.status;
        document.getElementById("view-category").textContent = activeActivity.categoryLabel || activeActivity.category;
        document.getElementById("view-difficulty").textContent =
            activeActivity.difficultyLabel || formatDifficultyLabel(activeActivity.difficulty);
        document.getElementById("view-schedule").textContent =
            activeActivity.dateLabel || activeActivity.date || "No due date set";
        document.getElementById("view-notes").textContent = activeActivity.notes || "No notes added.";

        const viewEditBtn = document.getElementById("view-edit-btn");
        if (viewEditBtn) {
            viewEditBtn.hidden = !modals.edit;
        }

        const toggleBtn = document.getElementById("view-toggle-complete-btn");
        if (toggleBtn) {
            const isCompleted = activeActivity.status === "completed";
            toggleBtn.textContent = isCompleted ? "Undo" : "Complete";
            toggleBtn.classList.toggle("button--success", !isCompleted);
            toggleBtn.classList.toggle("button--secondary", isCompleted);
        }

        openDialog(modals.view, trigger);
    }

    // 3. Open Edit Modal
    function openEditModal(activityData, trigger) {
        if (!modals.edit || !editForm || !activityData) return;
        activeActivity = activityData;
        clearErrors(editForm);
        clearModalApiError(editForm, "edit");

        document.getElementById("edit-id").value = activityData.id || "";
        document.getElementById("edit-title").value = activityData.title || "";
        document.getElementById("edit-category").value = activityData.category || "";
        document.getElementById("edit-date").value = activityData.date || "";
        document.getElementById("edit-difficulty").value = activityData.difficulty;
        window.SideQuestActivityInteractions.setEditStatus(
            document.getElementById("edit-status"), activityData.status
        );
        document.getElementById("edit-notes").value = activityData.notes || "";

        openDialog(modals.edit, trigger);
        const titleInput = document.getElementById("edit-title");
        if (titleInput) titleInput.focus();
    }

    // 4. Open Delete Confirmation Modal
    function openDeleteModal(row, trigger) {
        if (!modals.delete || !row) return;
        activeActivity = readRowData(row);
        clearModalApiError(modals.delete, "delete");
        document.getElementById("delete-activity-title").textContent = activeActivity.title;
        openDialog(modals.delete, trigger);
    }

    // Agenda checklist change listener
    document.addEventListener("change", (event) => {
        const checkbox = event.target.closest("[data-agenda-checkbox]");
        if (!checkbox) return;
        const item = checkbox.closest("[data-agenda-item]");
        if (!item) return;
        setAgendaItemCompleted(item, checkbox.checked, true);
    });

    if (window.SideQuestActivityInteractions) {
        window.SideQuestActivityInteractions.createActionMenuController(document, (action, row, trigger) => {
            if (!row) return;
            window.SideQuestActivityInteractions.dispatchActivityAction(action, row, trigger, {
                view: openViewModal,
                edit: (activityRow, actionTrigger) =>
                    openEditModal(readRowData(activityRow), actionTrigger),
                delete: openDeleteModal,
            });
        });
    }

    // Global click delegation for Notifications, Create, Agenda View Details, and Modal Close buttons
    document.addEventListener("click", (event) => {
        const notificationsBtn = event.target.closest("[data-notifications-trigger]");
        if (notificationsBtn) {
            event.preventDefault();
            openNotificationsModal(notificationsBtn);
            return;
        }

        const notifTabBtn = event.target.closest("[data-notif-filter]");
        if (notifTabBtn) {
            activeNotifFilter = notifTabBtn.dataset.notifFilter || "all";
            document.querySelectorAll("[data-notif-filter]").forEach((tab) => {
                const isSelected = tab === notifTabBtn;
                tab.classList.toggle("is-active", isSelected);
                tab.setAttribute("aria-selected", String(isSelected));
            });
            syncNotificationIndicators();
            return;
        }

        const notifItemBtn = event.target.closest("[data-notif-item-btn]");
        if (notifItemBtn) {
            const item = notifItemBtn.closest(".sq-notif-item");
            if (item && item.classList.contains("is-unread")) {
                item.classList.remove("is-unread");
                syncNotificationIndicators();
                emit("onNotificationsRead", "sidequest:notifications-read", {
                    ids: [item.dataset.notifId || ""],
                    all: false,
                });
            }
            return;
        }

        const createBtn = event.target.closest(".workspace-create-action");
        if (createBtn) {
            event.preventDefault();
            openCreateModal(createBtn);
            return;
        }

        const agendaViewBtn = event.target.closest("[data-agenda-view]");
        if (agendaViewBtn) {
            const item = agendaViewBtn.closest("[data-agenda-item]");
            if (item) openViewModal(item, agendaViewBtn);
            return;
        }

        const closeBtn = event.target.closest("[data-close-modal]");
        if (closeBtn) {
            const dialog = closeBtn.closest("dialog");
            closeDialog(dialog);
        }
    });

    // Mark all notifications as read
    const markAllNotifBtn = document.getElementById("mark-all-notifications-read");
    if (markAllNotifBtn) {
        markAllNotifBtn.addEventListener("click", () => {
            const list = document.getElementById("notifications-list");
            if (!list) return;
            const unreadIds = Array.from(list.querySelectorAll(".sq-notif-item.is-unread")).map(
                (item) => item.dataset.notifId || ""
            );
            list.querySelectorAll(".sq-notif-item.is-unread").forEach((item) => {
                item.classList.remove("is-unread");
            });
            syncNotificationIndicators();
            emit("onNotificationsRead", "sidequest:notifications-read", {
                ids: unreadIds,
                all: true,
            });
        });
    }

    // Backdrop click and Escape key handling for all <dialog> modals
    Object.values(modals).forEach((dialog) => {
        if (!dialog) return;
        dialog.addEventListener("click", (event) => {
            if (event.target === dialog) {
                closeDialog(dialog);
            }
        });
        dialog.addEventListener("cancel", (event) => {
            event.preventDefault();
            closeDialog(dialog);
        });
    });

    // View Details -> Edit button
    const viewEditBtn = document.getElementById("view-edit-btn");
    if (viewEditBtn) {
        viewEditBtn.addEventListener("click", () => {
            if (!activeActivity || !modals.edit) return;
            const activityToEdit = { ...activeActivity };
            closeDialog(modals.view);
            openEditModal(activityToEdit, lastTrigger);
        });
    }

    // View Details -> Complete / Undo button
    const viewToggleBtn = document.getElementById("view-toggle-complete-btn");
    if (viewToggleBtn) {
        viewToggleBtn.addEventListener("click", () => {
            if (!activeActivity) return;
            const rollbackStatus = activeActivity.status;
            const previousStatus =
                activeActivity.status === "completed"
                    ? activeActivity.previousStatus || "scheduled"
                    : activeActivity.status;
            const nextStatus = activeActivity.status === "completed" ? previousStatus : "completed";
            if (activeActivity.agendaElement) {
                setAgendaItemCompleted(activeActivity.agendaElement, nextStatus === "completed", false);
            }
            emit("onToggleComplete", "sidequest:activity-toggle-complete", {
                id: activeActivity.id,
                previousStatus,
                status: nextStatus,
                rollbackStatus,
                activity: activeActivity,
            });
            closeDialog(modals.view);
        });
    }

    // Create Form Submit
    if (createForm) {
        createForm.addEventListener("submit", async (event) => {
            event.preventDefault();
            if (!validateForm(createForm, ["title", "category", "date", "difficulty"])) return;
            clearCreateApiError();

            const difficultyValue = document.getElementById("create-difficulty").value;
            const payload = {
                title: document.getElementById("create-title").value.trim(),
                category: document.getElementById("create-category").value,
                scheduled_date: document.getElementById("create-date").value,
                difficulty: difficultyValue,
                notes: document.getElementById("create-notes").value.trim(),
                status: "scheduled",
            };

            const submitButton = createForm.querySelector('button[type="submit"]');
            if (submitButton) submitButton.disabled = true;
            try {
                const created = await sendActivityRequest("/api/activities", "POST", payload);
                const activity = activityFromApi(created);
                const cached = cacheCreatedActivity(created);
                synchronizeCreatedActivity(activity, formatDifficultyLabel(difficultyValue));
                emit("onCreate", "sidequest:activity-create", activity);
                closeDialog(modals.create);
                if (window.SideQuestUI && typeof window.SideQuestUI.showToast === "function") {
                    window.SideQuestUI.showToast({
                        type: "success",
                        title: "Activity created",
                        message: cached
                            ? `${created.title} was added to your activities.`
                            : `${created.title} was created, but may not appear after navigating to another page.`,
                    });
                }
            } catch (error) {
                showCreateApiError(
                    error instanceof Error ? error.message : "Could not create the activity. Try again."
                );
            } finally {
                if (submitButton) submitButton.disabled = false;
            }
        });
    }

    // Edit Form Submit
    if (editForm) {
        editForm.addEventListener("submit", async (event) => {
            event.preventDefault();
            if (!validateForm(editForm, ["title", "category", "date", "difficulty", "status"])) return;
            clearModalApiError(editForm, "edit");

            const difficultyValue = document.getElementById("edit-difficulty").value;
            const activityId = document.getElementById("edit-id").value;
            const payload = {
                title: document.getElementById("edit-title").value.trim(),
                category: document.getElementById("edit-category").value,
                scheduled_date: document.getElementById("edit-date").value,
                difficulty: difficultyValue,
                notes: document.getElementById("edit-notes").value.trim(),
            };
            if (activeActivity.status !== "completed") {
                payload.status = document.getElementById("edit-status").value;
            }

            const submitButton = editForm.querySelector('button[type="submit"]');
            if (submitButton) submitButton.disabled = true;
            try {
                const updatedRaw = await sendActivityRequest(
                    `/api/activities/${encodeURIComponent(activityId)}`,
                    "PATCH",
                    payload
                );
                const updated = activityFromApi(updatedRaw);
                const cached = updateCachedActivity(updatedRaw);
                removeRenderedActivity(activityId);
                synchronizeCreatedActivity(updated, formatDifficultyLabel(difficultyValue));
                emit("onUpdate", "sidequest:activity-update", updated);
                closeDialog(modals.edit);
                if (!cached) {
                    showSyncWarning(
                        "The activity was updated, but this page could not synchronize it across navigation."
                    );
                }
            } catch (error) {
                showModalApiError(
                    editForm,
                    "edit",
                    error instanceof Error ? error.message : "Could not save the activity. Try again."
                );
            } finally {
                if (submitButton) submitButton.disabled = false;
            }
        });
    }

    // Delete Confirmation Submit
    const confirmDeleteBtn = document.getElementById("confirm-delete-btn");
    if (confirmDeleteBtn) {
        confirmDeleteBtn.addEventListener("click", async () => {
            if (!activeActivity) return;
            clearModalApiError(modals.delete, "delete");
            confirmDeleteBtn.disabled = true;
            try {
                const deleted = await sendActivityRequest(
                    `/api/activities/${encodeURIComponent(activeActivity.id)}`,
                    "DELETE"
                );
                const cached = removeCachedActivity(deleted.id);
                removeRenderedActivity(deleted.id);
                emit("onDelete", "sidequest:activity-delete", {
                    id: deleted.id,
                    activity: deleted,
                });
                closeDialog(modals.delete);
                if (!cached) {
                    showSyncWarning(
                        "The activity was deleted, but this page could not clear its saved navigation cache."
                    );
                }
            } catch (error) {
                showModalApiError(
                    modals.delete,
                    "delete",
                    error instanceof Error ? error.message : "Could not delete the activity. Try again."
                );
            } finally {
                confirmDeleteBtn.disabled = false;
            }
        });
    }

    if (window.SideQuestActivityInteractions) {
        const handleActivityCompletion = window.SideQuestActivityInteractions.createCompletionHandler({
            request: (activityId, _completed, detail) =>
                window.SideQuestActivityInteractions.saveCompletion(
                    sendActivityRequest, activityId, detail.status, detail.rollbackStatus
                ),
            onSuccess(saved) {
                const activity = activityFromApi(saved);
                updateCachedActivity(saved);
                updateRenderedActivityStatus(activity);
                if (typeof hooks.onUpdate === "function") hooks.onUpdate(activity);
                document.dispatchEvent(
                    new CustomEvent("sidequest:activity-update", {
                        detail: { ...activity, completionChange: true },
                    })
                );
                document.dispatchEvent(
                    new CustomEvent("sidequest:activity-toggle-saved", {
                        detail: { id: activity.id, status: activity.status, activity },
                    })
                );
            },
            onError(detail, error) {
                rollbackActivityToggle(detail, error);
            },
        });
        document.addEventListener("sidequest:activity-toggle-complete", (event) => {
            handleActivityCompletion(event.detail || {});
        });
    }

    // Sync initial notification dot on page load
    syncNotificationIndicators();

    // Public API for Member 3 & Member 5 backend integration
    window.ActivityModals = {
        registerHooks(customHooks = {}) {
            Object.assign(hooks, customHooks);
        },
        openCreate: openCreateModal,
        openView: openViewModal,
        openEdit(rowOrData, trigger) {
            const data = rowOrData instanceof Element ? readRowData(rowOrData) : rowOrData;
            openEditModal(data, trigger);
        },
        openDelete: openDeleteModal,
        openNotifications: openNotificationsModal,
        renderActivities,
        readCachedActivities: readCreatedActivities,
        cacheActivityCollection,
        setNotifications(items = []) {
            const list = document.getElementById("notifications-list");
            if (!list) return;
            list.innerHTML = "";
            items.forEach((item, idx) => {
                const category = item.category || "sidequests";
                const li = document.createElement("li");
                li.className = `sq-notif-item${item.unread ? " is-unread" : ""}`;
                li.dataset.notifId = item.id || `notif-${idx + 1}`;

                const btn = document.createElement("button");
                btn.type = "button";
                btn.className = "sq-notif-item-btn";
                btn.dataset.notifItemBtn = "";

                const iconWrap = document.createElement("span");
                iconWrap.className = `sq-notif-icon sq-notif-icon--${category}`;
                iconWrap.setAttribute("aria-hidden", "true");

                const body = document.createElement("span");
                body.className = "sq-notif-body";

                const rowHead = document.createElement("span");
                rowHead.className = "sq-notif-row-head";

                const title = document.createElement("strong");
                title.textContent = item.title || "";

                const time = document.createElement("span");
                time.className = "sq-notif-time";
                time.textContent = item.time || "";

                rowHead.append(title, time);

                const desc = document.createElement("span");
                desc.className = "sq-notif-desc";
                desc.textContent = item.description || item.meta || "";

                body.append(rowHead, desc);

                if (item.categoryLabel) {
                    const chip = document.createElement("span");
                    chip.className = `category-chip category-${category}`;
                    chip.textContent = item.categoryLabel;
                    body.append(chip);
                }

                const dot = document.createElement("span");
                dot.className = "sq-notif-unread-dot";
                if (item.unread) dot.setAttribute("aria-label", "Unread");
                else dot.setAttribute("aria-hidden", "true");

                btn.append(iconWrap, body, dot);
                li.append(btn);
                list.append(li);
            });
            syncNotificationIndicators();
        },
        closeAll: closeAllDialogs,
    };
})();