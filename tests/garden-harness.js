"use strict";

const { readFileSync } = require("node:fs");
const vm = require("node:vm");

const settle = () => new Promise(resolve => setImmediate(resolve));
const december = {
    month: "2026-12", current_month: "2026-12", label: "December 2026",
    completed: 0, target: 20, rollover_at: "2026-12-31T16:00:00Z",
};

// Exercise the actual page scripts with deterministic timers and API responses.
async function page(first = december, preview = false, insights = null) {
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
                querySelectorAll: selector => selector === "[data-insight-period]"
                    ? [element("period")] : milestones,
                children: [],
                append(...nodes) { this.children.push(...nodes); },
                replaceChildren() { this.children = []; },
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
        createElement: key => element(Symbol(key)),
        createTextNode: textContent => ({ textContent }),
    });
    element("[data-insights-retry]").querySelector = () => element("retryInsights");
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
            if (url.startsWith("/api/insights")) {
                const data = await insights(url.split("=")[1]);
                return { ok: !!data, json: async () => ({ ok: !!data, insights: data }) };
            }
            const data = response;
            return { ok: !!data, json: async () => ({ garden: data, error: "Unavailable" }) };
        },
    });
    const scripts = ["garden-sync"];
    if (insights) scripts.push("insights");
    scripts.push("garden");
    for (const file of scripts) {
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

module.exports = { page, december, settle };
