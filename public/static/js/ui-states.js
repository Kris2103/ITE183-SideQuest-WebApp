/* Member 2 — Task #7: Password Visibility Toggle, Form Validation, Toasts, Loading & Empty States */
(() => {
    "use strict";

    if (window.__sqUiStatesInitialized) return;
    window.__sqUiStatesInitialized = true;

    const ICONS = {
        eye: `<svg class="sq-icon-show" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.8-7 10-7 10 7 10 7-3.8 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`,
        eyeOff: `<svg class="sq-icon-hide" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.7 5.1A10.7 10.7 0 0 1 12 5c6.2 0 10 7 10 7a16.8 16.8 0 0 1-3.2 4.1"/><path d="M6.6 6.6A17 17 0 0 0 2 12s3.8 7 10 7a10.4 10.4 0 0 0 5.4-1.5"/><path d="M14.1 14.1a3 3 0 0 1-4.2-4.2"/><path d="m2 2 20 20"/></svg>`,
        success: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.2 4.2L19 7"/></svg>`,
        error: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>`,
        warning: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/></svg>`,
        info: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/></svg>`,
        calendar: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>`,
        list: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>`,
        search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`,
        plant: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20V10"/><path d="M12 13c-3.5 0-6-2.2-6-5.5 3.3 0 6 2 6 5.5Z"/><path d="M12 10c0-3.5 2.7-5.5 6-5.5 0 3.3-2.5 5.5-6 5.5Z"/></svg>`,
        bell: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/></svg>`,
        inbox: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1Z"/></svg>`,
    };

    const CUSTOM_VALIDATION_IDS = new Set([
        "profile-photo-form",
        "edit-profile-form",
    ]);

    const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    const MAX_TOASTS = 4;
    const recentToasts = new Map();
    const loadingButtonSnapshots = new WeakMap();
    const touchedFields = new WeakSet();
    let errorIdCounter = 0;

    /* =====================================================================
     * 1. PASSWORD VISIBILITY TOGGLE
     * ===================================================================== */
    function initPasswordToggles(scope = document) {
        const inputs = scope.querySelectorAll('input[type="password"]');
        inputs.forEach((input) => {
            if (input.hasAttribute("data-no-password-toggle")) return;
            if (input.closest(".sq-password-field")) return;

            const wrapper = document.createElement("div");
            wrapper.className = "sq-password-field";

            input.parentNode.insertBefore(wrapper, input);
            wrapper.appendChild(input);

            const toggleBtn = document.createElement("button");
            toggleBtn.type = "button";
            toggleBtn.className = "sq-password-toggle";
            toggleBtn.setAttribute("aria-label", "Show password");
            toggleBtn.setAttribute("aria-pressed", "false");
            toggleBtn.setAttribute("title", "Show password");
            toggleBtn.innerHTML = ICONS.eye + ICONS.eyeOff;

            toggleBtn.addEventListener("click", () => {
                const isShowing = input.type === "text";
                input.type = isShowing ? "password" : "text";
                toggleBtn.setAttribute("aria-pressed", String(!isShowing));
                const nextLabel = isShowing ? "Show password" : "Hide password";
                toggleBtn.setAttribute("aria-label", nextLabel);
                toggleBtn.setAttribute("title", nextLabel);
                input.focus({ preventScroll: true });
            });

            wrapper.appendChild(toggleBtn);

            if (input.form && !input.form.__sqPasswordResetBound) {
                input.form.__sqPasswordResetBound = true;
                input.form.addEventListener("reset", () => {
                    input.form.querySelectorAll(".sq-password-field").forEach((field) => {
                        const pwInput = field.querySelector("input");
                        const btn = field.querySelector(".sq-password-toggle");
                        if (pwInput) pwInput.type = "password";
                        if (btn) {
                            btn.setAttribute("aria-pressed", "false");
                            btn.setAttribute("aria-label", "Show password");
                            btn.setAttribute("title", "Show password");
                        }
                    });
                });
            }
        });
    }

    /* =====================================================================
     * 2. FORM VALIDATION
     * ===================================================================== */
    function shouldAutoValidate(form) {
        if (!form || form.tagName !== "FORM") return false;
        if (form.hasAttribute("data-custom-validation") || form.hasAttribute("data-native-validation")) {
            return false;
        }
        if (CUSTOM_VALIDATION_IDS.has(form.id)) return false;
        if (form.hasAttribute("data-validate")) return true;

        // Auto-enhance auth & data-rule forms
        return Boolean(
            form.querySelector('input[type="password"], input[type="email"], [data-match], [data-after-field]')
        );
    }

    function getFieldLabel(input) {
        const custom = input.getAttribute("data-label");
        if (custom) return custom.trim();
        if (input.id) {
            const label = document.querySelector(`label[for="${CSS.escape(input.id)}"]`);
            if (label) {
                return label.textContent.replace(/\*/g, "").trim();
            }
        }
        if (input.name) {
            const cleaned = input.name.replace(/[_-]+/g, " ").trim();
            return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
        }
        return "This field";
    }

    function findOrCreateErrorEl(input) {
        const form = input.form || input.closest("form");
        if (form && input.name) {
            const existing = form.querySelector(`[data-error-for="${CSS.escape(input.name)}"]`);
            if (existing) {
                if (!existing.id) existing.id = `sq-err-${++errorIdCounter}`;
                return existing;
            }
        }

        const fieldContainer = input.closest(".field, .form-group") || input.parentElement;
        if (fieldContainer) {
            const localErr = fieldContainer.querySelector(".sq-error");
            if (localErr) {
                if (!localErr.id) localErr.id = `sq-err-${++errorIdCounter}`;
                return localErr;
            }
        }

        const errEl = document.createElement("span");
        errEl.className = "sq-error";
        errEl.id = `sq-err-${++errorIdCounter}`;
        errEl.setAttribute("role", "alert");
        if (input.name) errEl.dataset.errorFor = input.name;

        const anchor = input.closest(".sq-password-field") || input;
        anchor.insertAdjacentElement("afterend", errEl);
        return errEl;
    }

    function setFieldError(input, message) {
        if (!input) return;
        const field = input.closest(".field, .form-group");
        const errEl = findOrCreateErrorEl(input);

        if (field) {
            field.classList.add("has-error");
            field.classList.remove("is-valid");
        }
        input.classList.add("is-invalid");
        input.classList.remove("is-valid");
        input.setAttribute("aria-invalid", "true");

        const described = new Set((input.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean));
        described.add(errEl.id);
        input.setAttribute("aria-describedby", Array.from(described).join(" "));

        errEl.textContent = message;
        errEl.hidden = false;
    }

    function clearFieldError(input, markValid = false) {
        if (!input) return;
        const field = input.closest(".field, .form-group");
        const form = input.form || input.closest("form");
        const errEl =
            (form && input.name && form.querySelector(`[data-error-for="${CSS.escape(input.name)}"]`)) ||
            (field && field.querySelector(".sq-error"));

        if (field) {
            field.classList.remove("has-error");
            field.classList.toggle("is-valid", markValid && Boolean(String(input.value || "").trim()));
        }
        input.classList.remove("is-invalid");
        input.classList.toggle("is-valid", markValid && Boolean(String(input.value || "").trim()));
        input.removeAttribute("aria-invalid");

        if (errEl) {
            errEl.textContent = "";
            errEl.hidden = true;
        }
    }

    function getValidationError(input) {
        if (!input || input.disabled || input.type === "hidden" || input.type === "submit" || input.type === "button") {
            return "";
        }

        const label = getFieldLabel(input);
        const rawValue = input.type === "password" ? input.value : String(input.value || "").trim();

        if (input.type === "checkbox" || input.type === "radio") {
            if (input.required && !input.checked) {
                return input.dataset.requiredMessage || `Please check ${label.toLowerCase()}.`;
            }
            return "";
        }

        if (input.required && !rawValue) {
            return input.dataset.requiredMessage || `${label} is required.`;
        }

        if (!rawValue) return "";

        if (input.type === "email" && !EMAIL_REGEX.test(rawValue)) {
            return input.dataset.emailMessage || "Please enter a valid email address.";
        }

        const minLenAttr = input.getAttribute("minlength");
        if (minLenAttr && rawValue.length < Number(minLenAttr)) {
            return `${label} must be at least ${minLenAttr} characters.`;
        }

        const maxLenAttr = input.getAttribute("maxlength");
        if (maxLenAttr && rawValue.length > Number(maxLenAttr)) {
            return `${label} must be ${maxLenAttr} characters or fewer.`;
        }

        const pattern = input.getAttribute("pattern");
        if (pattern) {
            try {
                const regex = new RegExp(`^(?:${pattern})$`);
                if (!regex.test(rawValue)) {
                    return input.dataset.patternMessage || `${label} format is invalid.`;
                }
            } catch (_) {
                // Ignore malformed regex attribute
            }
        }

        const matchSelector = input.getAttribute("data-match");
        if (matchSelector) {
            const form = input.form || document;
            const target = form.querySelector(matchSelector);
            if (target && input.value !== target.value) {
                return input.dataset.matchMessage || "Values do not match.";
            }
        }

        const afterSelector = input.getAttribute("data-after-field");
        if (afterSelector && input.value) {
            const form = input.form || document;
            const startInput = form.querySelector(afterSelector);
            if (startInput && startInput.value && input.value < startInput.value) {
                return input.dataset.afterMessage || `${label} cannot be earlier than ${getFieldLabel(startInput).toLowerCase()}.`;
            }
        }

        return "";
    }

    function validateField(input, markValid = false) {
        const message = getValidationError(input);
        if (message) {
            setFieldError(input, message);
            return false;
        }
        clearFieldError(input, markValid);
        return true;
    }

    function validateForm(form) {
        if (!form) return true;
        const fields = Array.from(form.querySelectorAll("input, select, textarea"));
        let firstInvalid = null;

        fields.forEach((field) => {
            touchedFields.add(field);
            if (!validateField(field, false) && !firstInvalid) {
                firstInvalid = field;
            }
        });

        if (firstInvalid) {
            firstInvalid.focus();
            return false;
        }
        return true;
    }

    function initFormValidation(scope = document) {
        const forms = scope.querySelectorAll("form");
        forms.forEach((form) => {
            if (!shouldAutoValidate(form) || form.__sqValidationBound) return;
            form.__sqValidationBound = true;
            form.setAttribute("novalidate", "novalidate");

            const fields = form.querySelectorAll("input, select, textarea");
            fields.forEach((field) => {
                field.addEventListener("blur", () => {
                    if (field.value || touchedFields.has(field)) {
                        touchedFields.add(field);
                        validateField(field, true);
                    }
                });

                field.addEventListener("input", () => {
                    if (touchedFields.has(field) || field.classList.contains("is-invalid")) {
                        validateField(field, false);
                    }
                    // Keep any confirm field synced when primary value changes
                    if (field.id) {
                        form.querySelectorAll(`[data-match="#${CSS.escape(field.id)}"]`).forEach((confirmEl) => {
                            if (confirmEl.value || touchedFields.has(confirmEl)) {
                                validateField(confirmEl, false);
                            }
                        });
                    }
                });

                field.addEventListener("change", () => {
                    if (touchedFields.has(field) || field.classList.contains("is-invalid")) {
                        validateField(field, false);
                    }
                });
            });
        });
    }

    /* =====================================================================
     * 3. TOAST NOTIFICATIONS
     * ===================================================================== */
    function getToastRegion() {
        let region = document.getElementById("sq-toast-region");
        if (!region) {
            region = document.createElement("div");
            region.id = "sq-toast-region";
            region.className = "sq-toast-region";
            region.setAttribute("role", "region");
            region.setAttribute("aria-label", "Notifications");
            region.setAttribute("aria-live", "polite");
            region.setAttribute("aria-atomic", "false");
            document.body.appendChild(region);
        }
        return region;
    }

    function dismissToast(toast) {
        if (!toast || toast.dataset.dismissing === "true") return;
        toast.dataset.dismissing = "true";
        if (toast.__sqTimer) {
            clearTimeout(toast.__sqTimer);
            toast.__sqTimer = null;
        }
        toast.classList.remove("is-visible");
        toast.classList.add("is-leaving");

        const reduceMotion = document.documentElement.getAttribute("data-reduce-motion") === "true";
        setTimeout(() => toast.remove(), reduceMotion ? 0 : 220);
    }

    function showToast(options = {}) {
        const opts = typeof options === "string" ? { message: options } : options;
        const type = ["success", "error", "warning", "info"].includes(opts.type) ? opts.type : "info";
        const defaultDuration = type === "error" ? 6000 : 4000;
        const duration = typeof opts.duration === "number" ? opts.duration : defaultDuration;

        const region = getToastRegion();
        const titleText = opts.title ? String(opts.title) : "";
        const messageText = opts.message ? String(opts.message) : "";
        const dedupeKey = opts.key ? String(opts.key) : `${type}|${titleText}|${messageText}`;
        const now = Date.now();

        const matches = Array.from(region.querySelectorAll(".sq-toast")).filter(
            (el) => el.dataset.toastKey === dedupeKey
        );
        const activeMatch = matches.find((el) => el.dataset.dismissing !== "true");

        // Ignore duplicate triggers for the same toast within 300ms
        if (activeMatch && now - (recentToasts.get(dedupeKey) || 0) < 300) {
            return activeMatch;
        }
        recentToasts.set(dedupeKey, now);

        // Remove any matching toast immediately so identical cards never stack
        matches.forEach((el) => {
            if (el.__sqTimer) {
                clearTimeout(el.__sqTimer);
                el.__sqTimer = null;
            }
            el.remove();
        });

        const existingToasts = region.querySelectorAll(".sq-toast");
        if (existingToasts.length >= MAX_TOASTS) {
            dismissToast(existingToasts[0]);
        }

        const toast = document.createElement("div");
        toast.className = `sq-toast sq-toast--${type}`;
        toast.dataset.toastKey = dedupeKey;
        toast.setAttribute("role", type === "error" ? "alert" : "status");

        const iconWrap = document.createElement("span");
        iconWrap.className = "sq-toast-icon";
        iconWrap.innerHTML = ICONS[type] || ICONS.info;

        const body = document.createElement("div");
        body.className = "sq-toast-body";

        if (opts.title) {
            const titleEl = document.createElement("p");
            titleEl.className = "sq-toast-title";
            titleEl.textContent = String(opts.title);
            body.appendChild(titleEl);
        }

        if (opts.message) {
            const msgEl = document.createElement("p");
            msgEl.className = "sq-toast-message";
            msgEl.textContent = String(opts.message);
            body.appendChild(msgEl);
        }

        if (opts.actionLabel && typeof opts.onAction === "function") {
            const actionBtn = document.createElement("button");
            actionBtn.type = "button";
            actionBtn.className = "sq-toast-action";
            actionBtn.textContent = String(opts.actionLabel);
            actionBtn.addEventListener("click", () => {
                opts.onAction();
                dismissToast(toast);
            });
            body.appendChild(actionBtn);
        }

        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "sq-toast-close";
        closeBtn.setAttribute("aria-label", "Dismiss notification");
        closeBtn.textContent = "×";
        closeBtn.addEventListener("click", () => dismissToast(toast));

        toast.append(iconWrap, body, closeBtn);

        let remaining = duration;
        let startedAt = 0;

        const startTimer = () => {
            if (duration <= 0) return;
            startedAt = Date.now();
            toast.__sqTimer = setTimeout(() => dismissToast(toast), remaining);
        };

        const pauseTimer = () => {
            if (!toast.__sqTimer) return;
            clearTimeout(toast.__sqTimer);
            toast.__sqTimer = null;
            remaining = Math.max(0, remaining - (Date.now() - startedAt));
        };

        if (duration > 0) {
            const progress = document.createElement("span");
            progress.className = "sq-toast-progress";
            progress.style.animationDuration = `${duration}ms`;
            toast.appendChild(progress);
            toast.addEventListener("mouseenter", pauseTimer);
            toast.addEventListener("mouseleave", startTimer);
            toast.addEventListener("focusin", pauseTimer);
            toast.addEventListener("focusout", startTimer);
        }

        region.appendChild(toast);
        requestAnimationFrame(() => toast.classList.add("is-visible"));
        startTimer();
        return toast;
    }

    function consumeFlaskFlashToasts() {
        document.querySelectorAll("[data-flash-toast]").forEach((el) => {
            const rawCat = (el.dataset.flashCategory || "info").toLowerCase();
            const map = { danger: "error", error: "error", success: "success", warning: "warning", info: "info", message: "info" };
            const message = el.textContent.trim();
            if (message) {
                showToast({ type: map[rawCat] || "info", message });
            }
            el.remove();
        });
    }

    /* =====================================================================
     * 4. LOADING STATES
     * ===================================================================== */
    function setButtonLoading(button, isLoading, loadingText = "") {
        if (!button) return;

        if (isLoading) {
            if (button.classList.contains("is-loading")) return;
            loadingButtonSnapshots.set(button, {
                html: button.innerHTML,
                disabled: button.disabled,
                width: button.style.minWidth,
            });

            if (button.offsetWidth) {
                button.style.minWidth = `${button.offsetWidth}px`;
            }

            const label = loadingText || button.dataset.loadingText || button.textContent.trim() || "Loading...";
            button.disabled = true;
            button.setAttribute("aria-busy", "true");
            button.classList.add("is-loading");
            button.innerHTML = "";

            const spinner = document.createElement("span");
            spinner.className = "sq-spinner";
            spinner.setAttribute("aria-hidden", "true");

            const textSpan = document.createElement("span");
            textSpan.textContent = label;

            button.append(spinner, textSpan);
        } else {
            const snapshot = loadingButtonSnapshots.get(button);
            if (!snapshot) {
                button.classList.remove("is-loading");
                button.removeAttribute("aria-busy");
                button.disabled = false;
                return;
            }
            button.innerHTML = snapshot.html;
            button.disabled = snapshot.disabled;
            button.style.minWidth = snapshot.width;
            button.removeAttribute("aria-busy");
            button.classList.remove("is-loading");
            loadingButtonSnapshots.delete(button);
        }
    }

    function setContainerLoading(container, isLoading, label = "Loading...") {
        if (!container) return;
        const existing = container.querySelector(":scope > .sq-loading-overlay");

        if (isLoading) {
            container.classList.add("sq-loading-host");
            container.setAttribute("aria-busy", "true");
            if (existing) return;

            const overlay = document.createElement("div");
            overlay.className = "sq-loading-overlay";
            overlay.setAttribute("role", "status");

            const spinner = document.createElement("span");
            spinner.className = "sq-spinner sq-spinner--lg";
            spinner.setAttribute("aria-hidden", "true");

            const text = document.createElement("span");
            text.textContent = label;

            overlay.append(spinner, text);
            container.appendChild(overlay);
        } else {
            container.removeAttribute("aria-busy");
            if (existing) existing.remove();
        }
    }

    function resetAllLoadingButtons() {
        document.querySelectorAll("button.is-loading, .button.is-loading").forEach((btn) => {
            setButtonLoading(btn, false);
        });
    }

    /* =====================================================================
     * 5. EMPTY STATES
     * ===================================================================== */
    function renderEmptyState(container, options = {}) {
        if (!container) return null;

        const wrapper = document.createElement("div");
        wrapper.className = `sq-empty-state${options.compact ? " sq-empty-state--compact" : ""}`;

        const iconWrap = document.createElement("span");
        iconWrap.className = "sq-empty-state-icon";
        iconWrap.innerHTML = ICONS[options.icon] || ICONS.inbox;

        const titleEl = document.createElement("h3");
        titleEl.className = "sq-empty-state-title";
        titleEl.textContent = options.title || "Nothing here yet";

        wrapper.append(iconWrap, titleEl);

        if (options.message) {
            const msgEl = document.createElement("p");
            msgEl.className = "sq-empty-state-message";
            msgEl.textContent = options.message;
            wrapper.appendChild(msgEl);
        }

        if (options.actionLabel && typeof options.onAction === "function") {
            const actions = document.createElement("div");
            actions.className = "sq-empty-state-actions";

            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = options.secondaryAction ? "button button--secondary" : "button";
            btn.textContent = options.actionLabel;
            btn.addEventListener("click", options.onAction);

            actions.appendChild(btn);
            wrapper.appendChild(actions);
        }

        container.innerHTML = "";
        container.appendChild(wrapper);
        return wrapper;
    }

    /* =====================================================================
     * GLOBAL EVENT WIRING
     * ===================================================================== */
    // Run validation & button loading states on standard form submissions
    document.addEventListener("submit", (event) => {
        const form = event.target;
        if (!(form instanceof HTMLFormElement)) return;
        if (event.defaultPrevented) return;

        if (shouldAutoValidate(form) && !validateForm(form)) {
            event.preventDefault();
            return;
        }

        if (form.hasAttribute("data-no-loading")) return;

        const submitBtn =
            event.submitter ||
            form.querySelector('button[type="submit"], input[type="submit"]');
        if (submitBtn && submitBtn.tagName === "BUTTON") {
            setButtonLoading(submitBtn, true, form.dataset.loadingText || submitBtn.dataset.loadingText || "");
        }
    });

    // Restore buttons if the user navigates back (bfcache)
    window.addEventListener("pageshow", resetAllLoadingButtons);

    // SideQuest custom event toast integrations
    document.addEventListener("sidequest:toast", (e) => {
        if (e.detail) showToast(e.detail);
    });

    document.addEventListener("sidequest:activity-toggle-complete", (e) => {
        const isDone = e.detail?.status === "completed";
        const restoredLabel = e.detail?.status === "in_progress" ? "in progress" : "scheduled";
        showToast({
            type: isDone ? "success" : "info",
            title: isDone ? "Activity completed" : "Marked incomplete",
            message: isDone
                ? "Nice progress toward your monthly goal."
                : `Activity moved back to ${restoredLabel}.`,
        });
    });

    document.addEventListener("sidequest:activity-toggle-complete", (e) => {
    const isDone = e.detail?.status === "completed";
    const restoredLabel = e.detail?.status === "in_progress" ? "in progress" : "scheduled";
    showToast({
        type: isDone ? "success" : "info",
        title: isDone ? "Activity completed" : "Marked incomplete",
        message: isDone
            ? "Nice progress toward your monthly goal."
            : `Activity moved back to ${restoredLabel}.`,
    });
});

    document.addEventListener("sidequest:activity-update", () => {
        showToast({ type: "success", title: "Changes saved", message: "Your activity has been updated." });
    });

    document.addEventListener("sidequest:activity-delete", () => {
        showToast({ type: "info", title: "Activity removed", message: "The activity was deleted from your list." });
    });

    document.addEventListener("sidequest:profile-update", () => {
        showToast({ type: "success", title: "Profile updated", message: "Your profile details were saved." });
    });

    document.addEventListener("sidequest:profile-photo-upload", () => {
        showToast({ type: "success", title: "Photo updated", message: "Your new profile picture is now active." });
    });

    document.addEventListener("sidequest:profile-avatar-select", (e) => {
        const raw = e.detail?.avatar ? String(e.detail.avatar) : "avatar";
        const label = raw.charAt(0).toUpperCase() + raw.slice(1);
        showToast({ type: "success", title: "Avatar selected", message: `Profile picture updated to ${label}.` });
    });

    document.addEventListener("sidequest:profile-photo-remove", () => {
        showToast({ type: "info", title: "Picture removed", message: "Your profile picture was cleared." });
    });

    document.addEventListener("sidequest:theme-change", (e) => {
        const raw = e.detail?.theme || "light";
        const label = raw.charAt(0).toUpperCase() + raw.slice(1);
        showToast({ type: "info", title: "Theme updated", message: `Switched to ${label} mode.` });
    });

    document.addEventListener("sidequest:preferences-change", () => {
        showToast({ type: "info", title: "Preferences updated", message: "Your settings were saved." });
    });

    function init() {
        initPasswordToggles(document);
        initFormValidation(document);
        consumeFlaskFlashToasts();
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }

    // Public API for templates & Members 4/5
    window.SideQuestUI = {
        initPasswordToggles,
        initFormValidation,
        validateForm,
        validateField,
        setFieldError,
        clearFieldError,
        showToast,
        dismissToast,
        setButtonLoading,
        setContainerLoading,
        renderEmptyState,
    };

    if (!window.showToast) {
        window.showToast = showToast;
    }
})();