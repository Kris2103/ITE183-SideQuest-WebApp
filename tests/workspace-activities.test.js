"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createSyncController } = require("../public/static/js/workspace-activities.js");

function response(activities) {
    return { ok: true, json: async () => ({ activities }) };
}

function createHarness(fetcher, cachedActivities = [], search = "") {
    let view;
    let cache = null;
    let cacheClears = 0;
    const controller = createSyncController({
        fetcher,
        render(snapshot) {
            view = snapshot;
        },
        writeCache(activities) {
            cache = activities;
            return true;
        },
        clearCache() {
            cacheClears += 1;
            cache = [];
        },
        search,
    });
    return {
        controller,
        get view() {
            return view;
        },
        get cache() {
            return cache;
        },
        get cacheClears() {
            return cacheClears;
        },
        initialize() {
            return controller.initialize(cachedActivities);
        },
    };
}

test("a successful empty API response removes stale cached activities", async () => {
    const harness = createHarness(async () => response([]), [{ id: "stale-id", title: "Stale" }]);

    await harness.initialize();

    assert.deepEqual(harness.view.activities, []);
    assert.equal(harness.view.authoritative, true);
    assert.equal(harness.view.state, "success");
    assert.deepEqual(harness.cache, []);
});

test("API records replace the cache and include records absent from sessionStorage", async () => {
    const saved = [{ id: "db-id", title: "Saved record", scheduled_date: "2026-12-20" }];
    const harness = createHarness(async () => response(saved), [
        { id: "stale-id", title: "Old cache item" },
    ]);

    await harness.initialize();

    assert.deepEqual(harness.view.activities, saved);
    assert.deepEqual(harness.cache, saved);
});

test("a failed request preserves cached activities and reports an error", async () => {
    const cached = [{ id: "cached-id", title: "Cached record" }];
    const harness = createHarness(async () => {
        throw new Error("Network unavailable");
    }, cached);

    await harness.initialize();

    assert.deepEqual(harness.view.activities, cached);
    assert.equal(harness.view.authoritative, false);
    assert.equal(harness.view.state, "error");
    assert.equal(harness.view.error, "Network unavailable");
    assert.equal(harness.cache, null);
});

test("create, edit, complete, undo, and delete keep the rendered collection synchronized", async () => {
    let serverActivities = [
        { id: "db-1", title: "Original", category: "academics", scheduled_date: "2026-12-20", status: "scheduled" },
    ];
    const harness = createHarness(async () => response(serverActivities));
    await harness.initialize();

    serverActivities = [
        ...serverActivities,
        { id: "db-2", title: "Created", category: "sidequests", scheduled_date: "2026-12-21", status: "scheduled" },
    ];
    await harness.controller.applyMutation("upsert", serverActivities[1]);
    assert.deepEqual(harness.view.activities.map(({ id }) => id), ["db-1", "db-2"]);

    serverActivities[0] = { ...serverActivities[0], title: "Edited" };
    await harness.controller.applyMutation("upsert", serverActivities[0]);
    assert.equal(harness.view.activities[0].title, "Edited");

    serverActivities[0] = {
        ...serverActivities[0],
        status: "completed",
        previous_status: "scheduled",
        completed_at: "2026-12-19T17:00:00+08:00",
    };
    await harness.controller.applyMutation("upsert", serverActivities[0]);
    assert.equal(harness.view.activities[0].status, "completed");
    assert.equal(harness.view.activities[0].completed_at, "2026-12-19T17:00:00+08:00");

    serverActivities[0] = {
        ...serverActivities[0],
        status: "scheduled",
        previous_status: null,
        completed_at: null,
    };
    await harness.controller.applyMutation("upsert", serverActivities[0]);
    assert.equal(harness.view.activities[0].status, "scheduled");
    assert.equal(harness.view.activities[0].completed_at, null);

    serverActivities = serverActivities.filter(({ id }) => id !== "db-1");
    await harness.controller.applyMutation("delete", { id: "db-1" });
    assert.deepEqual(harness.view.activities.map(({ id }) => id), ["db-2"]);
});

test("workspace views forward the activity page's query filters to the API", async () => {
    let requestedUrl = "";
    const harness = createHarness(
        async (url) => {
            requestedUrl = url;
            return response([{ id: "filtered-id", category: "academics", status: "in_progress" }]);
        },
        [{ id: "stale-id" }],
        "?q=chapter&category=academics&status=in_progress&due_from=2026-12-01"
    );

    await harness.initialize();

    const params = new URL(requestedUrl, "http://localhost").searchParams;
    assert.equal(params.get("q"), "chapter");
    assert.equal(params.get("category"), "academics");
    assert.equal(params.get("status"), "in_progress");
    assert.equal(params.get("date_from"), "2026-12-01");
    assert.equal(harness.cacheClears, 1);
    assert.deepEqual(harness.cache, []);
});
