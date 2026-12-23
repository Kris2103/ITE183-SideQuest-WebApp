/* Member 5: saves profile, appearance, and notification changes to the signed-in account. */
((root) => {
    "use strict";

    // Turn a response into JSON or an Error with a message people can act on.
    async function readResponse(response) {
        if (response.redirected) {
            throw new Error("Your session may have expired. Sign in again and retry.");
        }
        const body = await response.json().catch(() => ({}));
        if (response.ok && body.ok) return body;
        if (body.error) throw new Error(body.error);
        if (response.status === 413) throw new Error("That photo is too large.");
        if (response.status === 400) {
            throw new Error("The request was rejected. Reload the page and try again.");
        }
        throw new Error("Your changes could not be saved. Please try again.");
    }

    function createApi(fetcher, csrfToken) {
        // Send saves in order so the last choice is the one that is kept.
        let lastSave = Promise.resolve();

        async function send(url, method, data) {
            const options = { method, headers: { Accept: "application/json" } };
            if (method !== "GET") options.headers["X-CSRF-Token"] = csrfToken;
            if (data instanceof FormData) {
                options.body = data;
            } else if (data) {
                options.headers["Content-Type"] = "application/json";
                options.body = JSON.stringify(data);
                // Finish small saves even if the person leaves the page.
                options.keepalive = true;
            }
            let response;
            try {
                response = await fetcher(url, options);
            } catch (_) {
                throw new Error("SideQuest could not be reached. Check your connection and try again.");
            }
            return readResponse(response);
        }

        return {
            get: (url) => send(url, "GET"),
            save(url, method, data) {
                const result = lastSave.then(() => send(url, method, data));
                lastSave = result.catch(() => {});
                return result;
            },
        };
    }

    function relativeTime(isoTime, now = Date.now()) {
        const minutes = Math.floor((now - new Date(isoTime).getTime()) / 60000);
        if (minutes < 1) return "Just now";
        if (minutes < 60) return `${minutes}m ago`;
        if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
        return `${Math.floor(minutes / 1440)}d ago`;
    }

    function createNotificationSync(api, { show, onReadError }) {
        let latest = 0;

        async function refresh() {
            const request = ++latest;
            try {
                const body = await api.get("/api/notifications");
                if (request === latest) show(body.notifications);
            } catch (_) {
                // Keep the current list. The next refresh tries again.
            }
        }

        async function markRead({ ids }) {
            // Ignore a list requested before this change was saved.
            latest += 1;
            try {
                await api.save("/api/notifications/read", "POST", { ids });
            } catch (error) {
                onReadError(error);
                await refresh();
            }
        }

        return { refresh, markRead };
    }

    if (typeof module === "object" && module.exports) {
        module.exports = { createApi, createNotificationSync, relativeTime };
        return;
    }

    const csrfToken = document.querySelector('meta[name="csrf-token"]')?.content || "";
    const api = createApi(root.fetch.bind(root), csrfToken);
    const categoryLabels = {
        academics: "Academics",
        extracurriculars: "Extracurriculars",
        sidequests: "Sidequests",
    };

    // Deferred page scripts have registered their public APIs by this point.
    document.addEventListener("DOMContentLoaded", () => {
        if (root.ActivityModals) {
            const notifications = createNotificationSync(api, {
                show(items) {
                    root.ActivityModals.setNotifications(
                        items.map((item) => ({
                            ...item,
                            categoryLabel: categoryLabels[item.category],
                            time: relativeTime(item.created_at),
                        }))
                    );
                },
                onReadError(error) {
                    root.SideQuestUI?.showToast({
                        type: "error",
                        title: "Could not mark as read",
                        message: error.message,
                    });
                },
            });
            root.ActivityModals.registerHooks({ onNotificationsRead: notifications.markRead });
            for (const name of [
                "activity-create",
                "activity-update",
                "activity-delete",
                "preferences-change",
            ]) {
                document.addEventListener(`sidequest:${name}`, notifications.refresh);
            }
            document.addEventListener("visibilitychange", () => {
                if (!document.hidden) notifications.refresh();
            });
            notifications.refresh();
        }

        if (root.ProfileModals) {
            const saveProfile = async (method, path, data) => {
                const { profile } = await api.save(`/api/profile${path}`, method, data);
                root.SideQuestAvatars.renderHeader(profile);
                return profile;
            };
            root.ProfileModals.registerHooks({
                onUpdateProfile: ({ displayName, bio, avatarColor }) =>
                    saveProfile("PATCH", "", {
                        display_name: displayName,
                        bio,
                        avatar_color: avatarColor,
                    }),
                onUploadPhoto({ file }) {
                    const form = new FormData();
                    form.append("photo", file);
                    return saveProfile("POST", "/photo", form);
                },
                onSelectAvatar: ({ avatar, avatarColor }) =>
                    saveProfile("PATCH", "", { avatar_preset: avatar, avatar_color: avatarColor }),
                onRemovePhoto: () => saveProfile("DELETE", "/photo"),
                onThemeChange: ({ theme }) => saveProfile("PATCH", "", { appearance: theme }),
                onPreferencesChange: (preferences) => saveProfile("PATCH", "", preferences),
            });
        }
    });
})(typeof globalThis === "undefined" ? this : globalThis);
