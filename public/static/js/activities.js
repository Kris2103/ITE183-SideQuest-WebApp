/* Member 2: Frontend Modal Interactions, Agenda Checklist, Notifications & Integration Hooks */
(() => {
    "use strict";

    // Prevent double-binding when loaded in both workspace/layout.html and child templates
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

    function normalizeDifficulty(raw) {
        const val = (raw || "").trim().toLowerCase();
        if (val === "easy") return "Easy";
        if (val === "medium") return "Medium";
        if (val === "hard") return "Hard";
        return "";
    }

    function to24HourTime(raw) {
        if (!raw) return "";
        const trimmed = raw.trim();
        if (/^\d{2}:\d{2}(:\d{2})?$/.test(trimmed)) {
            return trimmed.slice(0, 5);
        }
        const match = trimmed.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
        if (!match) return "";
        let hours = parseInt(match[1], 10);
        const minutes = match[2];
        const period = match[3].toUpperCase();
        if (period === "PM" && hours !== 12) hours += 12;
        if (period === "AM" && hours === 12) hours = 0;
        return `${String(hours).padStart(2, "0")}:${minutes}`;
    }

    function formatDisplayTime(time24) {
        if (!time24) return "";
        const match = time24.match(/^(\d{1,2}):(\d{2})/);
        if (!match) return time24;
        let hours = parseInt(match[1], 10);
        const minutes = match[2];
        const period = hours >= 12 ? "PM" : "AM";
        hours = hours % 12 || 12;
        return `${hours}:${minutes} ${period}`;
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
        const descEl = row.querySelector(".activities-name p");
        const categoryChip = row.querySelector(".category-chip");
        const timeEl = row.querySelector("time");
        const diffEl = row.querySelector("small");
        const statusEl = row.querySelector(".status");

        const rawDiff = diffEl ? diffEl.textContent.replace(/\s*difficulty\s*$/i, "").trim() : "";

        return {
            id: row.dataset.activityId || (titleEl ? titleEl.id : ""),
            title: titleEl ? titleEl.textContent.trim() : "",
            description: descEl ? descEl.textContent.trim() : "",
            category: row.dataset.activityCategory || "",
            categoryLabel: categoryChip ? categoryChip.textContent.trim() : "",
            date: timeEl ? timeEl.getAttribute("datetime") || "" : "",
            dateLabel: timeEl ? timeEl.textContent.trim() : "",
            time: row.dataset.activityTime || "",
            difficulty: normalizeDifficulty(rawDiff) || rawDiff,
            status: row.dataset.activityStatus || "scheduled",
            statusLabel: statusEl ? statusEl.textContent.trim() : "",
            notes: row.dataset.activityNotes || "",
            rowElement: row,
        };
    }

    // Extract activity details from an agenda item in workspace/calendar_grid.html
    function readAgendaItemData(item) {
        const titleEl = item.querySelector("strong");
        const statusEl = item.querySelector(".status");
        const selectedHeading = document.querySelector("#selected-day h2");
        const monthHeading = document.querySelector(".planner-heading h2");

        const dayLabel = selectedHeading ? selectedHeading.textContent.trim() : "";
        const monthLabel = monthHeading ? monthHeading.textContent.trim() : "";

        return {
            id: item.dataset.activityId || "",
            title: item.dataset.activityTitle || (titleEl ? titleEl.textContent.trim() : ""),
            description: item.dataset.activityDescription || "",
            category: item.dataset.activityCategory || "",
            categoryLabel: item.dataset.activityCategoryLabel || "",
            date: item.dataset.activityDate || parseAgendaDate(dayLabel, monthLabel),
            dateLabel: dayLabel,
            time: item.dataset.activityTime || "",
            difficulty: item.dataset.activityDifficulty || "—",
            status: item.dataset.activityStatus || "scheduled",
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
                activity: data,
            });
        }
    }

    // Update agenda list item in DOM after saving Edit Activity on Calendar
    function updateAgendaItemFromEdit(item, payload) {
        if (!item) return;
        const categorySelect = document.getElementById("edit-category");
        const categoryLabel =
            categorySelect && categorySelect.selectedIndex > 0
                ? categorySelect.options[categorySelect.selectedIndex].text.trim()
                : item.dataset.activityCategoryLabel || payload.category;

        const displayTime = payload.time ? formatDisplayTime(payload.time) : item.dataset.activityTime || "";
        const statusLabel = payload.status.replace("_", " ").replace(/^\w/, (c) => c.toUpperCase());

        item.dataset.activityTitle = payload.title;
        item.dataset.activityCategory = payload.category;
        item.dataset.activityCategoryLabel = categoryLabel;
        item.dataset.activityDifficulty = payload.difficulty;
        item.dataset.activityDate = payload.date;
        item.dataset.activityTime = displayTime;
        item.dataset.activityStatus = payload.status;
        item.dataset.activityDescription = payload.description;
        item.dataset.activityNotes = payload.notes;
        item.classList.remove("is-completed");

        const checkbox = item.querySelector("[data-agenda-checkbox]");
        if (checkbox) checkbox.checked = false;

        const titleEl = item.querySelector("strong");
        if (titleEl) titleEl.textContent = payload.title;

        const subEl = item.querySelector("small");
        if (subEl) {
            subEl.textContent = displayTime ? `${displayTime} · ${categoryLabel}` : categoryLabel;
        }

        const statusBadge = item.querySelector(".status");
        if (statusBadge) {
            statusBadge.className = `status status-${payload.status}`;
            statusBadge.textContent = statusLabel;
        }
    }

    // 1. Open Create Modal
    function openCreateModal(trigger) {
        if (!modals.create || !createForm) return;
        createForm.reset();
        clearErrors(createForm);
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
        document.getElementById("view-difficulty").textContent = activeActivity.difficulty || "—";

        let scheduleText = "No date set";
        if (activeActivity.dateLabel && activeActivity.time) {
            scheduleText = `${activeActivity.dateLabel} at ${activeActivity.time}`;
        } else if (activeActivity.dateLabel || activeActivity.date) {
            scheduleText = activeActivity.dateLabel || activeActivity.date;
        } else if (activeActivity.time) {
            scheduleText = activeActivity.time;
        }
        document.getElementById("view-schedule").textContent = scheduleText;

        document.getElementById("view-description").textContent =
            activeActivity.description || "No description provided.";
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

        document.getElementById("edit-id").value = activityData.id || "";
        document.getElementById("edit-title").value = activityData.title || "";
        document.getElementById("edit-category").value = activityData.category || "";
        document.getElementById("edit-difficulty").value = normalizeDifficulty(activityData.difficulty);
        document.getElementById("edit-date").value = activityData.date || "";
        document.getElementById("edit-time").value = to24HourTime(activityData.time);
        document.getElementById("edit-status").value =
            activityData.status === "in_progress" ? "in_progress" : "scheduled";
        document.getElementById("edit-description").value = activityData.description || "";
        document.getElementById("edit-notes").value = activityData.notes || "";

        openDialog(modals.edit, trigger);
        const titleInput = document.getElementById("edit-title");
        if (titleInput) titleInput.focus();
    }

    // 4. Open Delete Confirmation Modal
    function openDeleteModal(row, trigger) {
        if (!modals.delete || !row) return;
        activeActivity = readRowData(row);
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

    // Global click delegation for Notifications, Create, Row Actions, Agenda View Details, and Modal Close buttons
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

        const actionBtn = event.target.closest("[data-activity-action]");
        if (actionBtn) {
            const row = actionBtn.closest(".activities-row");
            if (!row) return;
            const action = actionBtn.dataset.activityAction;
            if (action === "view") openViewModal(row, actionBtn);
            if (action === "edit") openEditModal(readRowData(row), actionBtn);
            if (action === "delete") openDeleteModal(row, actionBtn);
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
            const nextStatus = activeActivity.status === "completed" ? "scheduled" : "completed";
            if (activeActivity.agendaElement) {
                setAgendaItemCompleted(activeActivity.agendaElement, nextStatus === "completed", false);
            }
            emit("onToggleComplete", "sidequest:activity-toggle-complete", {
                id: activeActivity.id,
                previousStatus: activeActivity.status,
                status: nextStatus,
                activity: activeActivity,
            });
            closeDialog(modals.view);
        });
    }

    // Create Form Submit
    if (createForm) {
        createForm.addEventListener("submit", (event) => {
            event.preventDefault();
            if (!validateForm(createForm, ["title", "category", "difficulty", "date"])) return;

            const payload = {
                title: document.getElementById("create-title").value.trim(),
                category: document.getElementById("create-category").value,
                difficulty: document.getElementById("create-difficulty").value,
                date: document.getElementById("create-date").value,
                time: document.getElementById("create-time").value || null,
                description: document.getElementById("create-description").value.trim(),
                notes: document.getElementById("create-notes").value.trim(),
                status: "scheduled",
            };

            emit("onCreate", "sidequest:activity-create", payload);
            closeDialog(modals.create);
        });
    }

    // Edit Form Submit
    if (editForm) {
        editForm.addEventListener("submit", (event) => {
            event.preventDefault();
            if (!validateForm(editForm, ["title", "category", "difficulty", "date", "status"])) return;

            const payload = {
                id: document.getElementById("edit-id").value,
                title: document.getElementById("edit-title").value.trim(),
                category: document.getElementById("edit-category").value,
                difficulty: document.getElementById("edit-difficulty").value,
                date: document.getElementById("edit-date").value,
                time: document.getElementById("edit-time").value || null,
                status: document.getElementById("edit-status").value,
                description: document.getElementById("edit-description").value.trim(),
                notes: document.getElementById("edit-notes").value.trim(),
            };

            if (activeActivity && activeActivity.agendaElement) {
                updateAgendaItemFromEdit(activeActivity.agendaElement, payload);
            }

            emit("onUpdate", "sidequest:activity-update", payload);
            closeDialog(modals.edit);
        });
    }

    // Delete Confirmation Submit
    const confirmDeleteBtn = document.getElementById("confirm-delete-btn");
    if (confirmDeleteBtn) {
        confirmDeleteBtn.addEventListener("click", () => {
            if (!activeActivity) return;
            emit("onDelete", "sidequest:activity-delete", {
                id: activeActivity.id,
                activity: activeActivity,
            });
            closeDialog(modals.delete);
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