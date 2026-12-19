((root) => {
    "use strict";

    function calculateMenuPosition(anchorRect, menuRect, viewportWidth, viewportHeight) {
        const edge = 8;
        const gap = 4;
        const left = Math.max(
            edge,
            Math.min(anchorRect.right - menuRect.width, viewportWidth - menuRect.width - edge)
        );
        const below = anchorRect.bottom + gap;
        const above = anchorRect.top - menuRect.height - gap;
        const preferredTop =
            below + menuRect.height <= viewportHeight - edge || above < edge ? below : above;
        const top = Math.max(
            edge,
            Math.min(preferredTop, viewportHeight - menuRect.height - edge)
        );

        return { left, top };
    }

    function createActionMenuController(documentRef, onAction, windowRef = root) {
        let openMenu = null;

        function menuItems(menu) {
            return Array.from(menu.querySelectorAll('[role="menuitem"]'));
        }

        function closeMenu(restoreFocus) {
            if (!openMenu) return;
            const current = openMenu;
            openMenu = null;
            current.menu.hidden = true;
            current.menu.style.visibility = "";
            current.menu.style.left = "";
            current.menu.style.top = "";
            current.trigger.setAttribute("aria-expanded", "false");
            current.originalParent.insertBefore(current.menu, current.nextSibling);
            if (restoreFocus) current.trigger.focus();
        }

        function positionOpenMenu() {
            if (!openMenu) return;
            const anchorRect = openMenu.trigger.getBoundingClientRect();
            if (
                anchorRect.bottom < 0 ||
                anchorRect.top > windowRef.innerHeight ||
                anchorRect.right < 0 ||
                anchorRect.left > windowRef.innerWidth
            ) {
                closeMenu(false);
                return;
            }
            const menuRect = openMenu.menu.getBoundingClientRect();
            const position = calculateMenuPosition(
                anchorRect,
                menuRect,
                windowRef.innerWidth,
                windowRef.innerHeight
            );
            openMenu.menu.style.left = `${position.left}px`;
            openMenu.menu.style.top = `${position.top}px`;
        }

        function openFor(trigger, focusLast) {
            const container = trigger.closest(".activities-actions");
            const menu = container && container.querySelector('[role="menu"]');
            if (!menu) return null;

            if (openMenu && openMenu.trigger === trigger) {
                if (focusLast !== null) {
                    const items = menuItems(menu);
                    const item = focusLast ? items[items.length - 1] : items[0];
                    if (item) item.focus();
                }
                return openMenu;
            }

            closeMenu(false);
            const originalParent = menu.parentNode;
            const nextSibling = menu.nextSibling;
            const state = { trigger, menu, container, originalParent, nextSibling };
            menu.hidden = false;
            menu.style.visibility = "hidden";
            documentRef.body.appendChild(menu);
            openMenu = state;
            positionOpenMenu();
            menu.style.visibility = "";
            trigger.setAttribute("aria-expanded", "true");
            if (focusLast !== null) {
                const items = menuItems(menu);
                const item = focusLast ? items[items.length - 1] : items[0];
                if (item) item.focus();
            }
            return openMenu;
        }

        documentRef.addEventListener("click", (event) => {
            const trigger = event.target.closest("[data-activity-menu-trigger]");
            if (trigger) {
                event.preventDefault();
                if (openMenu && openMenu.trigger === trigger) {
                    closeMenu(false);
                } else {
                    openFor(trigger, null);
                }
                return;
            }

            const action = event.target.closest("[data-activity-action]");
            if (action) {
                const isOpenAction = openMenu && openMenu.menu.contains(action);
                const row = isOpenAction
                    ? openMenu.trigger.closest(".activities-row")
                    : action.closest(".activities-row");
                const container = action.closest(".activities-actions");
                const actionTrigger = isOpenAction
                    ? openMenu.trigger
                    : container && container.querySelector("[data-activity-menu-trigger]");
                if (isOpenAction) closeMenu(false);
                if (typeof onAction === "function") {
                    onAction(action.dataset.activityAction, row, actionTrigger || action, action);
                }
                return;
            }

            if (
                openMenu &&
                !openMenu.container.contains(event.target) &&
                !openMenu.menu.contains(event.target)
            ) {
                closeMenu(false);
            }
        });

        documentRef.addEventListener("keydown", (event) => {
            if (event.key === "Escape" && openMenu) {
                event.preventDefault();
                closeMenu(true);
                return;
            }

            const trigger = event.target.closest("[data-activity-menu-trigger]");
            if (trigger && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
                event.preventDefault();
                openFor(trigger, event.key === "ArrowUp");
                return;
            }

            if (!openMenu) return;
            const items = menuItems(openMenu.menu);
            const index = items.indexOf(event.target);
            if (index < 0 || !items.length) return;

            let nextIndex;
            if (event.key === "ArrowDown") nextIndex = (index + 1) % items.length;
            else if (event.key === "ArrowUp") nextIndex = (index - 1 + items.length) % items.length;
            else if (event.key === "Home") nextIndex = 0;
            else if (event.key === "End") nextIndex = items.length - 1;
            else return;

            event.preventDefault();
            items[nextIndex].focus();
        });

        documentRef.addEventListener("scroll", positionOpenMenu, true);
        windowRef.addEventListener("scroll", positionOpenMenu);
        windowRef.addEventListener("resize", positionOpenMenu);

        return { close: () => closeMenu(false) };
    }

    async function saveCompletion(send, id, target, original) {
        const path = "/api/activities/" + encodeURIComponent(id);
        const action = target === "completed" ? "complete" : "undo";
        // A lost response can follow a committed write. Check the owned row
        // before retrying once, and never retry an HTTP or validation error.
        for (let attempt = 0; attempt < 2; attempt++) {
            try {
                return await send(path + "/" + action, "POST");
            } catch (error) {
                if (!(error instanceof TypeError)) throw error;
            }
            let current;
            try {
                current = await send(path, "GET");
            } catch (error) {
                if (!(error instanceof TypeError)) throw error;
                throw new Error("Cannot reach SideQuest. Check your connection and reload to verify the activity.");
            }
            if (current.id !== id) break;
            if (current.status === target) return current;
            if (current.status !== original) break;
        }
        throw new Error("The activity change was not confirmed. Reload to check its status.");
    }

    function createCompletionHandler({ request, onSuccess, onError }) {
        const pending = new Set();
        const handledDetails = new WeakSet();

        return async function handleCompletion(detail) {
            const operationDetail = detail && typeof detail === "object" ? detail : {};
            if (handledDetails.has(operationDetail)) return false;
            handledDetails.add(operationDetail);

            const activityId = String(operationDetail.id || "");
            const status = operationDetail.status;
            const key = `${activityId}:${status}`;
            if (!activityId) {
                onError(operationDetail, new Error("This activity is not connected to a saved record."));
                return false;
            }
            if (pending.has(key)) return false;

            pending.add(key);
            let saved;
            try {
                saved = await request(activityId, status === "completed", operationDetail);
                if (!saved || saved.status !== status) {
                    throw new Error("The server did not confirm the requested activity status.");
                }
            } catch (error) {
                onError(operationDetail, error);
                return false;
            } finally {
                pending.delete(key);
            }
            onSuccess(saved, operationDetail);
            return true;
        };
    }

    function dispatchActivityAction(action, row, trigger, handlers) {
        if (action === "view" && handlers.view) handlers.view(row, trigger);
        else if (action === "edit" && handlers.edit) handlers.edit(row, trigger);
        else if (action === "delete" && handlers.delete) handlers.delete(row, trigger);
    }

    function setEditStatus(select, status) {
        select.disabled = status === "completed";
        select.value = status;
    }

    function matchingActivityCount(count) {
        return count + (count === 1 ? " matching activity" : " matching activities");
    }

    const api = {
        saveCompletion,
        matchingActivityCount,
        setEditStatus,
        calculateMenuPosition,
        createActionMenuController,
        createCompletionHandler,
        dispatchActivityAction,
    };
    root.SideQuestActivityInteractions = api;
    if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis === "undefined" ? this : globalThis);
