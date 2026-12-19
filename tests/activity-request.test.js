"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createController } = require("../public/static/js/activity-request.js");

function deferred() {
    let resolve;
    const promise = new Promise((resolvePromise) => {
        resolve = resolvePromise;
    });
    return { promise, resolve };
}

function response(activities) {
    return { ok: true, json: async () => ({ activities }) };
}

function createView(initialActivities = []) {
    const view = {
        loading: false,
        activities: initialActivities,
        empty: false,
        error: null,
    };
    const callbacks = {
        onLoading(isLoading) {
            view.loading = isLoading;
        },
        onSuccess(activities) {
            view.activities = activities;
            view.empty = activities.length === 0;
            view.error = null;
        },
        onError(error) {
            view.error = error.message;
        },
    };
    return { view, callbacks };
}

test("keeps loading visible until successful results replace the list", async () => {
    const pending = deferred();
    const { view, callbacks } = createView([{ id: "old" }]);
    const controller = createController(() => pending.promise);

    const load = controller.load("/api/activities", callbacks);
    assert.equal(view.loading, true);
    assert.deepEqual(view.activities, [{ id: "old" }]);

    pending.resolve(response([{ id: "saved" }]));
    const result = await load;

    assert.equal(result.status, "success");
    assert.equal(view.loading, false);
    assert.deepEqual(view.activities, [{ id: "saved" }]);
    assert.equal(view.empty, false);
    assert.equal(view.error, null);
});

test("shows the empty state only for a successful empty response", async () => {
    const { view, callbacks } = createView();
    const controller = createController(async () => response([]));

    const result = await controller.load("/api/activities", callbacks);

    assert.equal(result.status, "success");
    assert.equal(view.loading, false);
    assert.deepEqual(view.activities, []);
    assert.equal(view.empty, true);
    assert.equal(view.error, null);
});

test("preserves existing activities and reports a failed API response", async () => {
    const { view, callbacks } = createView([{ id: "still-visible" }]);
    let requestCount = 0;
    const controller = createController(async () => {
        requestCount += 1;
        return {
            ok: false,
            json: async () => ({ error: "Could not load activities." }),
        };
    });

    const result = await controller.load("/api/activities", callbacks);

    assert.equal(result.status, "error");
    assert.equal(view.loading, false);
    assert.deepEqual(view.activities, [{ id: "still-visible" }]);
    assert.equal(view.empty, false);
    assert.equal(view.error, "Could not load activities.");
    assert.equal(requestCount, 1);
});

test("renders only the newest response when requests overlap", async () => {
    const pending = [];
    const rendered = [];
    const controller = createController((url, options) => {
        const request = deferred();
        pending.push({ url, options, ...request });
        return request.promise;
    });
    const callbacks = {
        onSuccess(activities) {
            rendered.push(activities);
        },
    };

    const first = controller.load("/api/activities?q=old", callbacks);
    const second = controller.load("/api/activities?q=new", callbacks);

    assert.equal(pending.length, 2);
    assert.equal(pending[0].options.signal.aborted, true);
    pending[1].resolve(response([{ id: "new" }]));
    assert.equal((await second).status, "success");
    pending[0].resolve(response([{ id: "old" }]));
    assert.equal((await first).status, "stale");
    assert.deepEqual(rendered, [[{ id: "new" }]]);
});
