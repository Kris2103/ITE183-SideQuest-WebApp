"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
    createApi,
    createNotificationSync,
    relativeTime,
} = require("../public/static/js/account-sync.js");

const reply = (body, status = 200) => ({
    ok: status < 400,
    status,
    redirected: false,
    json: async () => body,
});

test("saves run in order and a failure does not block the next save", async () => {
    const started = [];
    let failFirst;
    const api = createApi((url, options) => {
        started.push(JSON.parse(options.body).appearance);
        assert.equal(options.headers["X-CSRF-Token"], "token");
        if (started.length === 1) return new Promise((_, reject) => { failFirst = reject; });
        return Promise.resolve(reply({ ok: true, profile: {} }));
    }, "token");

    const first = api.save("/api/profile", "PATCH", { appearance: "dark" });
    const second = api.save("/api/profile", "PATCH", { appearance: "cozy" });
    await new Promise(setImmediate);
    assert.deepEqual(started, ["dark"]);
    failFirst(new TypeError("offline"));
    await assert.rejects(first, /could not be reached/);
    await second;
    assert.deepEqual(started, ["dark", "cozy"]);
});

test("server messages and expired sessions become readable errors", async () => {
    const results = [
        [reply({ ok: false, error: "Username is required." }, 400), /Username is required/],
        [{ ...reply({}), redirected: true }, /session may have expired/],
        [reply({}, 413), /too large/],
    ];
    for (const [response, message] of results) {
        const api = createApi(async () => response, "token");
        await assert.rejects(api.save("/api/profile", "PATCH", { bio: "" }), message);
    }
});

test("a list requested before marking read cannot restore the unread state", async () => {
    let finishLoad;
    const shown = [];
    const sync = createNotificationSync(
        {
            get: () => new Promise((resolve) => { finishLoad = resolve; }),
            save: async () => ({ ok: true }),
        },
        { show: (items) => shown.push(items), onReadError: assert.fail }
    );
    const loading = sync.refresh();
    await sync.markRead({ ids: ["a"] });
    finishLoad({ notifications: [{ id: "a", unread: true }] });
    await loading;
    assert.deepEqual(shown, []);
});

test("a failed read is reported and the saved list is restored", async () => {
    const shown = [];
    const errors = [];
    const sync = createNotificationSync(
        {
            get: async () => ({ notifications: [{ id: "a", unread: true }] }),
            save: async () => { throw new Error("offline"); },
        },
        { show: (items) => shown.push(items), onReadError: (error) => errors.push(error.message) }
    );
    await sync.markRead({ ids: ["a"] });
    assert.deepEqual(errors, ["offline"]);
    assert.equal(shown[0][0].unread, true);
});

test("relative times", () => {
    const now = Date.parse("2026-12-22T12:00:00Z");
    assert.equal(relativeTime("2026-12-22T11:59:40Z", now), "Just now");
    assert.equal(relativeTime("2026-12-22T11:15:00Z", now), "45m ago");
    assert.equal(relativeTime("2026-12-22T09:00:00Z", now), "3h ago");
    assert.equal(relativeTime("2026-12-20T11:00:00Z", now), "2d ago");
});
