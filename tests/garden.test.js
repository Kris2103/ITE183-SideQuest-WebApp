"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");

const settle = () => new Promise(resolve => setImmediate(resolve));
const december = {
    month: "2026-12", current_month: "2026-12", label: "December 2026",
    completed: 0, target: 20, rollover_at: "2026-12-31T16:00:00Z",
};

// Exercise the actual page scripts with deterministic timers and API responses.
async function page(first = december, preview = false) {
    const elements = new Map();
    const timers = new Map();
    const calls = [];
    let now = Date.parse(december.rollover_at) - 1000;
    let response = first;
    let channel;
    const stages = ["Seed", "Sprout", "Growing", "Budding", "Bloom"];

    function element(key) {
        if (!elements.has(key)) {
            const node = new EventTarget();
            Object.assign(node, {
                hidden: true, dataset: {}, querySelector: element, appendChild() {}, remove() {},
                setAttribute(name, value) { this[name] = value; },
                removeAttribute(name) { delete this[name]; },
                querySelectorAll: () => milestones,
                closest: () => null,
            });
            elements.set(key, node);
        }
        return elements.get(key);
    }
    const milestones = stages.map((name, i) => {
        const item = element(name);
        item.dataset = { milestoneName: name, milestoneThreshold: i * 25 };
        item.querySelector = () => null;
        return item;
    });
    const document = Object.assign(new EventTarget(), {
        querySelector: key => (!preview && key === "[data-garden-preview]") ||
            key === "[data-plant-cards]" ? null : element(key),
        getElementById: element,
        createElement: key => element(key),
    });
    element("[data-garden-root]").querySelector = document.querySelector;
    const window = Object.assign(new EventTarget(), {
        setTimeout(fn, delay) { timers.set(fn, now + delay); return fn; },
        clearTimeout(fn) { timers.delete(fn); },
        BroadcastChannel: class {
            constructor() { channel = this; }
            postMessage() {}
        },
    });
    const context = vm.createContext({
        window, document, Event, CustomEvent, BroadcastChannel: window.BroadcastChannel,
        Date: class extends Date { static now() { return now; } },
        async fetch(url) {
            calls.push(url);
            const data = response;
            return { ok: !!data, json: async () => ({ garden: data, error: "Unavailable" }) };
        },
    });
    for (const file of ["garden-sync", "garden"]) {
        vm.runInContext(readFileSync(require.resolve("../public/static/js/" + file + ".js"), "utf8"), context);
    }
    await settle();
    return {
        element, calls, milestones, channel, window, document,
        respond(data) { response = data; },
        async click(key) { element(key).dispatchEvent(new Event("click")); await settle(); },
        async advance(ms = 100) {
            now += ms;
            for (const [fn, due] of [...timers]) {
                if (due <= now && timers.delete(fn)) fn();
            }
            await settle();
        },
    };
}

test("progress, preview, current milestone and accessible text agree at every boundary", async () => {
    for (const [completed, stage, percent] of [
        [249, "Seed", 24.9], [250, "Sprout", 25], [499, "Sprout", 49.9],
        [500, "Growing", 50], [749, "Growing", 74.9], [750, "Budding", 75],
        [999, "Budding", 99.9], [1000, "Bloom", 100], [1100, "Bloom", 100],
    ]) {
        const { element, milestones } = await page({ ...december, completed, target: 1000 });
        assert.equal(element("[data-garden-stage-summary]").textContent, stage + " · " + percent + "%");
        const meter = element("[data-garden-progress]");
        assert.equal(meter["aria-valuetext"], percent + "%");
        assert.ok(meter["aria-label"].includes(percent + "%, " + stage));
        assert.equal(meter.value, Math.min(completed, 1000));
        assert.equal(milestones.find(item => item["aria-current"]).dataset.milestoneName, stage);
        const input = element("goal-target-input");
        input.value = "1000";
        input.dispatchEvent(new Event("input"));
        assert.ok(element("[data-goal-preview]").textContent.includes(percent + "%"));
    }
});

test("failed initial load hides placeholder progress and retry restores genuine zero", async () => {
    const p = await page(null);
    assert.equal(p.element("[data-garden-content]").hidden, true);
    assert.equal(p.element("[data-garden-retry]").hidden, false);
    assert.match(p.element("[data-garden-status]").textContent, /unavailable/);
    p.respond(december);
    await p.click("button");
    assert.equal(p.element("[data-garden-content]").hidden, false);
    assert.equal(p.element("[data-garden-retry]").hidden, true);
    assert.equal(p.element("[data-garden-stage-summary]").textContent, "Seed · 0%");
});

test("failed navigation restores selection and editing, retry requests the failed month", async () => {
    const p = await page();
    p.respond(null);
    await p.click("[data-garden-prev]");
    assert.equal(p.element("[data-garden-month-select]").value, "2026-12");
    assert.equal(p.element("[data-open-goal-modal]").disabled, false);
    p.respond({ ...december, month: "2026-11" });
    await p.click("button");
    assert.equal(p.calls.at(-1), "/api/garden?month=2026-11");
    assert.equal(p.element("[data-garden-month-select]").value, "2026-11");
});

test("profile midnight follows the new month while historical navigation stays pinned", async () => {
    for (const historical of [false, true]) {
        const p = await page();
        if (historical) {
            p.respond({ ...december, month: "2026-11" });
            await p.click("[data-garden-prev]");
        }
        const month = historical ? "2026-11" : "2027-01";
        p.respond({ ...december, month, current_month: "2027-01", rollover_at: "2027-01-31T16:00:00Z" });
        const count = p.calls.length;
        await p.advance(999);
        assert.equal(p.calls.length, count);
        await p.advance(1);
        await p.advance();
        assert.equal(p.calls.length, count + 1);
        assert.equal(p.calls.at(-1), historical ? "/api/garden?month=2026-11" : "/api/garden");
        assert.equal(p.element("[data-garden-month-select]").value, month);
        p.window.dispatchEvent(new Event("focus"));
        await p.advance();
        assert.equal(p.element("[data-garden-month-select]").value, month);
    }
});

test("successful completion, undo, CRUD and remote changes refresh once per mutation", async () => {
    const p = await page();
    const fire = (name, detail) => p.document.dispatchEvent(new CustomEvent("sidequest:activity-" + name, { detail }));
    fire("toggle-complete");
    fire("toggle-rollback");
    await p.advance();
    assert.equal(p.calls.length, 1);
    for (const completed of [1, 0]) {
        const count = p.calls.length;
        p.respond({ ...december, completed });
        fire("update", { completionChange: true });
        fire("toggle-saved");
        p.window.dispatchEvent(new Event("focus"));
        await p.advance();
        assert.equal(p.calls.length, count + 1);
        assert.equal(p.element("[data-garden-progress]").value, completed);
    }
    for (const name of ["create", "update", "delete"]) {
        fire(name);
        await p.advance();
    }
    assert.equal(p.calls.length, 6);
    p.channel.onmessage();
    await p.advance();
    assert.equal(p.calls.length, 7);
});

test("Overview uses monthly progress independently of the scheduled-activity count", async () => {
    const p = await page({ ...december, completed: 200, target: 201 }, true);
    assert.deepEqual(p.calls, ["/api/garden/summary"]);
    assert.match(p.element("[data-garden-status]").textContent, /Budding · 99.5% .*200 of 201/);
    p.respond({ ...december, completed: 20 });
    p.document.dispatchEvent(new Event("sidequest:activity-update"));
    await p.advance();
    assert.match(p.element("[data-garden-status]").textContent, /Bloom · 100%/);
    assert.equal(p.element("[data-progress-summary]").textContent, undefined);
});
