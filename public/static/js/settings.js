/* Member 2: Profile & Settings Modals (Change Profile Picture + Edit Profile) & Member 5 Hooks */
(() => {
    "use strict";

    if (window.__sqProfileModalsInitialized) return;
    window.__sqProfileModalsInitialized = true;

    const root = document.querySelector("[data-profile-root]");
    if (!root) return;

    const AVATAR_SVGS = {
        sprout: `<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20V10"/><path d="M12 13c-3.5 0-6-2.2-6-5.5 3.3 0 6 2 6 5.5Z"/><path d="M12 10c0-3.5 2.7-5.5 6-5.5 0 3.3-2.5 5.5-6 5.5Z"/></svg>`,
        flower: `<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="2.2"/><path d="M12 9.8C10.5 7 11.2 4.5 13 4.5s2.2 2.5.5 5.3"/><path d="M14.1 11.2c2.8-1.4 5.2-.6 5.2 1.2s-2.4 2.3-5.2.8"/><path d="M13.3 13.8c1.5 2.8.8 5.2-1 5.2s-2.3-2.4-.7-5.2"/><path d="M10.7 13.8c-2.8 1.5-5.2.8-5.2-1s2.4-2.3 5.2-.7"/><path d="M9.9 11.2C7.1 9.7 7.8 7.3 9.6 7.3s2.3 2.4.8 5.2"/></svg>`,
        moon: `<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5Z"/></svg>`,
        star: `<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3.6 2.5 5.1 5.6.8-4.1 4 1 5.6-5-2.6-5 2.6 1-5.6-4.1-4 5.6-.8L12 3.6Z"/></svg>`,
        leaf: `<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M19 5c-7 0-13 4-13 11 0 1.2.3 2.2.8 3 1 .5 2 .8 3.2.8 7 0 10-6 9-14.8Z"/><path d="M6.5 18.5 15 10"/></svg>`,
        sun: `<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6"/></svg>`,
    };

    const AVATAR_PRESET_COLORS = {
        sprout: "forest",
        flower: "blush",
        moon: "lavender",
        star: "amber",
        leaf: "forest",
        sun: "peach",
    };

    const AVATAR_COLOR_STYLES = {
        forest: { bg: "#dce8de", fg: "#235340" },
        blush: { bg: "#f3dcd8", fg: "#235340" },
        lavender: { bg: "#dcdff0", fg: "#235340" },
        amber: { bg: "#f4e7c3", fg: "#235340" },
        peach: { bg: "#f5dec4", fg: "#235340" },
    };

    const state = {
        displayName: (root.dataset.displayName || "Alex Rivera").trim(),
        email: (root.dataset.email || "alex.rivera@example.com").trim(),
        bio: (root.dataset.bio || "").trim(),
        avatarUrl: (root.dataset.avatarUrl || "").trim(),
        avatarPreset: (root.dataset.avatarPreset || "").trim(),
        avatarColor: (root.dataset.avatarColor || "forest").trim() || "forest",
    };

    const modals = {
        photo: document.getElementById("profile-photo-modal"),
        profile: document.getElementById("edit-profile-modal"),
    };

    const photoForm = document.getElementById("profile-photo-form");
    const photoInput = document.getElementById("profile-photo-input");
    const choosePhotoBtn = document.getElementById("choose-photo-trigger");
    const removePhotoBtn = document.getElementById("remove-profile-photo-btn");
    const uploadThumbBox = document.getElementById("photo-upload-preview");
    const previewImg = document.getElementById("photo-preview-img");
    const avatarOptionBtns = Array.from(document.querySelectorAll("[data-avatar-option]"));

    const profileForm = document.getElementById("edit-profile-form");
    const usernameInput = document.getElementById("edit-profile-username");
    const bioInput = document.getElementById("edit-profile-bio");
    const colorSelect = document.getElementById("edit-profile-color");
    const editToPhotoBtn = document.getElementById("edit-to-photo-btn");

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
    };

    function emit(hookName, eventName, detail) {
        if (typeof hooks[hookName] === "function") {
            hooks[hookName](detail);
        }
        document.dispatchEvent(new CustomEvent(eventName, { detail }));
    }

    function getInitials(name) {
        const parts = String(name || "")
            .trim()
            .split(/\s+/)
            .filter(Boolean);
        if (parts.length === 0) return "SQ";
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
                initialsEl.textContent = getInitials(options.name);
                initialsEl.hidden = false;
            }
        }
    }

    function syncProfileSummaryCard(overrideVisual = null) {
        const nameEl = root.querySelector("[data-profile-display-name]");
        const emailEl = root.querySelector("[data-profile-email]");
        const bioEl = root.querySelector("[data-profile-bio]");

        if (nameEl) nameEl.textContent = state.displayName;
        if (emailEl) emailEl.textContent = state.email;
        if (bioEl) {
            bioEl.textContent = state.bio;
            bioEl.hidden = !state.bio;
        }

        const visual = overrideVisual || {
            name: state.displayName,
            photoUrl: state.avatarUrl,
            preset: state.avatarPreset,
            color: state.avatarColor,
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

        // Reflect the chosen avatar or photo live on the profile picture behind the modal
        const previewColor = draftPreset ? AVATAR_PRESET_COLORS[draftPreset] || state.avatarColor : state.avatarColor;
        syncProfileSummaryCard({
            name: state.displayName,
            photoUrl: draftPhotoUrl,
            preset: draftPhotoUrl ? "" : draftPreset,
            color: previewColor,
        });
    }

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

    function closeDialog(dialog, revertUnsavedPhoto = true) {
        if (!dialog) return;
        if (dialog === modals.photo) {
            draftPhotoFile = null;
            revokeTempUrl();
            if (revertUnsavedPhoto) {
                syncProfileSummaryCard();
            }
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
        choosePhotoBtn.addEventListener("click", () => {
            photoInput.click();
        });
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
            if (file.size > 5 * 1024 * 1024) {
                photoInput.value = "";
                setFieldError(photoForm, "photo", "Photo must be 5 MB or smaller.");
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

    if (photoForm) {
        photoForm.addEventListener("submit", (event) => {
            event.preventDefault();

            const finalizeSave = (finalPhotoUrl) => {
                const hadMedia = Boolean(state.avatarUrl || state.avatarPreset);
                state.avatarUrl = finalPhotoUrl;
                state.avatarPreset = finalPhotoUrl ? "" : draftPreset;
                if (state.avatarPreset && AVATAR_PRESET_COLORS[state.avatarPreset]) {
                    state.avatarColor = AVATAR_PRESET_COLORS[state.avatarPreset];
                }
                syncProfileSummaryCard();
                syncEditModalPreview();

                if (draftPhotoFile && finalPhotoUrl) {
                    emit("onUploadPhoto", "sidequest:profile-photo-upload", {
                        file: draftPhotoFile,
                        fileName: draftPhotoFile.name,
                        fileType: draftPhotoFile.type,
                        fileSize: draftPhotoFile.size,
                        previewUrl: finalPhotoUrl,
                    });
                } else if (state.avatarPreset) {
                    emit("onSelectAvatar", "sidequest:profile-avatar-select", {
                        avatar: state.avatarPreset,
                        avatarColor: state.avatarColor,
                    });
                } else if (hadMedia) {
                    emit("onRemovePhoto", "sidequest:profile-photo-remove", {
                        displayName: state.displayName,
                        email: state.email,
                    });
                }

                closeDialog(modals.photo, false);
            };

            if (draftPhotoFile) {
                const reader = new FileReader();
                reader.onload = () => {
                    const dataUrl = typeof reader.result === "string" ? reader.result : draftPhotoUrl;
                    finalizeSave(dataUrl);
                };
                reader.readAsDataURL(draftPhotoFile);
            } else {
                finalizeSave(draftPhotoUrl);
            }
        });
    }

    if (usernameInput) {
        usernameInput.addEventListener("input", () => {
            if (usernameInput.value.trim()) {
                clearFieldError(profileForm, "display_name");
            }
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
            if (modals.profile && modals.profile.open) {
                modals.profile.close();
            }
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

            state.displayName = nextName;
            state.bio = bioInput ? bioInput.value.trim() : "";
            state.avatarColor = colorSelect ? colorSelect.value : "forest";
            syncProfileSummaryCard();

            emit("onUpdateProfile", "sidequest:profile-update", {
                displayName: state.displayName,
                username: state.displayName,
                bio: state.bio,
                avatarColor: state.avatarColor,
                email: state.email,
            });

            closeDialog(modals.profile, false);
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
            const dialog = closeBtn.closest("dialog");
            closeDialog(dialog, true);
        }
    });

    Object.values(modals).forEach((dialog) => {
        if (!dialog) return;
        dialog.addEventListener("click", (event) => {
            if (event.target === dialog) closeDialog(dialog, true);
        });
        dialog.addEventListener("cancel", (event) => {
            event.preventDefault();
            closeDialog(dialog, true);
        });
    });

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
        openEditProfile: openEditProfileModal,
        openProfilePhoto: openProfileModal,
    };
})();