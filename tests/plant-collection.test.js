"use strict";

const { readFileSync } = require("node:fs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");

const settle = () => new Promise((resolve) => setImmediate(resolve));
const read = (name) => readFileSync(require.resolve(`../public/static/js/${name}.js`), "utf8");
const plant = (month) => ({
    id: `plant-${month}`, month: `${month}-01`, month_label: month, name: "Monthly Bloom",
    image_url: "/bloom.svg", target: 2, completed_count: 2, earned_at: "2026-12-05T10:00:00Z",
});

function element() {
    return Object.assign(new EventTarget(), {
        dataset: {}, hidden: true, children: [],
        setAttribute() {},
        append(...nodes) { this.children.push(...nodes); },
        replaceChildren(...nodes) { this.children = nodes; },
    });
}

async function page(firstResponse) {
    const parts = {};
    for (const name of ["cards", "empty", "error", "status", "count", "retry"]) {
        parts[name] = element();
    }
    const section = { querySelector: (key) => parts[key.slice("[data-plant-".length, -1)] };
    const document = Object.assign(new EventTarget(), {
        querySelector: () => section,
        createElement: element,
    });
    let respond = firstResponse;
    const context = vm.createContext({
        document,
        fetch: async () => {
            const plants = await respond();
            return { ok: Boolean(plants), json: async () => ({ ok: Boolean(plants), plants }) };
        },
    });
    vm.runInContext(read("plant-collection"), context);
    await settle();
    return {
        ...parts,
        async refresh(next) {
            respond = next;
            document.dispatchEvent(new Event("sidequest:garden-loaded"));
            await settle();
        },
        async clickRetry(next) {
            respond = next;
            parts.retry.dispatchEvent(new Event("click"));
            await settle();
        },
    };
}

test("a plant earned after page load appears with its earned date", async () => {
    const p = await page(() => []);
    assert.equal(p.empty.hidden, false);
    assert.equal(p.count.textContent, "0 collected");
    await p.refresh(() => [plant("2026-12")]);
    assert.equal(p.empty.hidden, true);
    assert.equal(p.cards.hidden, false);
    assert.equal(p.count.textContent, "1 collected");
    assert.equal(p.cards.children[0].dataset.plantEarnedAt, "2026-12-05T10:00:00Z");
});

test("a failed first load can be retried", async () => {
    const p = await page(() => null);
    assert.equal(p.error.hidden, false);
    assert.equal(p.status.hidden, true);
    assert.equal(p.count.textContent, "Unavailable");
    await p.clickRetry(() => [plant("2026-12")]);
    assert.equal(p.error.hidden, true);
    assert.equal(p.cards.children.length, 1);
});

test("a failed or unchanged refresh keeps the cards in place", async () => {
    const p = await page(() => [plant("2026-12")]);
    const [card] = p.cards.children;
    await p.refresh(() => null);
    assert.equal(p.error.hidden, true);
    await p.refresh(() => [plant("2026-12")]);
    assert.equal(p.cards.children[0], card);
});

test("an older response cannot replace a newer collection", async () => {
    let finishOld;
    const p = await page(() => new Promise((resolve) => { finishOld = resolve; }));
    await p.refresh(() => [plant("2026-12")]);
    finishOld([]);
    await settle();
    assert.equal(p.cards.children.length, 1);
});

test("the garden script leaves plant cards to the collection script", () => {
    assert.doesNotMatch(read("garden"), /data-plant-cards/);
});
