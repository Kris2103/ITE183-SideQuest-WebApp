"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { page, december, settle } = require("./garden-harness");

const november = { ...december, month: "2026-11", label: "November 2026" };
const january = {
    ...december, month: "2027-01", current_month: "2027-01", label: "January 2027",
    rollover_at: "2027-01-31T16:00:00Z",
};

function result(month, done = 3, previous = 1) {
    const index = [november, december, january].findIndex(d => d.month === month);
    const category = (key, total, completed, rate) => ({ key, label: key, total, completed, rate });
    const series = labels => labels.map((label, i) => ({ label, count: i ? 0 : done }));
    return {
        month, month_label: [november, december, january][index].label, timezone: "Asia/Manila",
        totals: { total: 13, completed: 8, scheduled: 3, in_progress: 2, completion_rate: 61.5 },
        categories: [category("academics", 5, 3, 60), category("extracurriculars", 3, 2, 66.7),
            category("sidequests", 5, 3, 60)],
        monthly: { completed: done, previous_completed: previous, active_days: done ? 1 : 0,
            previous_label: ["October 2026", "November 2026", "December 2026"][index],
            change_percent: previous ? (done - previous) * 100 / previous : done ? null : 0 },
        weekly: series(["Dec 1–6", "Dec 7–13", "Dec 14–20", "Dec 21–27", "Dec 28–31"]),
        weekdays: series(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]),
    };
}

const open = (fetcher = result) => page(december, false, fetcher);
const requests = p => p.calls.filter(url => url.startsWith("/api/insights"));
const text = (p, name) => p.element("[data-insight-" + name + "]").textContent;

test("one initial load renders all five overall metrics and a separate monthly comparison", async () => {
    const p = await open();
    assert.deepEqual(p.calls, ["/api/garden", "/api/insights?month=2026-12"]);
    assert.deepEqual(["total", "completed", "scheduled", "in-progress", "completion-rate"].map(k => text(p, k)),
        ["13", "8", "3", "2", "61.5%"]);
    assert.equal(text(p, "monthly-change"), "+200%");
    assert.equal(text(p, "previous"), "1 completed in November 2026");
    assert.equal(p.element("period").textContent, december.label);
    const rows = p.element("[data-insight-categories]").children;
    assert.equal(rows.length, 3);
    assert.equal(rows[1].children.length, 3);
    assert.match(rows[1].children[1].children[1].textContent, /66.7%/);
});

test("overview and category percentages distinguish almost complete from complete", async () => {
    for (const [done, rate] of [[1999, 99.9], [2000, 100]]) {
        const p = await open(month => {
            const data = result(month);
            data.totals = { total: 2000, completed: done, scheduled: 2000 - done, in_progress: 0, completion_rate: rate };
            for (const c of data.categories) c.total = c.completed = c.rate = 0;
            Object.assign(data.categories[0], { total: 2000, completed: done, rate });
            return data;
        });
        assert.equal(text(p, "completion-rate"), rate + "%");
        const [category] = p.element("[data-insight-categories]").children;
        assert.ok(category.children[1].children[1].textContent.endsWith(rate + "%"));
    }
});

test("weekly and weekday meters include the period and correct plural", async () => {
    const p = await open(month => result(month, 1));
    assert.equal(p.element("[data-insight-weekly]").children[0].children[1]["aria-label"], "Dec 1–6, 1 completion");
    assert.equal(p.element("[data-insight-weekdays]").children[1].children[1]["aria-label"], "Tue, 0 completions");
});

test("empty account and a zero previous month never divide by zero", async () => {
    const p = await open(month => {
        const data = result(month, 0, 0);
        for (const key in data.totals) data.totals[key] = 0;
        for (const c of data.categories) c.total = c.completed = c.rate = 0;
        return data;
    });
    assert.equal(text(p, "completion-rate"), "0%");
    assert.equal(text(p, "monthly-change"), "No change");
    const next = await open(month => result(month, 2, 0));
    assert.equal(text(next, "monthly-change"), "New completions");
});

test("success events from CRUD and both toggle directions refresh exactly once", async () => {
    const p = await open();
    const fire = (key, detail) => p.document.dispatchEvent(new CustomEvent("sidequest:activity-" + key, { detail }));
    fire("toggle-complete");
    fire("toggle-rollback");
    await p.advance();
    assert.equal(requests(p).length, 1);
    for (const key of ["create", "update", "toggle-saved", "toggle-saved", "delete"]) {
        const before = requests(p).length;
        if (key === "toggle-saved") fire("update", { completionChange: true });
        fire(key);
        await p.advance();
        assert.equal(requests(p).length, before + 1);
    }
});

test("remote changes, focus and cached pages use Garden's coalesced refresh", async () => {
    const p = await open();
    p.channel.onmessage();
    p.window.dispatchEvent(new Event("focus"));
    await p.advance();
    assert.equal(requests(p).length, 2);
    p.window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
    await p.advance();
    assert.equal(requests(p).length, 3);
});

test("Manila midnight refreshes the resolved month and preserves pinned history", async () => {
    for (const history of [false, true]) {
        const p = await open();
        if (history) {
            p.respond(november);
            await p.click("[data-garden-prev]");
        }
        const target = history ? november : january;
        p.respond({ ...target, current_month: january.month, rollover_at: january.rollover_at });
        await p.advance(1000);
        await p.advance();
        assert.equal(requests(p).at(-1), "/api/insights?month=" + target.month);
        assert.equal(p.element("period").textContent, target.label);
    }
});

test("initial and malformed responses hide statistics until successful retry", async () => {
    const replies = [null, {}, result(november.month), { ...result(december.month), weekdays: [] }, result(december.month)];
    const p = await open(() => replies.shift());
    while (replies.length) {
        assert.equal(p.element("[data-insights-content]").hidden, true);
        assert.equal(p.element("[data-insights-retry]").hidden, false);
        assert.equal(p.element("[data-garden-content]").hidden, false);
        await p.click("retryInsights");
    }
    assert.equal(p.element("[data-insights-content]").hidden, false);
    assert.equal(p.element("[data-insights-error]").hidden, true);
});

test("historical failure hides prior data and retries only the failed month", async () => {
    let fails = true;
    const p = await open(month => fails && month === november.month ? null : result(month));
    p.respond(november);
    await p.click("[data-garden-prev]");
    assert.equal(p.element("[data-insights-content]").hidden, true);
    assert.equal(p.element("[data-garden-month-select]").value, november.month);
    fails = false;
    await p.click("retryInsights");
    assert.deepEqual(p.calls.slice(-2), Array(2).fill("/api/insights?month=2026-11"));
    assert.equal(p.element("period").textContent, november.label);
});

test("a late success or failure cannot replace a newer month", async () => {
    for (const old of [result(november.month), null]) {
        let release;
        const p = await open(month => month === november.month ? new Promise(resolve => { release = resolve; }) : result(month));
        p.respond(november);
        await p.click("[data-garden-prev]");
        p.respond(december);
        await p.click("[data-garden-today]");
        release(old);
        await settle();
        assert.equal(p.element("period").textContent, december.label);
        assert.equal(p.element("[data-insights-error]").hidden, true);
    }
});
