/* Member 2: My Garden Month Navigation, Monthly Goal & Plant Details Modals */
(() => {
    "use strict";

    if (window.__sqGardenModalsInitialized) return;
    window.__sqGardenModalsInitialized = true;

    const preview = document.querySelector("[data-garden-preview]");
    const root = preview || document.querySelector("[data-garden-root]");
    if (!root) return;

    const defaultPlantImage = root.dataset.plantImage || "/static/images/growing-plant.svg";
    let currentMonthKey = null;
    const monthsStore = {};
    let monthOrder = [];
    let activeMonthKey = null;
    let latestRequest = 0;
    let lastTrigger = null;

    const modals = {
        goal: document.getElementById("edit-goal-modal"),
        plant: document.getElementById("plant-details-modal"),
    };

    const prevBtn = root.querySelector("[data-garden-prev]");
    const nextBtn = root.querySelector("[data-garden-next]");
    const todayBtn = root.querySelector("[data-garden-today]");
    const monthSelect = root.querySelector("[data-garden-month-select]");
    const goalForm = document.getElementById("edit-goal-form");
    const goalInput = document.getElementById("goal-target-input");
    const goalPreview = document.querySelector("[data-goal-preview]");
    const statusMessage = root.querySelector("[data-garden-status]");
    const errorMessage = root.querySelector("[data-garden-error]");
    const retry = root.querySelector("[data-garden-retry]");
    const content = root.querySelector("[data-garden-content]");
    const goalButton = root.querySelector("[data-open-goal-modal]");

    // Member 4 backend hooks
    const hooks = {
        onMonthChange: null,
        onUpdateGoal: null,
        onViewPlant: null,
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
        if (typeof dialog.showModal === "function") {
            if (!dialog.open) dialog.showModal();
        } else {
            dialog.setAttribute("open", "");
        }
    }

    function closeDialog(dialog) {
        if (!dialog) return;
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

    function parsePositiveWholeNumber(raw) {
        const trimmed = String(raw ?? "").trim();
        if (!/^\d+$/.test(trimmed)) return null;
        const parsed = Number(trimmed);
        if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 1000) return null;
        return parsed;
    }

    function computeStage(completed, target) {
        const safeTarget = Math.max(1, Number(target) || 1);
        const safeCompleted = Math.max(0, Number(completed) || 0);
        // Truncate after scaling so the text cannot round up into the next stage.
        const pct = Math.min(100, Math.floor(safeCompleted * 1000 / safeTarget) / 10);

        let stage = "Seed";
        if (safeCompleted >= safeTarget) stage = "Bloom";
        else if (safeCompleted * 4 >= safeTarget * 3) stage = "Budding";
        else if (safeCompleted * 2 >= safeTarget) stage = "Growing";
        else if (safeCompleted * 4 >= safeTarget) stage = "Sprout";

        return { pct, stage, safeCompleted, safeTarget };
    }

    function showGardenError(message) {
        if (errorMessage) {
            errorMessage.textContent = message;
            errorMessage.hidden = false;
        }
        if (statusMessage) statusMessage.textContent = "";
    }

    async function sendGardenRequest(url, method = "GET", payload) {
        const headers = { Accept: "application/json" };
        const options = { method, headers };
        if (payload) {
            const csrfToken = goalForm?.querySelector('[name="csrf_token"]')?.value;
            if (!csrfToken) {
                throw new Error("Your security token is missing. Reload the page and try again.");
            }
            headers["Content-Type"] = "application/json";
            headers["X-CSRF-Token"] = csrfToken;
            options.body = JSON.stringify(payload);
        }

        const response = await fetch(url, options);
        let body;
        try {
            body = await response.json();
        } catch (_) {
            throw new Error("The garden service returned an invalid response.");
        }
        if (!response.ok || !body?.garden) {
            throw new Error(body?.error || "The garden request failed.");
        }
        const { target, completed, month, current_month } = body.garden;
        if (!Number.isInteger(target) || target < 1 || !Number.isInteger(completed) ||
            completed < 0 || !month || !current_month) {
            throw new Error("The garden service returned incomplete progress.");
        }
        return body.garden;
    }

    function renderPlantCollection(plants) {
        const cards = root.querySelector("[data-plant-cards]");
        const empty = root.querySelector("[data-plant-empty]");
        const count = root.querySelector("[data-plant-count]");
        if (!cards || !empty) return;

        cards.replaceChildren();
        plants.forEach((plant) => {
            const monthKey = String(plant.month || "").slice(0, 7);
            const [year, month] = monthKey.split("-").map(Number);
            const monthLabel = new Date(year, month - 1, 1).toLocaleDateString(undefined, {
                month: "long",
                year: "numeric",
            });
            const name = "Monthly Bloom";
            const info = `Reached your monthly goal of ${plant.target} completed activities in ${monthLabel} to collect a ${name}.`;
            const card = document.createElement("article");
            card.className = "plant-card";
            card.dataset.plantCard = "";
            card.dataset.plantName = name;
            card.dataset.plantMonth = monthLabel;
            card.dataset.plantDate = plant.month;
            card.dataset.plantTarget = String(plant.target);
            card.dataset.plantCompleted = String(plant.completed_count);
            card.dataset.plantInfo = info;
            card.dataset.plantImage = defaultPlantImage;

            const image = document.createElement("img");
            image.src = defaultPlantImage;
            image.width = 48;
            image.height = 56;
            image.alt = "";
            const details = document.createElement("div");
            const heading = document.createElement("h3");
            heading.textContent = name;
            const time = document.createElement("time");
            time.dateTime = plant.month;
            time.textContent = monthLabel;
            const button = document.createElement("button");
            button.type = "button";
            button.className = "button button--ghost";
            button.dataset.plantView = "";
            button.setAttribute("aria-label", `View ${monthLabel} plant details`);
            button.textContent = "View details";
            details.append(heading, time, button);
            card.append(image, details);
            cards.append(card);
        });

        cards.hidden = plants.length === 0;
        empty.hidden = plants.length > 0;
        if (count) {
            count.textContent = `${plants.length} collected`;
        }
    }

    function shiftMonth(monthKey, offset) {
        const [year, month] = monthKey.split("-").map(Number);
        const shifted = new Date(year, month - 1 + offset, 1);
        return `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, "0")}`;
    }

    let refreshTimer;
    let rolloverTimer;
    let loading = false;
    let pendingRefresh = false;
    let failedRequest = null;

    // Use the profile's next month boundary from the server, even on devices
    // in another timezone. A month can exceed the browser timer limit.
    function scheduleRollover(data) {
        window.clearTimeout(rolloverTimer);
        const boundary = Date.parse(data.rollover_at);
        if (!Number.isFinite(boundary)) return;
        // A fast device clock must not cause a tight loop of requests.
        if (boundary <= Date.now()) {
            rolloverTimer = window.setTimeout(queueRefresh, 60000);
            return;
        }
        function check() {
            const delay = boundary - Date.now();
            if (delay <= 0) queueRefresh();
            else rolloverTimer = window.setTimeout(check, Math.min(delay, 2147483647));
        }
        check();
    }

    function queueRefresh() {
        window.clearTimeout(refreshTimer);
        refreshTimer = window.setTimeout(() => {
            if (loading || modals.goal?.open) {
                pendingRefresh = true;
                return;
            }
            // Let the server choose today unless the user selected history.
            loadGardenMonth(activeMonthKey === currentMonthKey ? null : activeMonthKey);
        }, 80);
    }

    function flushRefresh() {
        if (!pendingRefresh) return;
        pendingRefresh = false;
        queueRefresh();
    }

    async function loadGardenMonth(monthKey = null, shouldEmit = false) {
        const requestId = ++latestRequest;
        window.clearTimeout(refreshTimer);
        loading = true;
        retry.hidden = true;
        if (statusMessage) statusMessage.textContent = preview ? "Loading monthly goal…" : "Loading your garden…";
        if (errorMessage) errorMessage.hidden = true;
        if (goalButton) goalButton.disabled = true;
        let url = preview ? "/api/garden/summary" : "/api/garden";
        if (monthKey) url += "?month=" + encodeURIComponent(monthKey);

        try {
            const data = await sendGardenRequest(url);
            if (requestId !== latestRequest) return;
            failedRequest = null;
            scheduleRollover(data);
            if (preview) {
                const { stage, pct } = computeStage(data.completed, data.target);
                statusMessage.textContent = `${stage} · ${pct}% — ${data.completed} of ${data.target} toward this month’s goal`;
                return;
            }
            currentMonthKey = data.current_month;
            const selectedMonth = data.month;
            monthsStore[selectedMonth] = data;
            monthOrder = Object.keys(monthsStore).sort().reverse();
            content.hidden = false;
            renderGardenMonth(selectedMonth, shouldEmit);
            document.dispatchEvent(new CustomEvent("sidequest:garden-loaded", {
                detail: { month: selectedMonth },
            }));
        } catch (error) {
            if (requestId !== latestRequest) return;
            failedRequest = { monthKey, shouldEmit };
            retry.hidden = false;
            showGardenError(error.message);
            if (activeMonthKey) {
                monthSelect.value = activeMonthKey;
                goalButton.disabled = false;
                statusMessage.textContent = `Showing last saved data for ${monthsStore[activeMonthKey].label}.`;
            } else {
                statusMessage.textContent = "Monthly progress unavailable.";
            }
        } finally {
            if (requestId === latestRequest) {
                loading = false;
                flushRefresh();
            }
        }
    }

    function renderGardenMonth(monthKey, shouldEmit = false) {
        const data = monthsStore[monthKey];
        if (!data) return;
        activeMonthKey = monthKey;

        const { pct, stage, safeCompleted, safeTarget } = computeStage(data.completed, data.target);
        const remaining = Math.max(0, safeTarget - safeCompleted);

        if (monthSelect) {
            monthSelect.innerHTML = "";
            monthOrder.forEach((key) => {
                const option = document.createElement("option");
                option.value = key;
                option.textContent = monthsStore[key].label;
                monthSelect.appendChild(option);
            });
            monthSelect.value = monthKey;
            monthSelect.disabled = false;
        }
        if (prevBtn) prevBtn.disabled = false;
        if (nextBtn) nextBtn.disabled = monthKey >= currentMonthKey;
        if (todayBtn) todayBtn.disabled = monthKey === currentMonthKey;

        const stageSummary = root.querySelector("[data-garden-stage-summary]");
        const progressEl = root.querySelector("[data-garden-progress]");
        const completedText = root.querySelector("[data-garden-completed-text]");
        const remainingText = root.querySelector("[data-garden-remaining-text]");
        const goalTargetEl = root.querySelector("[data-garden-goal-target]");

        if (stageSummary) stageSummary.textContent = `${stage} · ${pct}%`;
        if (progressEl) {
            progressEl.max = safeTarget;
            progressEl.value = Math.min(safeCompleted, safeTarget);
            progressEl.setAttribute("aria-valuetext", `${pct}%`);
            progressEl.textContent = `${pct}%`;
            progressEl.setAttribute(
                "aria-label",
                `${safeCompleted} of ${safeTarget} activities completed (${pct}%, ${stage})`
            );
        }
        if (completedText) {
            completedText.textContent = `${safeCompleted} of ${safeTarget} activities completed.`;
        }
        if (remainingText) {
            remainingText.textContent =
                remaining > 0
                    ? `${remaining} more to reach this month’s goal.`
                    : "Monthly goal reached! Your Monthly Bloom is complete.";
        }
        if (goalTargetEl) {
            goalTargetEl.textContent = `${safeTarget} ${safeTarget === 1 ? "activity" : "activities"}`;
        }

        const milestoneItems = root.querySelectorAll("[data-garden-milestones] li");
        milestoneItems.forEach((li) => {
            const name = li.dataset.milestoneName || "";
            const threshold = Number(li.dataset.milestoneThreshold || 0);
            const isReached = safeCompleted * 100 >= safeTarget * threshold;
            const isCurrent = name === stage;

            if (isCurrent) li.setAttribute("aria-current", "step");
            else li.removeAttribute("aria-current");

            let reachedTag = li.querySelector("small");
            if (isReached && !reachedTag) {
                reachedTag = document.createElement("small");
                reachedTag.textContent = "Reached";
                li.appendChild(reachedTag);
            } else if (!isReached && reachedTag) {
                reachedTag.remove();
            }
        });

        renderPlantCollection(data.plants || []);
        if (goalButton) goalButton.disabled = false;
        if (statusMessage) statusMessage.textContent = `Showing ${data.label}.`;

        if (shouldEmit) {
            emit("onMonthChange", "sidequest:garden-month-change", {
                month: monthKey,
                label: data.label,
                completed: safeCompleted,
                target: safeTarget,
                stage,
                percentage: data.percentage,
            });
        }
    }

    function syncGoalModalPreview() {
        if (!goalInput || !goalPreview) return;
        const currentData = monthsStore[activeMonthKey];
        const completed = currentData ? currentData.completed : 0;
        const parsed = parsePositiveWholeNumber(goalInput.value);

        if (parsed === null) {
            goalPreview.textContent = "Enter a whole number from 1 to 1000.";
            return;
        }

        const { pct, stage } = computeStage(completed, parsed);
        const remaining = Math.max(0, parsed - completed);
        goalPreview.textContent =
            remaining > 0
                ? `With ${completed} completed, a target of ${parsed} puts you at ${pct}% (${stage}) with ${remaining} left.`
                : `With ${completed} completed, a target of ${parsed} reaches 100% (Bloom)!`;
    }

    function clearGoalError() {
        if (!goalForm) return;
        const field = goalInput ? goalInput.closest(".field") : null;
        const errSpan = goalForm.querySelector('[data-error-for="target"]');
        if (field) field.classList.remove("has-error");
        if (goalInput) goalInput.removeAttribute("aria-invalid");
        if (errSpan) errSpan.textContent = "";
        goalForm.querySelector("[data-goal-api-error]")?.remove();
    }

    function showGoalError(message) {
        let error = goalForm.querySelector("[data-goal-api-error]");
        if (!error) {
            error = document.createElement("p");
            error.className = "sq-form-summary-error";
            error.setAttribute("role", "alert");
            error.dataset.goalApiError = "";
            goalForm.querySelector(".sq-modal-body")?.prepend(error);
        }
        error.textContent = message;
    }

    function openEditGoalModal(trigger) {
        if (!modals.goal || !goalForm || !goalInput) return;
        const data = monthsStore[activeMonthKey];
        if (!data) return;

        clearGoalError();
        const subtitle = modals.goal.querySelector("[data-goal-modal-subtitle]");
        if (subtitle) {
            subtitle.textContent = `Current target: ${data.target} ${data.target === 1 ? "activity" : "activities"} (${data.label}).`;
        }
        goalInput.value = String(data.target);
        syncGoalModalPreview();
        openDialog(modals.goal, trigger);
        goalInput.focus();
        goalInput.select();
    }

    function openPlantDetailsModal(card, trigger) {
        if (!modals.plant || !card) return;
        const name = card.dataset.plantName || "Monthly Bloom";
        const month = card.dataset.plantMonth || "";
        const date = card.dataset.plantDate || "";
        const target = Number(card.dataset.plantTarget || 20);
        const completed = Number(card.dataset.plantCompleted || 20);
        const info =
            card.dataset.plantInfo ||
            `Reached your monthly goal of ${target} completed activities in ${month} to collect a ${name}.`;
        const image = card.dataset.plantImage || defaultPlantImage;

        const imgEl = document.getElementById("plant-detail-image");
        const nameEl = document.getElementById("plant-detail-name");
        const monthEl = document.getElementById("plant-detail-month");
        const targetEl = document.getElementById("plant-detail-target");
        const completedEl = document.getElementById("plant-detail-completed");
        const infoEl = document.getElementById("plant-detail-info");
        const earnedAtEl = document.getElementById("plant-detail-earned-at");
        const earnedAt = card.dataset.plantEarnedAt || "";

        if (imgEl) imgEl.src = image;
        if (nameEl) nameEl.textContent = name;
        if (monthEl) monthEl.textContent = month;
        if (targetEl) targetEl.textContent = `${target} ${target === 1 ? "activity" : "activities"}`;
        if (completedEl) completedEl.textContent = `${completed} ${completed === 1 ? "activity" : "activities"}`;
        if (infoEl) infoEl.textContent = info;
        if (earnedAtEl) {
            const earnedDate = new Date(earnedAt);
            earnedAtEl.textContent = earnedAt && !Number.isNaN(earnedDate.valueOf())
                ? earnedDate.toLocaleString()
                : "Unavailable";
        }

        openDialog(modals.plant, trigger);
        const closeBtn = modals.plant.querySelector("[data-close-modal]");
        if (closeBtn) closeBtn.focus();

        emit("onViewPlant", "sidequest:garden-plant-view", {
            name,
            month,
            date,
            earnedAt,
            target,
            completed,
            info,
        });
    }

    retry.querySelector("button").addEventListener("click", () => {
        if (failedRequest) loadGardenMonth(failedRequest.monthKey, failedRequest.shouldEmit);
    });
    document.addEventListener("sidequest:garden-refresh", queueRefresh);
    window.addEventListener("focus", () => {
        if (!loading) queueRefresh();
    });
    window.addEventListener("pageshow", (event) => {
        if (event.persisted) queueRefresh();
    });
    loadGardenMonth();
    if (preview) return;

    modals.goal?.addEventListener("close", flushRefresh);
    if (prevBtn) {
        prevBtn.addEventListener("click", () => {
            if (activeMonthKey) loadGardenMonth(shiftMonth(activeMonthKey, -1), true);
        });
    }

    if (nextBtn) {
        nextBtn.addEventListener("click", () => {
            if (activeMonthKey && activeMonthKey < currentMonthKey) {
                loadGardenMonth(shiftMonth(activeMonthKey, 1), true);
            }
        });
    }

    if (todayBtn) {
        todayBtn.addEventListener("click", () => {
            if (currentMonthKey) loadGardenMonth(null, true);
        });
    }

    if (monthSelect) {
        monthSelect.addEventListener("change", () => {
            loadGardenMonth(monthSelect.value, true);
        });
    }

    if (goalInput) {
        goalInput.addEventListener("input", () => {
            clearGoalError();
            syncGoalModalPreview();
        });
    }

    if (goalForm) {
        goalForm.addEventListener("submit", async (event) => {
            event.preventDefault();
            const parsed = parsePositiveWholeNumber(goalInput.value);
            if (parsed === null) {
                const field = goalInput.closest(".field");
                const errSpan = goalForm.querySelector('[data-error-for="target"]');
                if (field) field.classList.add("has-error");
                goalInput.setAttribute("aria-invalid", "true");
                if (errSpan) errSpan.textContent = "Enter a whole number from 1 to 1000.";
                goalInput.focus();
                return;
            }

            const data = monthsStore[activeMonthKey];
            if (!data) return;
            clearGoalError();
            const submitButton = goalForm.querySelector('[type="submit"]');
            if (submitButton) submitButton.disabled = true;
            try {
                const saved = await sendGardenRequest(
                    "/api/garden/goal",
                    "PUT",
                    { month: activeMonthKey, target: parsed }
                );
                const previousTarget = data.target;
                scheduleRollover(saved);
                retry.hidden = true;
                errorMessage.hidden = true;
                failedRequest = null;
                currentMonthKey = saved.current_month;
                monthsStore[saved.month] = saved;
                monthOrder = Object.keys(monthsStore).sort().reverse();
                renderGardenMonth(saved.month, false);
                emit("onUpdateGoal", "sidequest:garden-goal-update", {
                    month: saved.month,
                    label: saved.label,
                    previousTarget,
                    target: saved.target,
                    completed: saved.completed,
                });
                closeDialog(modals.goal);
            } catch (error) {
                showGoalError(error.message);
            } finally {
                if (submitButton) submitButton.disabled = false;
            }
        });
    }

    document.addEventListener("click", (event) => {
        const openGoalBtn = event.target.closest("[data-open-goal-modal]");
        if (openGoalBtn) {
            event.preventDefault();
            openEditGoalModal(openGoalBtn);
            return;
        }

        const plantCard = event.target.closest("[data-plant-card]");
        if (plantCard) {
            const viewBtn = plantCard.querySelector("[data-plant-view]") || plantCard;
            openPlantDetailsModal(plantCard, viewBtn);
            return;
        }

        const closeBtn = event.target.closest("[data-close-modal]");
        if (closeBtn) {
            const dialog = closeBtn.closest("dialog");
            closeDialog(dialog);
        }
    });

    Object.values(modals).forEach((dialog) => {
        if (!dialog) return;
        dialog.addEventListener("click", (event) => {
            if (event.target === dialog) closeDialog(dialog);
        });
        dialog.addEventListener("cancel", (event) => {
            event.preventDefault();
            closeDialog(dialog);
        });
    });

    // Public API for Member 4 backend integration
    window.GardenModals = {
        registerHooks(customHooks = {}) {
            Object.assign(hooks, customHooks);
        },
        setMonthsData(newMonths = {}, selectKey = null) {
            Object.keys(monthsStore).forEach((k) => delete monthsStore[k]);
            Object.assign(monthsStore, newMonths);
            monthOrder = Object.keys(monthsStore).sort();

            if (monthSelect) {
                monthSelect.innerHTML = "";
                monthOrder
                    .slice()
                    .reverse()
                    .forEach((key) => {
                        const opt = document.createElement("option");
                        opt.value = key;
                        opt.textContent = monthsStore[key].label || key;
                        monthSelect.appendChild(opt);
                    });
            }

            const targetKey =
                selectKey || (monthsStore[activeMonthKey] ? activeMonthKey : monthOrder[monthOrder.length - 1]);
            if (targetKey) renderGardenMonth(targetKey, false);
        },
        selectMonth(monthKey) {
            renderGardenMonth(monthKey, false);
        },
        openEditGoal: openEditGoalModal,
        openPlantDetails(cardOrData, trigger) {
            if (cardOrData instanceof Element) {
                openPlantDetailsModal(cardOrData, trigger);
            }
        },
    };
})();