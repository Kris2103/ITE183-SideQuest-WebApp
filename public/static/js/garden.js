/* Member 2: My Garden Month Navigation, Edit Monthly Goal & Plant Collection Modals */
(() => {
    "use strict";

    if (window.__sqGardenModalsInitialized) return;
    window.__sqGardenModalsInitialized = true;

    const root = document.querySelector("[data-garden-root]");
    if (!root) return;

    const defaultPlantImage = root.dataset.plantImage || "/static/images/growing-plant.svg";
    const currentMonthKey = root.dataset.currentMonth || "2026-12";

    // Default monthly snapshots (Member 4 can override via GardenModals.setMonthsData)
    const monthsStore = {
        "2026-09": {
            key: "2026-09",
            label: "September 2026",
            completed: 15,
            target: 15,
            insights: {
                completed: 15,
                comparison: "12 in August 2026 · Change +25%",
                due: 15,
                rate: "100%",
                rateNote: "15 of 15 due activities completed",
                activeDays: 11,
            },
        },
        "2026-10": {
            key: "2026-10",
            label: "October 2026",
            completed: 20,
            target: 20,
            insights: {
                completed: 20,
                comparison: "15 in September 2026 · Change +33%",
                due: 20,
                rate: "100%",
                rateNote: "20 of 20 due activities completed",
                activeDays: 14,
            },
        },
        "2026-11": {
            key: "2026-11",
            label: "November 2026",
            completed: 12,
            target: 20,
            insights: {
                completed: 12,
                comparison: "20 in October 2026 · Change −40%",
                due: 16,
                rate: "75%",
                rateNote: "12 of 16 due activities completed",
                activeDays: 9,
            },
        },
        "2026-12": {
            key: "2026-12",
            label: "December 2026",
            completed: 12,
            target: 20,
            insights: {
                completed: 12,
                comparison: "12 in November 2026 · Change 0%",
                due: 16,
                rate: "75%",
                rateNote: "12 of 16 due activities completed",
                activeDays: 9,
            },
        },
    };

    let monthOrder = Object.keys(monthsStore).sort();
    let activeMonthKey = monthsStore[currentMonthKey] ? currentMonthKey : monthOrder[monthOrder.length - 1];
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

    function computeStage(completed, target) {
        const safeTarget = Math.max(1, Number(target) || 1);
        const safeCompleted = Math.max(0, Number(completed) || 0);
        const pct = Math.min(100, Math.round((safeCompleted / safeTarget) * 100));

        let stage = "Seed";
        if (pct >= 100) stage = "Bloom";
        else if (pct >= 75) stage = "Budding";
        else if (pct >= 50) stage = "Growing";
        else if (pct >= 25) stage = "Sprout";

        return { pct, stage, safeCompleted, safeTarget };
    }

    function renderGardenMonth(monthKey, shouldEmit = false) {
        const data = monthsStore[monthKey];
        if (!data) return;
        activeMonthKey = monthKey;

        const { pct, stage, safeCompleted, safeTarget } = computeStage(data.completed, data.target);
        const remaining = Math.max(0, safeTarget - safeCompleted);

        // Sync month selector & navigation buttons
        if (monthSelect && monthSelect.value !== monthKey) {
            monthSelect.value = monthKey;
        }
        const idx = monthOrder.indexOf(monthKey);
        if (prevBtn) prevBtn.disabled = idx <= 0;
        if (nextBtn) nextBtn.disabled = idx === -1 || idx >= monthOrder.length - 1;
        if (todayBtn) todayBtn.disabled = monthKey === currentMonthKey;

        // Sync plant progress card
        const stageSummary = root.querySelector("[data-garden-stage-summary]");
        const progressEl = root.querySelector("[data-garden-progress]");
        const completedText = root.querySelector("[data-garden-completed-text]");
        const remainingText = root.querySelector("[data-garden-remaining-text]");
        const goalTargetEl = root.querySelector("[data-garden-goal-target]");

        if (stageSummary) stageSummary.textContent = `${stage} · ${pct}%`;
        if (progressEl) {
            progressEl.max = safeTarget;
            progressEl.value = Math.min(safeCompleted, safeTarget);
            progressEl.textContent = `${pct}%`;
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

        // Sync growth milestones
        const milestoneItems = root.querySelectorAll("[data-garden-milestones] li");
        milestoneItems.forEach((li) => {
            const name = li.dataset.milestoneName || "";
            const threshold = Number(li.dataset.milestoneThreshold || 0);
            const isReached = pct >= threshold;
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

        // Sync Activity Insights header & top metrics when available
        const insightsHeaderSpan = root.querySelector(".garden-insights .adventure-heading span");
        if (insightsHeaderSpan) {
            insightsHeaderSpan.textContent = `${data.label} · Manila time`;
        }
        if (data.insights) {
            const metricDivs = root.querySelectorAll(".garden-insights .insight-metrics > div");
            if (metricDivs[0]) {
                const dd = metricDivs[0].querySelector("dd");
                const sm = metricDivs[0].querySelector("small");
                if (dd) dd.textContent = String(data.insights.completed);
                if (sm && data.insights.comparison) sm.textContent = data.insights.comparison;
            }
            if (metricDivs[1]) {
                const dd = metricDivs[1].querySelector("dd");
                if (dd) dd.textContent = String(data.insights.due);
            }
            if (metricDivs[2]) {
                const dd = metricDivs[2].querySelector("dd");
                const sm = metricDivs[2].querySelector("small");
                if (dd) dd.textContent = data.insights.rate;
                if (sm && data.insights.rateNote) sm.textContent = data.insights.rateNote;
            }
            if (metricDivs[3]) {
                const dd = metricDivs[3].querySelector("dd");
                if (dd) dd.textContent = String(data.insights.activeDays);
            }
        }

        if (shouldEmit) {
            emit("onMonthChange", "sidequest:garden-month-change", {
                month: monthKey,
                label: data.label,
                completed: safeCompleted,
                target: safeTarget,
                stage,
                percentage: pct,
            });
        }
    }

    // Update live preview inside Edit Monthly Goal modal
    function syncGoalModalPreview() {
        if (!goalInput || !goalPreview) return;
        const currentData = monthsStore[activeMonthKey];
        const completed = currentData ? currentData.completed : 0;
        const rawVal = parseInt(goalInput.value, 10);

        document.querySelectorAll("[data-goal-preset]").forEach((btn) => {
            btn.classList.toggle("is-selected", Number(btn.dataset.goalPreset) === rawVal);
        });

        if (!Number.isInteger(rawVal) || rawVal < 1 || rawVal > 200) {
            goalPreview.textContent = "Enter a target between 1 and 200 activities.";
            return;
        }

        const { pct, stage } = computeStage(completed, rawVal);
        const remaining = Math.max(0, rawVal - completed);
        goalPreview.textContent =
            remaining > 0
                ? `With ${completed} completed, a goal of ${rawVal} puts you at ${pct}% (${stage}) with ${remaining} left.`
                : `With ${completed} completed, a goal of ${rawVal} reaches 100% (Bloom)!`;
    }

    function clearGoalError() {
        if (!goalForm) return;
        const field = goalInput ? goalInput.closest(".field") : null;
        const errSpan = goalForm.querySelector('[data-error-for="target"]');
        if (field) field.classList.remove("has-error");
        if (goalInput) goalInput.removeAttribute("aria-invalid");
        if (errSpan) errSpan.textContent = "";
    }

    function openEditGoalModal(trigger) {
        if (!modals.goal || !goalForm || !goalInput) return;
        const data = monthsStore[activeMonthKey];
        if (!data) return;

        clearGoalError();
        const subtitle = modals.goal.querySelector("[data-goal-modal-subtitle]");
        if (subtitle) {
            subtitle.textContent = `Set your completed activities target for ${data.label}.`;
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
        const completed = Number(card.dataset.plantCompleted || 20);
        const target = Number(card.dataset.plantTarget || 20);
        const summary =
            card.dataset.plantSummary ||
            `Completed your monthly goal in ${month} to collect a ${name}.`;
        const image = card.dataset.plantImage || defaultPlantImage;

        const imgEl = document.getElementById("plant-detail-image");
        const nameEl = document.getElementById("plant-detail-name");
        const stageEl = document.getElementById("plant-detail-stage");
        const monthEl = document.getElementById("plant-detail-month");
        const progressEl = document.getElementById("plant-detail-progress");
        const summaryEl = document.getElementById("plant-detail-summary");

        if (imgEl) imgEl.src = image;
        if (nameEl) nameEl.textContent = name;
        if (stageEl) stageEl.textContent = "Bloom · 100%";
        if (monthEl) monthEl.textContent = month;
        if (progressEl) progressEl.textContent = `${completed} of ${target} activities`;
        if (summaryEl) summaryEl.textContent = summary;

        openDialog(modals.plant, trigger);
        emit("onViewPlant", "sidequest:garden-plant-view", {
            name,
            month,
            date,
            completed,
            target,
        });
    }

    // Month Navigation Listeners
    if (prevBtn) {
        prevBtn.addEventListener("click", () => {
            const idx = monthOrder.indexOf(activeMonthKey);
            if (idx > 0) renderGardenMonth(monthOrder[idx - 1], true);
        });
    }

    if (nextBtn) {
        nextBtn.addEventListener("click", () => {
            const idx = monthOrder.indexOf(activeMonthKey);
            if (idx !== -1 && idx < monthOrder.length - 1) {
                renderGardenMonth(monthOrder[idx + 1], true);
            }
        });
    }

    if (todayBtn) {
        todayBtn.addEventListener("click", () => {
            if (monthsStore[currentMonthKey]) {
                renderGardenMonth(currentMonthKey, true);
            }
        });
    }

    if (monthSelect) {
        monthSelect.addEventListener("change", () => {
            renderGardenMonth(monthSelect.value, true);
        });
    }

    // Goal Modal Input & Preset Listeners
    if (goalInput) {
        goalInput.addEventListener("input", () => {
            clearGoalError();
            syncGoalModalPreview();
        });
    }

    if (goalForm) {
        goalForm.addEventListener("submit", (event) => {
            event.preventDefault();
            const parsed = parseInt(goalInput.value, 10);
            if (!Number.isInteger(parsed) || parsed < 1 || parsed > 200) {
                const field = goalInput.closest(".field");
                const errSpan = goalForm.querySelector('[data-error-for="target"]');
                if (field) field.classList.add("has-error");
                goalInput.setAttribute("aria-invalid", "true");
                if (errSpan) errSpan.textContent = "Please enter a goal between 1 and 200.";
                goalInput.focus();
                return;
            }

            const data = monthsStore[activeMonthKey];
            if (data) {
                const previousTarget = data.target;
                data.target = parsed;
                renderGardenMonth(activeMonthKey, false);
                emit("onUpdateGoal", "sidequest:garden-goal-update", {
                    month: activeMonthKey,
                    label: data.label,
                    previousTarget,
                    target: parsed,
                    completed: data.completed,
                });
            }

            closeDialog(modals.goal);
        });
    }

    // Click delegation for Edit Goal button, Goal Presets, Plant View Details, and Modal Close buttons
    document.addEventListener("click", (event) => {
        const openGoalBtn = event.target.closest("[data-open-goal-modal]");
        if (openGoalBtn) {
            event.preventDefault();
            openEditGoalModal(openGoalBtn);
            return;
        }

        const presetBtn = event.target.closest("[data-goal-preset]");
        if (presetBtn && goalInput) {
            goalInput.value = presetBtn.dataset.goalPreset;
            clearGoalError();
            syncGoalModalPreview();
            return;
        }

        const plantViewBtn = event.target.closest("[data-plant-view]");
        if (plantViewBtn) {
            const card = plantViewBtn.closest("[data-plant-card]");
            if (card) openPlantDetailsModal(card, plantViewBtn);
            return;
        }

        const closeBtn = event.target.closest("[data-close-modal]");
        if (closeBtn) {
            const dialog = closeBtn.closest("dialog");
            closeDialog(dialog);
        }
    });

    // Backdrop click & Escape key for Garden modals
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

    // Initialize initial button states
    renderGardenMonth(activeMonthKey, false);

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

            const targetKey = selectKey || (monthsStore[activeMonthKey] ? activeMonthKey : monthOrder[monthOrder.length - 1]);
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