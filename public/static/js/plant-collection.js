/* Load earned plants into the collection and keep failures visible. */
(() => {
    "use strict";

    const section = document.querySelector(".garden-collection");
    if (!section) return;

    const cards = section.querySelector("[data-plant-cards]");
    const empty = section.querySelector("[data-plant-empty]");
    const error = section.querySelector("[data-plant-error]");
    const status = section.querySelector("[data-plant-status]");
    const count = section.querySelector("[data-plant-count]");
    const retry = section.querySelector("[data-plant-retry]");

    function monthLabel(plant) {
        if (typeof plant.month_label === "string" && plant.month_label) {
            return plant.month_label;
        }
        const [year, month] = String(plant.month || "").slice(0, 7).split("-").map(Number);
        if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
            throw new Error("Invalid plant achievement month.");
        }
        return new Date(year, month - 1, 1).toLocaleDateString(undefined, {
            month: "long",
            year: "numeric",
        });
    }

    function createPlantCard(plant) {
        if (
            !plant ||
            typeof plant.id !== "string" ||
            typeof plant.name !== "string" ||
            typeof plant.image_url !== "string" ||
            typeof plant.month !== "string" ||
            typeof plant.earned_at !== "string"
        ) {
            throw new Error("Invalid plant collection record.");
        }

        const label = monthLabel(plant);
        const card = document.createElement("article");
        card.className = "plant-card";
        card.dataset.plantCard = "";
        card.dataset.plantName = plant.name;
        card.dataset.plantMonth = label;
        card.dataset.plantDate = plant.month;
        card.dataset.plantTarget = String(plant.target);
        card.dataset.plantCompleted = String(plant.completed_count);
        card.dataset.plantEarnedAt = plant.earned_at;
        card.dataset.plantInfo =
            `Reached your monthly goal of ${plant.target} completed activities in ${label} to collect a ${plant.name}.`;
        card.dataset.plantImage = plant.image_url;

        const image = document.createElement("img");
        image.src = plant.image_url;
        image.width = 48;
        image.height = 56;
        image.alt = "";

        const details = document.createElement("div");
        const heading = document.createElement("h3");
        heading.textContent = plant.name;

        const time = document.createElement("time");
        time.dateTime = plant.month;
        time.textContent = label;

        const button = document.createElement("button");
        button.type = "button";
        button.className = "button button--ghost";
        button.dataset.plantView = "";
        button.setAttribute("aria-label", `View ${label} plant details`);
        button.textContent = "View details";

        details.append(heading, time, button);
        card.append(image, details);
        return card;
    }

    let latestRequest = 0;
    let shown = null;

    async function loadCollection() {
        const requestId = ++latestRequest;
        // Keep earned plants visible while checking for new ones.
        if (shown === null) {
            error.hidden = true;
            status.hidden = false;
            status.textContent = "Loading your collection…";
        }

        try {
            const response = await fetch("/api/plant-collection", {
                headers: { Accept: "application/json" },
                credentials: "same-origin",
            });
            const payload = await response.json();
            if (!response.ok || !payload.ok || !Array.isArray(payload.plants)) {
                throw new Error("Unable to load the plant collection.");
            }
            if (requestId !== latestRequest) return;

            // Leave unchanged cards in place so keyboard focus is not lost.
            const received = JSON.stringify(payload.plants);
            if (received !== shown) {
                const plantCards = payload.plants.map(createPlantCard);
                cards.replaceChildren(...plantCards);
                cards.hidden = plantCards.length === 0;
                empty.hidden = plantCards.length !== 0;
                count.textContent = `${plantCards.length} collected`;
                shown = received;
            }
            status.hidden = true;
            error.hidden = true;
        } catch (_error) {
            if (requestId !== latestRequest || shown !== null) return;
            status.hidden = true;
            error.hidden = false;
            count.textContent = "Unavailable";
        }
    }

    retry.addEventListener("click", loadCollection);
    // The garden reloads after activity and goal changes, which can earn a plant.
    document.addEventListener("sidequest:garden-loaded", loadCollection);
    loadCollection();
})();
