"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
    saveCompletion,
    matchingActivityCount,
    setEditStatus,
    calculateMenuPosition,
    createActionMenuController,
    createCompletionHandler,
    dispatchActivityAction,
} = require("../public/static/js/activity-interactions.js");

class FakeElement {
    constructor({ className = "", dataset = {}, role = "", action = "" } = {}) {
        this.className = className;
        this.dataset = dataset;
        this.attributes = {};
        this.parent = null;
        this.children = [];
        this.hidden = false;
        this.focused = false;
        this.role = role;
        this.style = { visibility: "", left: "", top: "" };
        this.rect = { left: 0, right: 40, top: 0, bottom: 30, width: 160, height: 100 };
        if (action) this.dataset.activityAction = action;
    }

    append(child) {
        if (child.parent) {
            child.parent.children = child.parent.children.filter((item) => item !== child);
        }
        child.parent = this;
        this.children.push(child);
    }

    appendChild(child) {
        this.append(child);
        return child;
    }

    insertBefore(child, nextSibling) {
        if (child.parent) {
            child.parent.children = child.parent.children.filter((item) => item !== child);
        }
        child.parent = this;
        const index = this.children.indexOf(nextSibling);
        if (index < 0) this.children.push(child);
        else this.children.splice(index, 0, child);
    }

    setAttribute(name, value) {
        this.attributes[name] = String(value);
    }

    getAttribute(name) {
        return this.attributes[name];
    }

    closest(selector) {
        let current = this;
        while (current) {
            if (
                (selector === ".activities-actions" && current.className === "activities-actions") ||
                (selector === ".activities-row" && current.className === "activities-row") ||
                (selector === "[data-activity-menu-trigger]" && current.dataset.activityMenuTrigger !== undefined) ||
                (selector === "[data-activity-action]" && current.dataset.activityAction) ||
                (selector === '[role="menuitem"]' && current.role === "menuitem")
            ) {
                return current;
            }
            current = current.parent;
        }
        return null;
    }

    querySelector(selector) {
        if (selector === '[role="menu"]') {
            return this.children.find((child) => child.role === "menu") || null;
        }
        if (selector === "[data-activity-menu-trigger]") {
            return this.children.find((child) => child.dataset.activityMenuTrigger !== undefined) || null;
        }
        return null;
    }

    querySelectorAll(selector) {
        return selector === '[role="menuitem"]'
            ? this.children.filter((child) => child.role === "menuitem")
            : [];
    }

    contains(target) {
        if (this === target) return true;
        return this.children.some((child) => child.contains(target));
    }

    get nextSibling() {
        if (!this.parent) return null;
        const siblings = this.parent.children;
        return siblings[siblings.indexOf(this) + 1] || null;
    }

    get parentNode() {
        return this.parent;
    }

    getBoundingClientRect() {
        return this.rect;
    }

    focus() {
        this.focused = true;
    }
}

function createActivityRow() {
    const row = new FakeElement({ className: "activities-row" });
    const container = new FakeElement({ className: "activities-actions" });
    const trigger = new FakeElement({ dataset: { activityMenuTrigger: "" } });
    const menu = new FakeElement({ role: "menu" });
    const actions = ["view", "edit", "delete"].map(
        (action) => new FakeElement({ role: "menuitem", action })
    );
    row.append(container);
    container.append(trigger);
    container.append(menu);
    actions.forEach((action) => menu.append(action));
    menu.hidden = true;
    return { row, container, trigger, menu, actions };
}

function createDocument() {
    const listeners = {};
    return {
        body: new FakeElement(),
        addEventListener(type, listener) {
            if (!listeners[type]) listeners[type] = [];
            listeners[type].push(listener);
        },
        dispatch(type, event) {
            (listeners[type] || []).forEach((listener) => listener(event));
        },
    };
}

function createWindow() {
    const listeners = {};
    return {
        innerWidth: 1024,
        innerHeight: 768,
        addEventListener(type, listener) {
            if (!listeners[type]) listeners[type] = [];
            listeners[type].push(listener);
        },
        dispatch(type) {
            (listeners[type] || []).forEach((listener) => listener());
        },
    };
}

function click(documentRef, target) {
    documentRef.dispatch("click", {
        target,
        preventDefault() {
            this.defaultPrevented = true;
        },
    });
}

function keydown(documentRef, target, key) {
    documentRef.dispatch("keydown", {
        target,
        key,
        preventDefault() {
            this.defaultPrevented = true;
        },
    });
}

test("activity action menus are exclusive and close on outside click or Escape", () => {
    const documentRef = createDocument();
    createActionMenuController(documentRef, undefined, createWindow());
    const first = createActivityRow();
    const second = createActivityRow();

    click(documentRef, first.trigger);
    assert.equal(first.menu.hidden, false);
    assert.equal(first.trigger.getAttribute("aria-expanded"), "true");

    click(documentRef, second.trigger);
    assert.equal(first.menu.hidden, true);
    assert.equal(second.menu.hidden, false);

    click(documentRef, new FakeElement());
    assert.equal(second.menu.hidden, true);

    click(documentRef, first.trigger);
    keydown(documentRef, first.actions[0], "Escape");
    assert.equal(first.menu.hidden, true);
    assert.equal(first.trigger.getAttribute("aria-expanded"), "false");
    assert.equal(first.trigger.focused, true);
});

test("activity action menus support arrow, Home, and End keyboard navigation", () => {
    const documentRef = createDocument();
    createActionMenuController(documentRef, undefined, createWindow());
    const row = createActivityRow();

    keydown(documentRef, row.trigger, "ArrowDown");
    assert.equal(row.actions[0].focused, true);
    keydown(documentRef, row.actions[0], "ArrowDown");
    assert.equal(row.actions[1].focused, true);
    keydown(documentRef, row.actions[1], "Home");
    assert.equal(row.actions[0].focused, true);
    keydown(documentRef, row.actions[0], "End");
    assert.equal(row.actions[2].focused, true);
    keydown(documentRef, row.trigger, "ArrowUp");
    assert.equal(row.actions[2].focused, true);
});

test("View Details, Edit, and Delete menu actions route to their existing handlers", () => {
    const documentRef = createDocument();
    const calls = [];
    createActionMenuController(documentRef, (action, row, trigger) => {
        dispatchActivityAction(action, row, trigger, {
            view: (activityRow, actionTrigger) =>
                calls.push({ action: "view", row: activityRow, trigger: actionTrigger }),
            edit: (activityRow, actionTrigger) =>
                calls.push({ action: "edit", row: activityRow, trigger: actionTrigger }),
            delete: (activityRow, actionTrigger) =>
                calls.push({ action: "delete", row: activityRow, trigger: actionTrigger }),
        });
    }, createWindow());
    const row = createActivityRow();

    for (const [index, action] of ["view", "edit", "delete"].entries()) {
        click(documentRef, row.trigger);
        click(documentRef, row.actions[index]);
        assert.equal(row.menu.hidden, true);
        assert.deepEqual(calls[index], { action, row: row.row, trigger: row.trigger });
    }
});

test("menu positioning aligns right, clamps at viewport edges, and flips above when needed", () => {
    const menu = { width: 160, height: 100 };
    assert.deepEqual(
        calculateMenuPosition(
            { left: 800, right: 960, top: 100, bottom: 140 },
            menu,
            1024,
            768
        ),
        { left: 800, top: 144 }
    );
    assert.deepEqual(
        calculateMenuPosition(
            { left: 860, right: 1020, top: 100, bottom: 140 },
            menu,
            1024,
            768
        ),
        { left: 856, top: 144 }
    );
    assert.deepEqual(
        calculateMenuPosition(
            { left: 0, right: 40, top: 100, bottom: 140 },
            menu,
            320,
            640
        ),
        { left: 8, top: 144 }
    );
    assert.deepEqual(
        calculateMenuPosition(
            { left: 820, right: 980, top: 600, bottom: 640 },
            menu,
            1024,
            680
        ),
        { left: 820, top: 496 }
    );
});

test("an open menu follows its row while the page scrolls", () => {
    const documentRef = createDocument();
    const windowRef = createWindow();
    createActionMenuController(documentRef, undefined, windowRef);
    const row = createActivityRow();
    row.trigger.rect = { left: 700, right: 860, top: 100, bottom: 140 };
    click(documentRef, row.trigger);
    assert.equal(row.menu.style.left, "700px");
    assert.equal(row.menu.style.top, "144px");

    row.trigger.rect = { left: 700, right: 860, top: 200, bottom: 240 };
    windowRef.dispatch("scroll");
    assert.equal(row.menu.style.top, "244px");

    row.trigger.rect = { left: 700, right: 860, top: -50, bottom: -10 };
    windowRef.dispatch("scroll");
    assert.equal(row.menu.hidden, true);
    assert.equal(row.menu.parent, row.container);
});

test("completion and Undo report success only after their requests resolve", async () => {
    const requests = [];
    const successes = [];
    const errors = [];
    const handle = createCompletionHandler({
        async request(id, completed) {
            requests.push({ id, completed });
            return { id, status: completed ? "completed" : "scheduled" };
        },
        onSuccess(saved) {
            successes.push(saved.status);
        },
        onError(_detail, error) {
            errors.push(error);
        },
    });

    assert.equal(await handle({ id: "activity-1", status: "completed" }), true);
    assert.equal(await handle({ id: "activity-1", status: "scheduled" }), true);
    assert.deepEqual(requests, [
        { id: "activity-1", completed: true },
        { id: "activity-1", completed: false },
    ]);
    assert.deepEqual(successes, ["completed", "scheduled"]);
    assert.deepEqual(errors, []);
});

test("failed completion requests report an error and never report success", async () => {
    const successes = [];
    const errors = [];
    const handle = createCompletionHandler({
        async request() {
            throw new Error("Request failed");
        },
        onSuccess(saved) {
            successes.push(saved);
        },
        onError(_detail, error) {
            errors.push(error.message);
        },
    });

    assert.equal(await handle({ id: "activity-1", status: "completed" }), false);
    assert.deepEqual(successes, []);
    assert.deepEqual(errors, ["Request failed"]);
});

test("a successful HTTP request without the requested status is not reported as complete", async () => {
    const successes = [];
    const errors = [];
    const handle = createCompletionHandler({
        async request() {
            return { id: "activity-1", status: "scheduled" };
        },
        onSuccess(saved) {
            successes.push(saved);
        },
        onError(_detail, error) {
            errors.push(error.message);
        },
    });

    assert.equal(await handle({ id: "activity-1", status: "completed" }), false);
    assert.deepEqual(successes, []);
    assert.deepEqual(errors, ["The server did not confirm the requested activity status."]);
});

test("duplicate in-flight completion events trigger only one success notification", async () => {
    let resolveRequest;
    let requestCount = 0;
    let notificationCount = 0;
    const handle = createCompletionHandler({
        request() {
            requestCount += 1;
            return new Promise((resolve) => {
                resolveRequest = resolve;
            });
        },
        onSuccess() {
            notificationCount += 1;
        },
        onError() {
            assert.fail("A valid completion request should not fail.");
        },
    });

    const detail = { id: "activity-1", status: "completed" };
    const first = handle(detail);
    assert.equal(await handle(detail), false);
    resolveRequest({ id: detail.id, status: "completed" });

    assert.equal(await first, true);
    assert.equal(await handle(detail), false);
    assert.equal(requestCount, 1);
    assert.equal(notificationCount, 1);
});

test("completed edits are read-only and the next active edit re-enables status", () => {
    const select = {};
    setEditStatus(select, "completed");
    assert.deepEqual(select, { disabled: true, value: "completed" });
    setEditStatus(select, "in_progress");
    assert.deepEqual(select, { disabled: false, value: "in_progress" });
});

test("filtered counts report matches without inventing a collection total", () => {
    assert.equal(matchingActivityCount(0), "0 matching activities");
    assert.equal(matchingActivityCount(1), "1 matching activity");
    assert.equal(matchingActivityCount(4), "4 matching activities");
});

test("lost completion and Undo responses are confirmed without repeating saved writes", async () => {
    for (const [target, original] of [["completed", "in_progress"], ["in_progress", "completed"]]) {
        const calls = [];
        const saved = { id: "a", status: target };
        const result = await saveCompletion(async (path, method) => {
            calls.push([method, path]);
            if (method === "POST") throw new TypeError("Failed to fetch");
            return saved;
        }, "a", target, original);
        assert.equal(result, saved);
        const action = target === "completed" ? "complete" : "undo";
        assert.deepEqual(calls, [["POST", "/api/activities/a/" + action], ["GET", "/api/activities/a"]]);
    }
});

test("a dropped request is retried once only after confirming the original state", async () => {
    const calls = [];
    const result = await saveCompletion(async (_, method) => {
        calls.push(method);
        if (calls.length === 1) throw new TypeError("Failed to fetch");
        return { id: "a", status: method === "GET" ? "scheduled" : "completed" };
    }, "a", "completed", "scheduled");
    assert.equal(result.status, "completed");
    assert.deepEqual(calls, ["POST", "GET", "POST"]);
});

test("session and CSRF errors never trigger a retry", async () => {
    let calls = 0;
    await assert.rejects(saveCompletion(async () => {
        calls++;
        throw new Error("Session expired");
    }, "a", "completed", "scheduled"), /Session expired/);
    assert.equal(calls, 1);
});

test("offline and concurrent status changes do not trigger blind writes", async () => {
    for (const offline of [true, false]) {
        const calls = [];
        await assert.rejects(saveCompletion(async (_, method) => {
            calls.push(method);
            if (offline || method === "POST") throw new TypeError("Failed to fetch");
            return { id: "a", status: "in_progress" };
        }, "a", "completed", "scheduled"), /reload/i);
        assert.deepEqual(calls, ["POST", "GET"]);
    }
});
