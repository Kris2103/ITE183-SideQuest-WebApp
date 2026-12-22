/* Member 2: Profile & Settings UI (Theme Picker, Preferences, Avatar & Edit Profile Modals) + Member 5 Hooks */
(() => {
    "use strict";

    if (window.__sqProfileModalsInitialized) return;
    window.__sqProfileModalsInitialized = true;

    const root = document.querySelector("[data-profile-root]");
    if (!root) return;

    const THEME_STORAGE_KEY = "sidequest-theme";
    const {
        svgs: AVATAR_SVGS,
        presetColors: AVATAR_PRESET_COLORS,
        colors: AVATAR_COLOR_STYLES,
    } = window.SideQuestAvatars;

    let savedTheme = "";
    try {
        savedTheme = localStorage.getItem(THEME_STORAGE_KEY) || "";
    } catch (_) {
        savedTheme = "";
    }

    // The account supplies the saved preferences.
    const savedPrefs = JSON.parse(root.dataset.preferences || "{}");

    const state = {
        displayName: (root.dataset.displayName || "Student adventurer").trim(),
        email: (root.dataset.email || "alex.rivera@example.com").trim(),
        favoriteBadge: (root.dataset.favoriteBadge || "Curious Explorer").trim(),
        tagline: (root.dataset.tagline || "Growing at my own pace").trim(),
        bio: (root.dataset.bio || "").trim(),
        avatarUrl: (root.dataset.avatarUrl || "").trim(),
        avatarPreset: (root.dataset.avatarPreset || "").trim(),
        avatarColor: (root.dataset.avatarColor || "forest").trim() || "forest",
        theme: ["light", "dark", "cozy", "system"].includes(savedTheme)
            ? savedTheme
            : (root.dataset.theme || "light").trim(),
        preferences: {
            deadline_reminders: savedPrefs.deadline_reminders !== false,
            goal_reminders: savedPrefs.goal_reminders !== false,
            reduce_motion: Boolean(savedPrefs.reduce_motion),
        },
    };

    const modals = {
        photo: document.getElementById("profile-photo-modal"),
        profile: document.getElementById("edit-profile-modal"),
    };

    const themeCards = Array.from(document.querySelectorAll("[data-theme-card]"));
    const prefToggles = Array.from(document.querySelectorAll("[data-pref-toggle]"));

    const photoForm = document.getElementById("profile-photo-form");
    const photoInput = document.getElementById("profile-photo-input");
    const choosePhotoBtn = document.getElementById("choose-photo-trigger");
    const removePhotoBtn = document.getElementById("remove-profile-photo-btn");
    const uploadThumbBox = document.getElementById("photo-upload-preview");
    const previewImg = document.getElementById("photo-preview-img");
    const avatarOptionBtns = Array.from(document.querySelectorAll("[data-avatar-option]"));
    const DEFAULT_ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
    const DEFAULT_MAX_PHOTO_MB = 2;

    const allowedPhotoTypes = (photoInput?.dataset.allowedTypes || "")
        .split(",")
        .map((type) => type.trim().toLowerCase())
        .filter(Boolean);
    const ALLOWED_PHOTO_TYPES = allowedPhotoTypes.length ? allowedPhotoTypes : DEFAULT_ALLOWED_TYPES;

    const parsedMaxMb = Number(photoInput?.dataset.maxPhotoMb || root.dataset.maxPhotoMb);
    const MAX_PHOTO_MB = Number.isFinite(parsedMaxMb) && parsedMaxMb > 0 ? parsedMaxMb : DEFAULT_MAX_PHOTO_MB;
    const MAX_PHOTO_BYTES = MAX_PHOTO_MB * 1024 * 1024;

    function formatAllowedTypesLabel(types) {
        const labels = {
            "image/jpeg": "JPG",
            "image/jpg": "JPG",
            "image/png": "PNG",
            "image/webp": "WebP",
            "image/gif": "GIF",
        };
        return Array.from(new Set(types.map((t) => labels[t] || t.replace("image/", "").toUpperCase()))).join(", ");
    }
    

    const profileForm = document.getElementById("edit-profile-form");
    const usernameInput = document.getElementById("edit-profile-username");
    const bioInput = document.getElementById("edit-profile-bio");
    const colorSelect = document.getElementById("edit-profile-color");
    const editToPhotoBtn = document.getElementById("edit-to-photo-btn");

    const systemDarkMedia = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;

    let lastTrigger = null;
    let draftPhotoUrl = "";
    let draftPhotoFile = null;
    let draftPreset = "";
    let objectUrlToRevoke = "";

    // Member 5 backend hooks
    const hooks = {
        onUpdateProfile: null,
        onUploadPhoto: null,
        onSelectAvatar: null,
        onRemovePhoto: null,
        onThemeChange: null,
        onPreferencesChange: null,
    };

    // Wait for the hook to save, then announce the change. Rejects if saving fails.
    async function emit(hookName, eventName, detail) {
        const saved = typeof hooks[hookName] === "function" ? await hooks[hookName](detail) : null;
        document.dispatchEvent(new CustomEvent(eventName, { detail }));
        return saved;
    }

    function showSaveError(title, error) {
        window.SideQuestUI?.showToast({ type: "error", title, message: error.message });
    }

    // Keep the dialog open with its message when a save fails.
    async function submitForm(form, errorField, save) {
        const button = form.querySelector('button[type="submit"]');
        clearFieldError(form, errorField);
        button.disabled = true;
        try {
            await save();
        } catch (error) {
            setFieldError(form, errorField, error.message);
        } finally {
            button.disabled = false;
        }
    }

    /* ---------- Appearance Theme Picker ---------- */
    function resolveEffectiveTheme(choice) {
        if (choice === "system") {
            return systemDarkMedia && systemDarkMedia.matches ? "dark" : "light";
        }
        return ["light", "dark", "cozy"].includes(choice) ? choice : "light";
    }

    function applyTheme(choice, shouldEmit = false) {
        const normalized = ["light", "dark", "cozy", "system"].includes(choice) ? choice : "light";
        const effective = resolveEffectiveTheme(normalized);
        state.theme = normalized;

        document.documentElement.setAttribute("data-theme", effective);
        document.documentElement.classList.toggle("dark", effective === "dark");
        document.body.classList.toggle("dark-theme", effective === "dark");

        try {
            localStorage.setItem(THEME_STORAGE_KEY, normalized);
        } catch (_) {
            // ignore storage restrictions
        }

        themeCards.forEach((card) => {
            const isSelected = card.dataset.themeCard === normalized;
            card.classList.toggle("is-selected", isSelected);
            card.setAttribute("aria-checked", String(isSelected));
            const status = card.querySelector("[data-theme-status]");
            if (status) status.textContent = isSelected ? "Selected" : "Choose appearance";
        });

        if (shouldEmit) {
            emit("onThemeChange", "sidequest:theme-change", {
                theme: normalized,
                effectiveTheme: effective,
            }).catch((error) => showSaveError("Theme changed on this device only", error));
        }
    }

    themeCards.forEach((card) => {
        card.addEventListener("click", () => {
            applyTheme(card.dataset.themeCard, true);
        });
    });

    if (systemDarkMedia && typeof systemDarkMedia.addEventListener === "function") {
        systemDarkMedia.addEventListener("change", () => {
            if (state.theme === "system") {
                applyTheme("system", false);
            }
        });
    }

    /* ---------- Preferences Toggles ---------- */
    function applyPreferences() {
        document.documentElement.setAttribute(
            "data-reduce-motion",
            state.preferences.reduce_motion ? "true" : "false"
        );

        prefToggles.forEach((input) => {
            const key = input.dataset.prefToggle;
            if (key in state.preferences) {
                input.checked = Boolean(state.preferences[key]);
            }
        });
    }

    prefToggles.forEach((input) => {
        input.addEventListener("change", () => {
            const key = input.dataset.prefToggle;
            if (key) {
                const enabled = input.checked;
                state.preferences[key] = enabled;
                applyPreferences();
                emit("onPreferencesChange", "sidequest:preferences-change", { [key]: enabled }).catch(
                    (error) => {
                        state.preferences[key] = !enabled;
                        applyPreferences();
                        showSaveError("Preference not saved", error);
                    }
                );
            }
        });
    });

    /* ---------- Avatar & Profile Visual Sync ---------- */
    function getInitials(name) {
        const parts = String(name || "")
            .trim()
            .split(/\s+/)
            .filter(Boolean);
        if (parts.length === 0) return "SA";
        if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
        return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }

    function revokeTempUrl() {
        if (objectUrlToRevoke) {
            URL.revokeObjectURL(objectUrlToRevoke);
            objectUrlToRevoke = "";
        }
    }

    function applyAvatarVisual(containerEl, imgEl, iconEl, initialsEl, options) {
        const effectiveColorKey =
            !options.photoUrl && options.preset && AVATAR_PRESET_COLORS[options.preset]
                ? options.color || AVATAR_PRESET_COLORS[options.preset]
                : options.color || "forest";
        const colorScheme = AVATAR_COLOR_STYLES[effectiveColorKey] || AVATAR_COLOR_STYLES.forest;

        if (containerEl) {
            containerEl.style.backgroundColor = colorScheme.bg;
            containerEl.style.color = colorScheme.fg;
        }

        if (options.photoUrl) {
            if (imgEl) {
                imgEl.src = options.photoUrl;
                imgEl.alt = `${options.name} profile photo`;
                imgEl.hidden = false;
            }
            if (iconEl) {
                iconEl.innerHTML = "";
                iconEl.hidden = true;
            }
            if (initialsEl) initialsEl.hidden = true;
        } else if (options.preset && AVATAR_SVGS[options.preset]) {
            if (imgEl) {
                imgEl.removeAttribute("src");
                imgEl.alt = "";
                imgEl.hidden = true;
            }
            if (iconEl) {
                iconEl.innerHTML = AVATAR_SVGS[options.preset];
                iconEl.hidden = false;
            }
            if (initialsEl) initialsEl.hidden = true;
        } else {
            // Clean pastel circle by default (matches target layout when no photo/avatar chosen)
            if (imgEl) {
                imgEl.removeAttribute("src");
                imgEl.alt = "";
                imgEl.hidden = true;
            }
            if (iconEl) {
                iconEl.innerHTML = "";
                iconEl.hidden = true;
            }
            if (initialsEl) {
                if (options.showInitials) {
                    initialsEl.textContent = getInitials(options.name);
                    initialsEl.hidden = false;
                } else {
                    initialsEl.hidden = true;
                }
            }
        }
    }

    function syncProfileSummaryCard(overrideVisual = null) {
        const nameEl = root.querySelector("[data-profile-display-name]");
        const emailEl = root.querySelector("[data-profile-email]");
        const bioEl = root.querySelector("[data-profile-bio]");
        const badgeEl = root.querySelector("[data-profile-badge]");
        const decorationBadgeEl = root.querySelector("[data-profile-decoration-badge]");
        const taglineEl = root.querySelector("[data-profile-tagline]");

        if (nameEl) nameEl.textContent = state.displayName;
        if (emailEl) emailEl.textContent = state.email;
        if (badgeEl) badgeEl.textContent = state.favoriteBadge;
        if (decorationBadgeEl) decorationBadgeEl.textContent = state.favoriteBadge;
        if (taglineEl) taglineEl.textContent = state.tagline;
        if (bioEl) {
            bioEl.textContent = state.bio;
            bioEl.hidden = !state.bio;
        }

        const visual = overrideVisual || {
            name: state.displayName,
            photoUrl: state.avatarUrl,
            preset: state.avatarPreset,
            color: state.avatarColor,
            showInitials: false,
        };

        applyAvatarVisual(
            root.querySelector(".profile-avatar"),
            root.querySelector("[data-profile-avatar-img]"),
            root.querySelector("[data-profile-avatar-icon]"),
            root.querySelector("[data-profile-avatar-initials]"),
            visual
        );
    }

    function syncEditModalPreview() {
        applyAvatarVisual(
            document.getElementById("edit-profile-avatar-preview"),
            document.getElementById("edit-avatar-img"),
            document.getElementById("edit-avatar-icon"),
            document.getElementById("edit-avatar-initials"),
            {
                name: usernameInput ? usernameInput.value.trim() || state.displayName : state.displayName,
                photoUrl: state.avatarUrl,
                preset: state.avatarPreset,
                color: colorSelect ? colorSelect.value : state.avatarColor,
                showInitials: true,
            }
        );
    }

    function syncPhotoModalUI() {
        avatarOptionBtns.forEach((btn) => {
            const isSelected = btn.dataset.avatarOption === draftPreset && !draftPhotoUrl;
            btn.classList.toggle("is-selected", isSelected);
            btn.setAttribute("aria-checked", String(isSelected));
        });

        if (draftPhotoUrl) {
            if (previewImg) previewImg.src = draftPhotoUrl;
            if (uploadThumbBox) uploadThumbBox.hidden = false;
        } else {
            if (previewImg) previewImg.removeAttribute("src");
            if (uploadThumbBox) uploadThumbBox.hidden = true;
        }

        if (removePhotoBtn) {
            removePhotoBtn.hidden = !draftPhotoUrl && !draftPreset;
        }

        const previewColor = draftPreset ? AVATAR_PRESET_COLORS[draftPreset] || state.avatarColor : state.avatarColor;
        syncProfileSummaryCard({
            name: state.displayName,
            photoUrl: draftPhotoUrl,
            preset: draftPhotoUrl ? "" : draftPreset,
            color: previewColor,
            showInitials: false,
        });
    }

    /* ---------- Modals ---------- */
    function clearFieldError(form, fieldName) {
        if (!form) return;
        const input = form.querySelector(`[name="${fieldName}"]`);
        const err = form.querySelector(`[data-error-for="${fieldName}"]`);
        const field = input ? input.closest(".field") : null;
        if (field) field.classList.remove("has-error");
        if (input) input.removeAttribute("aria-invalid");
        if (err) err.textContent = "";
    }

    function setFieldError(form, fieldName, message) {
        if (!form) return null;
        const input = form.querySelector(`[name="${fieldName}"]`);
        const err = form.querySelector(`[data-error-for="${fieldName}"]`);
        const field = input ? input.closest(".field") : null;
        if (field) field.classList.add("has-error");
        if (input) input.setAttribute("aria-invalid", "true");
        if (err) err.textContent = message;
        return input;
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
        if (dialog === modals.photo) {
            draftPhotoFile = null;
            revokeTempUrl();
            syncProfileSummaryCard();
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

    function openPhotoModal(trigger) {
        if (!modals.photo || !photoForm) return;
        clearFieldError(photoForm, "photo");
        photoForm.reset();
        revokeTempUrl();
        draftPhotoFile = null;
        draftPhotoUrl = state.avatarUrl;
        draftPreset = state.avatarPreset;
        syncPhotoModalUI();
        openDialog(modals.photo, trigger);
        if (choosePhotoBtn) choosePhotoBtn.focus();
    }

    function openEditProfileModal(trigger) {
        if (!modals.profile || !profileForm) return;
        clearFieldError(profileForm, "display_name");
        if (usernameInput) usernameInput.value = state.displayName;
        if (bioInput) bioInput.value = state.bio;
        if (colorSelect) colorSelect.value = state.avatarColor;
        syncEditModalPreview();
        openDialog(modals.profile, trigger);
        if (usernameInput) {
            usernameInput.focus();
            usernameInput.select();
        }
    }

    if (choosePhotoBtn && photoInput) {
        choosePhotoBtn.addEventListener("click", () => photoInput.click());
    }

    if (photoInput) {
        photoInput.addEventListener("change", () => {
            clearFieldError(photoForm, "photo");
            const file = photoInput.files && photoInput.files[0];
            if (!file) return;

            const allowed = ["image/jpeg", "image/png", "image/webp"];
            if (!allowed.includes(file.type)) {
                photoInput.value = "";
                setFieldError(photoForm, "photo", "Please select a JPG, PNG, or WebP image.");
                return;
            }
            if (file.size > MAX_PHOTO_BYTES) {
                photoInput.value = "";
                setFieldError(photoForm, "photo", `Photo must be ${MAX_PHOTO_MB} MB or smaller.`);
                return;
            }

            revokeTempUrl();
            draftPhotoFile = file;
            objectUrlToRevoke = URL.createObjectURL(file);
            draftPhotoUrl = objectUrlToRevoke;
            draftPreset = "";
            syncPhotoModalUI();
        });
    }

    avatarOptionBtns.forEach((btn) => {
        btn.addEventListener("click", () => {
            clearFieldError(photoForm, "photo");
            const chosen = btn.dataset.avatarOption || "";
            if (photoInput) photoInput.value = "";
            draftPhotoFile = null;
            revokeTempUrl();
            draftPhotoUrl = "";
            draftPreset = chosen;
            syncPhotoModalUI();
        });
    });

    if (removePhotoBtn) {
        removePhotoBtn.addEventListener("click", () => {
            clearFieldError(photoForm, "photo");
            if (photoInput) photoInput.value = "";
            draftPhotoFile = null;
            revokeTempUrl();
            draftPhotoUrl = "";
            draftPreset = "";
            syncPhotoModalUI();
        });
    }

    async function savePhotoDraft() {
        if (draftPhotoFile) {
            return emit("onUploadPhoto", "sidequest:profile-photo-upload", { file: draftPhotoFile });
        }
        if (draftPreset && draftPreset !== state.avatarPreset) {
            return emit("onSelectAvatar", "sidequest:profile-avatar-select", {
                avatar: draftPreset,
                avatarColor: AVATAR_PRESET_COLORS[draftPreset],
            });
        }
        if (!draftPreset && !draftPhotoUrl && (state.avatarUrl || state.avatarPreset)) {
            return emit("onRemovePhoto", "sidequest:profile-photo-remove", {});
        }
        return null;
    }

    if (photoForm) {
        photoForm.addEventListener("submit", (event) => {
            event.preventDefault();
            submitForm(photoForm, "photo", async () => {
                const saved = await savePhotoDraft();
                if (saved) {
                    state.avatarUrl = saved.avatar_url;
                    state.avatarPreset = saved.avatar_preset;
                    state.avatarColor = saved.avatar_color;
                }
                closeDialog(modals.photo);
            });
        });
    }

    if (usernameInput) {
        usernameInput.addEventListener("input", () => {
            if (usernameInput.value.trim()) clearFieldError(profileForm, "display_name");
            syncEditModalPreview();
        });
    }

    if (colorSelect) {
        colorSelect.addEventListener("change", syncEditModalPreview);
    }

    document.querySelectorAll(".sq-card-field").forEach((card) => {
        card.addEventListener("click", (event) => {
            if (event.target.matches("input, select, textarea, label")) return;
            const control = card.querySelector("input, select, textarea");
            if (control) control.focus();
        });
    });

    if (editToPhotoBtn) {
        editToPhotoBtn.addEventListener("click", () => {
            const originTrigger = lastTrigger;
            if (modals.profile && modals.profile.open) modals.profile.close();
            openPhotoModal(originTrigger);
        });
    }

    if (profileForm) {
        profileForm.addEventListener("submit", (event) => {
            event.preventDefault();
            const nextName = usernameInput ? usernameInput.value.trim() : "";
            if (!nextName) {
                const invalid = setFieldError(profileForm, "display_name", "Username is required.");
                if (invalid) invalid.focus();
                return;
            }

            submitForm(profileForm, "display_name", async () => {
                const saved = await emit("onUpdateProfile", "sidequest:profile-update", {
                    displayName: nextName,
                    bio: bioInput ? bioInput.value.trim() : "",
                    avatarColor: colorSelect ? colorSelect.value : "forest",
                });
                if (saved) {
                    state.displayName = saved.display_name;
                    state.bio = saved.bio;
                    state.avatarColor = saved.avatar_color;
                }
                syncProfileSummaryCard();
                closeDialog(modals.profile);
            });
        });
    }

    document.addEventListener("click", (event) => {
        const photoTrigger = event.target.closest("[data-open-photo-modal]");
        if (photoTrigger) {
            event.preventDefault();
            openPhotoModal(photoTrigger);
            return;
        }

        const profileTrigger = event.target.closest("[data-open-profile-modal]");
        if (profileTrigger) {
            event.preventDefault();
            openEditProfileModal(profileTrigger);
            return;
        }

        const closeBtn = event.target.closest("[data-close-modal]");
        if (closeBtn) {
            closeDialog(closeBtn.closest("dialog"));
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

    // Initial render
    applyTheme(state.theme, false);
    applyPreferences();
    syncProfileSummaryCard();

    // Public API for Member 5 backend integration
    window.ProfileModals = {
        registerHooks(customHooks = {}) {
            Object.assign(hooks, customHooks);
        },
        setProfile(profile = {}) {
            if (typeof profile.displayName === "string" && profile.displayName.trim()) {
                state.displayName = profile.displayName.trim();
            }
            if (typeof profile.email === "string" && profile.email.trim()) {
                state.email = profile.email.trim();
            }
            if (typeof profile.favoriteBadge === "string" && profile.favoriteBadge.trim()) {
                state.favoriteBadge = profile.favoriteBadge.trim();
            }
            if (typeof profile.tagline === "string" && profile.tagline.trim()) {
                state.tagline = profile.tagline.trim();
            }
            if (typeof profile.bio === "string") {
                state.bio = profile.bio.trim();
            }
            if (typeof profile.avatarUrl === "string") {
                state.avatarUrl = profile.avatarUrl.trim();
            }
            if (typeof profile.avatarPreset === "string") {
                state.avatarPreset = profile.avatarPreset.trim();
            }
            if (typeof profile.avatarColor === "string" && profile.avatarColor.trim()) {
                state.avatarColor = profile.avatarColor.trim();
            }
            syncProfileSummaryCard();
        },
        setTheme(themeChoice) {
            applyTheme(themeChoice, false);
        },
        setPreferences(prefs = {}) {
            Object.assign(state.preferences, prefs);
            applyPreferences();
        },
        openEditProfile: openEditProfileModal,
        openProfilePhoto: openPhotoModal,
    };
})();