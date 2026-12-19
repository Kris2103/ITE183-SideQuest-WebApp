/* Member 2: My Activities Checklist, Tab Switching, Filtering, Sorting & Summary Sync + Member 4 Hooks */
(() => {
    "use strict";

    if (window.__sqActivityFiltersInitialized) return;
    window.__sqActivityFiltersInitialized = true;

    const MONTH_MAP = {
        jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
        jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
    };

    const STATUS_LABELS = {
        scheduled: "Scheduled",
        in_progress: "In Progress",
        completed: "Completed",
    };

    const STATUS_ORDER = {
        scheduled: 1,
        in_progress: 2,
        completed: 3,
    };

    const DIFFICULTY_ORDER = {
        easy: 1,
        medium: 2,
        hard: 3,
    };

    const KNOWN_CATEGORIES = new Set(["academics", "extracurriculars", "sidequests"]);

    function slugify(value) {
        return String(value || "")
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "_")
            .replace(/^_+|_+$/g, "");
    }

    function normalizeCategory(raw) {
        const key = slugify(raw);
        if (!key || key === "all" || key === "all_activities") return "";
        return key;
    }

    function normalizeStatus(raw) {
        const key = slugify(raw);
        if (!key || key === "all" || key === "all_statuses" || key === "any") return "";
        if (key === "in_progress" || key === "scheduled" || key === "completed") return key;
        return "";
    }

    function findApplyButton() {
        const explicit = document.querySelector("[data-apply-filters]");
        if (explicit) return explicit;
        const candidates = document.querySelectorAll('button, input[type="submit"], input[type="button"]');
        for (const el of candidates) {
            const label = (el.tagName === "INPUT" ? el.value : el.textContent || "").trim().toLowerCase();
            if (label === "apply filters" || label === "apply filter") return el;
        }
        return null;
    }

    const applyBtn = findApplyButton();
    if (!applyBtn) return;

    const filterForm = applyBtn.closest("form");
    if (filterForm && filterForm.hasAttribute("data-server-filter")) return;
    if (filterForm) filterForm.setAttribute("data-no-loading", "");

    const filterScope = filterForm || applyBtn.closest("section, .core-card, main") || document;

    /* ---------- Locate Rows (Supports BOTH <table> and <div>/<li>/flex/grid layouts) ---------- */
    function detectTableLayout() {
        const explicit = document.querySelector("[data-activities-table], .activities-table");
        if (explicit && explicit.tBodies && explicit.tBodies[0]) {
            return { table: explicit, container: explicit.tBodies[0] };
        }
        const tables = Array.from(document.querySelectorAll("table"));
        for (const table of tables) {
            const headerText = (table.tHead ? table.tHead.textContent : table.textContent.slice(0, 120)).toLowerCase();
            if (headerText.includes("activity") && (headerText.includes("status") || headerText.includes("due"))) {
                if (table.tBodies && table.tBodies[0]) {
                    return { table, container: table.tBodies[0] };
                }
            }
        }
        if (tables[0] && tables[0].tBodies && tables[0].tBodies[0]) {
            return { table: tables[0], container: tables[0].tBodies[0] };
        }
        return null;
    }

    function detectNonTableLayout() {
        const activityList = document.querySelector(".activities-list");
        if (activityList) {
            return {
                table: null,
                container: activityList,
                rows: Array.from(activityList.querySelectorAll(".activities-row:not(.activities-column-head)")),
            };
        }

        // Find action buttons ("View details") to reliably trace the row elements & their parent list
        const actionTriggers = Array.from(document.querySelectorAll("button, a")).filter(
            (el) => (el.textContent || "").trim().toLowerCase() === "view details"
        );
        if (!actionTriggers.length) return null;

        // Walk up from the first "View details" button to find the repeating row sibling container
        let candidate = actionTriggers[0];
        while (candidate && candidate !== document.body) {
            const parent = candidate.parentElement;
            if (!parent) break;
            const matchingSiblings = Array.from(parent.children).filter((child) => {
                if (child.hasAttribute("data-filter-empty-row")) return false;
                return child.querySelector('input[type="checkbox"]') || /view details/i.test(child.textContent || "");
            });
            if (matchingSiblings.length >= actionTriggers.length && matchingSiblings.length > 0) {
                return { table: null, container: parent, rows: matchingSiblings };
            }
            candidate = parent;
        }
        return null;
    }

    const tableLayout = detectTableLayout();
    const layout = tableLayout || detectNonTableLayout();
    if (!layout || !layout.container) return;

    const isTable = Boolean(layout.table);
    const table = layout.table;
    const rowsContainer = layout.container;

    /* ---------- Detect Table Column Indices (if <table>) ---------- */
    const columnIndices = (() => {
        if (!isTable) return { activity: 0, category: 1, due: 2, status: 3, totalCols: 5 };
        const headers = table.tHead ? Array.from(table.tHead.querySelectorAll("th")) : [];
        let activity = 0;
        let category = 1;
        let due = 2;
        let status = 3;

        headers.forEach((th, idx) => {
            const label = (th.textContent || "").trim().toLowerCase();
            if (label.includes("activity") || label.includes("title")) activity = idx;
            else if (label.includes("category")) category = idx;
            else if (label.includes("due") || label.includes("date")) due = idx;
            else if (label.includes("status")) status = idx;
        });

        return { activity, category, due, status, totalCols: Math.max(headers.length, 5) };
    })();

    const allRows = isTable
        ? Array.from(rowsContainer.rows).filter((row) => {
              if (row.hasAttribute("data-filter-empty-row")) return false;
              if (row.cells.length === 1 && row.cells[0].colSpan > 1) return false;
              return true;
          })
        : layout.rows.filter((el) => {
              if (el.hasAttribute("data-filter-empty-row")) return false;
              const txt = (el.textContent || "").trim().toLowerCase();
              // Skip header row if a non-table layout places column labels as the first child
              if (txt.includes("activity") && txt.includes("category") && txt.includes("actions") && !el.querySelector('input[type="checkbox"]')) {
                  return false;
              }
              return true;
          });

    /* ---------- Locate Filter Controls ---------- */
    function findControlByLabel(keywords, tagSelector) {
        const labels = Array.from(filterScope.querySelectorAll("label"));
        for (const label of labels) {
            const text = (label.textContent || "").trim().toLowerCase();
            if (!keywords.some((kw) => text.includes(kw))) continue;
            if (label.htmlFor) {
                const target = document.getElementById(label.htmlFor);
                if (target && target.matches(tagSelector)) return target;
            }
            const nested = label.querySelector(tagSelector);
            if (nested) return nested;
            const next = label.nextElementSibling;
            if (next && next.matches(tagSelector)) return next;
        }
        return null;
    }

    const searchInput =
        filterScope.querySelector('[name="q"], [name="search"], [data-filter="search"], input[type="search"]') ||
        findControlByLabel(["search"], "input") ||
        filterScope.querySelector('input[type="text"]');

    const selects = Array.from(filterScope.querySelectorAll("select"));
    const statusSelect =
        filterScope.querySelector('[name="status"], [data-filter="status"]') ||
        findControlByLabel(["status"], "select") ||
        selects[0] ||
        null;

    const sortSelect =
        filterScope.querySelector('[name="sort"], [name="sort_by"], [data-filter="sort"]') ||
        findControlByLabel(["sort"], "select") ||
        selects.find((sel) => sel !== statusSelect) ||
        null;

    const dateInputs = Array.from(filterScope.querySelectorAll('input[type="date"]'));
    const dueFromInput =
        filterScope.querySelector('[name="due_from"], [name="date_from"], [name="from"], [data-filter="due_from"]') ||
        findControlByLabel(["due from", "from"], 'input[type="date"]') ||
        dateInputs[0] ||
        null;

    const dueToInput =
        filterScope.querySelector('[name="due_to"], [name="date_to"], [name="to"], [data-filter="due_to"]') ||
        findControlByLabel(["due to", "to"], 'input[type="date"]') ||
        dateInputs.find((inp) => inp !== dueFromInput) ||
        null;

    /* ---------- Locate Category Tabs (Strict Exclusion of Table/Rows & Sidebar) ---------- */
    function getCategoryTabs() {
        const explicit = Array.from(document.querySelectorAll("[data-category-tab], [data-category-filter]")).filter(
            (el) => !rowsContainer.contains(el)
        );
        if (explicit.length) return explicit;

        return Array.from(document.querySelectorAll('a, button, [role="tab"]')).filter((el) => {
            if (el === applyBtn || rowsContainer.contains(el)) return false;
            if (el.closest("table, aside, nav.sidebar, form")) return false;
            if (table && table.contains(el)) return false;
            const slug = slugify(el.textContent || "");
            return ["all_activities", "all", "academics", "extracurriculars", "sidequests"].includes(slug);
        });
    }

    const categoryTabs = getCategoryTabs();

    function getTabCategory(tab) {
        const dataCat = tab.dataset.categoryTab ?? tab.dataset.categoryFilter ?? tab.dataset.category;
        if (dataCat !== undefined) return normalizeCategory(dataCat);
        const href = tab.getAttribute("href");
        if (href && href.includes("category=")) {
            try {
                const url = new URL(href, window.location.origin);
                return normalizeCategory(url.searchParams.get("category") || "");
            } catch (_) {
                // fallback to label text
            }
        }
        return normalizeCategory(tab.textContent || "");
    }

    function syncActiveTabUI(activeCat) {
        const targetCat = normalizeCategory(activeCat);
        categoryTabs.forEach((tab) => {
            const isMatch = getTabCategory(tab) === targetCat;
            tab.dataset.sqTabActive = String(isMatch);
            if (tab.getAttribute("role") === "tab") {
                tab.setAttribute("aria-selected", String(isMatch));
            } else if (tab.tagName === "A") {
                if (isMatch) tab.setAttribute("aria-current", "page");
                else tab.removeAttribute("aria-current");
            }
        });
    }

    /* ---------- Locate Summary Counters (Scoped Strictly to Summary Card) ---------- */
    function findSummaryCountEl(labelKeyword) {
        const headings = Array.from(document.querySelectorAll("h1, h2, h3, h4, p, div"));
        const summaryHeading = headings.find(
            (el) => el.children.length === 0 && (el.textContent || "").trim().toLowerCase() === "activity summary"
        );
        const card = summaryHeading
            ? summaryHeading.closest("section, .core-card, article") || summaryHeading.parentElement
            : null;
        if (!card) return null;

        const nodes = Array.from(card.querySelectorAll("*"));
        for (const node of nodes) {
            if (node.children.length > 0) continue;
            if ((node.textContent || "").trim().toLowerCase() === labelKeyword) {
                const next = node.nextElementSibling;
                if (next && /^\d+$/.test((next.textContent || "").trim())) return next;
                const prev = node.previousElementSibling;
                if (prev && /^\d+$/.test((prev.textContent || "").trim())) return prev;
            }
        }
        return null;
    }

    const summaryCounters = {
        scheduled: document.querySelector('[data-summary-count="scheduled"]') || findSummaryCountEl("scheduled"),
        in_progress: document.querySelector('[data-summary-count="in_progress"]') || findSummaryCountEl("in progress"),
        completed: document.querySelector('[data-summary-count="completed"]') || findSummaryCountEl("completed"),
    };

    /* ---------- Date Parsing (Timezone-Safe YYYYMMDD Integer) ---------- */
    function parseDateToKey(raw) {
        const text = String(raw || "").trim();
        if (!text) return null;

        const isoMatch = text.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
        if (isoMatch) {
            return Number(isoMatch[1]) * 10000 + Number(isoMatch[2]) * 100 + Number(isoMatch[3]);
        }

        const namedMatch = text.match(
            /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})\b/i
        );
        if (namedMatch) {
            const month = MONTH_MAP[namedMatch[1].toLowerCase()];
            if (month) {
                return Number(namedMatch[3]) * 10000 + month * 100 + Number(namedMatch[2]);
            }
        }

        const slashMatch = text.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
        if (slashMatch) {
            return Number(slashMatch[3]) * 10000 + Number(slashMatch[2]) * 100 + Number(slashMatch[1]);
        }

        return null;
    }

    /* ---------- Row Element Helpers ---------- */
    function findStatusBadgeEl(row) {
        if (isTable && row.cells[columnIndices.status]) {
            const cell = row.cells[columnIndices.status];
            return (
                cell.querySelector("span, .badge, .pill, [class*='status'], [class*='badge']") || cell
            );
        }
        const leaves = Array.from(row.querySelectorAll("span, div, p, small")).filter(
            (el) => el.children.length === 0
        );
        return (
            leaves.find((el) => {
                const key = slugify(el.textContent || "");
                return key === "scheduled" || key === "in_progress" || key === "completed";
            }) || null
        );
    }

    function detectCategoryFromRow(row) {
        if (row.dataset.category) return normalizeCategory(row.dataset.category);
        if (isTable && row.cells[columnIndices.category]) {
            return normalizeCategory(row.cells[columnIndices.category].textContent || "");
        }
        const leaves = Array.from(row.querySelectorAll("span, div, p, small")).filter(
            (el) => el.children.length === 0
        );
        for (const el of leaves) {
            const slug = normalizeCategory(el.textContent || "");
            if (KNOWN_CATEGORIES.has(slug)) return slug;
        }
        return "";
    }

    function detectDueTextFromRow(row) {
        if (row.dataset.dueDate) return row.dataset.dueDate;
        if (isTable && row.cells[columnIndices.due]) {
            return (row.cells[columnIndices.due].textContent || "").trim();
        }
        return row.textContent || "";
    }

    function detectTitleAndDescElements(row) {
        const container = isTable && row.cells[columnIndices.activity] ? row.cells[columnIndices.activity] : row;
        const explicitTitle = container.querySelector("strong, b, h3, h4, .activity-title, [data-activity-title]");
        let titleEl = explicitTitle;
        let descEl = null;

        if (!titleEl) {
            const leaves = Array.from(container.querySelectorAll("span, div, p, a")).filter((el) => {
                if (el.children.length > 0) return false;
                if (el.closest("button, [data-sq-status]")) return false;
                const t = (el.textContent || "").trim();
                if (!t) return false;
                const slug = normalizeCategory(t);
                if (KNOWN_CATEGORIES.has(slug)) return false;
                if (["scheduled", "in_progress", "completed"].includes(slugify(t))) return false;
                return true;
            });
            titleEl = leaves[0] || null;
            descEl = leaves[1] || null;
        } else {
            descEl =
                titleEl.nextElementSibling ||
                container.querySelector("p, small, .activity-description, [data-activity-description]");
            if (descEl === titleEl) descEl = null;
        }

        if (titleEl) titleEl.dataset.sqTitle = "true";
        if (descEl) descEl.dataset.sqDesc = "true";
        return { titleEl, descEl };
    }

    function syncRowVisualState(row, status) {
        const isDone = status === "completed";
        row.dataset.status = status;
        row.dataset.activityStatus = status;
        row.classList.toggle("is-completed", isDone);

        const badge = findStatusBadgeEl(row);
        if (badge) {
            badge.textContent = STATUS_LABELS[status] || "Scheduled";
            badge.dataset.sqStatus = status;
        }

        const checkbox = row.querySelector('input[type="checkbox"]');
        if (checkbox) {
            checkbox.checked = isDone;
            const titleText = row.dataset.sqTitleText || "activity";
            checkbox.setAttribute(
                "aria-label",
                isDone ? `Undo completion for ${titleText}` : `Mark ${titleText} as completed`
            );
        }
    }

    /* ---------- Initialize Interactive Checklist on Every Row ---------- */
    const rowRecords = allRows.map((row, idx) => {
        row.dataset.sqOrigIndex = String(idx);
        row.dataset.sqActivityRow = "true";

        const { titleEl, descEl } = detectTitleAndDescElements(row);
        const titleText = (titleEl ? titleEl.textContent : row.textContent.split("\n")[0] || "").trim();
        row.dataset.sqTitleText = titleText;

        const badge = findStatusBadgeEl(row);
        const rawStatus = row.dataset.status || (badge ? badge.textContent : "");
        const checkbox = row.querySelector('input[type="checkbox"]');
        let initialStatus = normalizeStatus(rawStatus);
        if (!initialStatus) {
            initialStatus = checkbox && checkbox.checked ? "completed" : "scheduled";
        }

        // Preserve exact prior status for Undo (fallback to "scheduled" if loaded already completed)
        const prevStatus =
            initialStatus === "completed"
                ? normalizeStatus(row.dataset.previousStatus) || "scheduled"
                : initialStatus;
        row.dataset.previousStatus = prevStatus;

        const dueText = detectDueTextFromRow(row);
        const lowerDue = dueText.toLowerCase();
        let difficultyRank = 0;
        if (lowerDue.includes("hard")) difficultyRank = DIFFICULTY_ORDER.hard;
        else if (lowerDue.includes("medium")) difficultyRank = DIFFICULTY_ORDER.medium;
        else if (lowerDue.includes("easy")) difficultyRank = DIFFICULTY_ORDER.easy;

        const searchPool = [
            titleText,
            descEl ? descEl.textContent : "",
            isTable && row.cells[columnIndices.activity] ? row.cells[columnIndices.activity].textContent : "",
        ]
            .join(" ")
            .toLowerCase();

        // Unlock checkboxes so they are clickable even if rendered disabled in static template
        if (checkbox) {
            checkbox.disabled = false;
            checkbox.removeAttribute("disabled");
            checkbox.removeAttribute("readonly");
            checkbox.removeAttribute("aria-disabled");
            checkbox.classList.add("sq-activity-checkbox");
        }

        syncRowVisualState(row, initialStatus);

        const record = {
            row,
            id: row.dataset.activityId || row.dataset.id || `row-${idx}`,
            title: titleText,
            searchText: searchPool,
            category: detectCategoryFromRow(row),
            dateKey: parseDateToKey(dueText),
            difficultyRank,
            status: initialStatus,
            previousStatus: prevStatus,
            origIndex: idx,
        };

        if (checkbox) {
            checkbox.addEventListener("change", () => toggleRowCompletion(record, checkbox.checked));
        }

        return record;
    });

    // Member 4 backend hooks
    const hooks = {
        onToggleComplete: null,
        onApplyFilters: null,
        onClearFilters: null,
    };

    function getVisibleRecords() {
        return rowRecords.filter((rec) => !rec.row.hidden && !rec.row.classList.contains("sq-row-hidden"));
    }

    function updateSummaryCounts(records) {
        const counts = { scheduled: 0, in_progress: 0, completed: 0 };
        records.forEach((rec) => {
            if (rec.status in counts) counts[rec.status] += 1;
        });
        if (summaryCounters.scheduled) summaryCounters.scheduled.textContent = String(counts.scheduled);
        if (summaryCounters.in_progress) summaryCounters.in_progress.textContent = String(counts.in_progress);
        if (summaryCounters.completed) summaryCounters.completed.textContent = String(counts.completed);
    }

    function toggleRowCompletion(record, checked) {
        const rollbackStatus = record.status;
        if (checked) {
            if (record.status !== "completed") {
                record.previousStatus = record.status;
                record.row.dataset.previousStatus = record.status;
            }
            record.status = "completed";
        } else {
            record.status =
                record.previousStatus && record.previousStatus !== "completed"
                    ? record.previousStatus
                    : "scheduled";
        }

        syncRowVisualState(record.row, record.status);
        updateSummaryCounts(getVisibleRecords());

        const detail = {
            id: record.id,
            title: record.title,
            category: record.category,
            status: record.status,
            previousStatus: record.previousStatus,
            completed: record.status === "completed",
            rollbackStatus,
        };

        if (typeof hooks.onToggleComplete === "function") {
            hooks.onToggleComplete(detail);
        }
        document.dispatchEvent(new CustomEvent("sidequest:activity-toggle-complete", { detail }));
    }

    /* ---------- Inject Clear Filters Button, Error Line, Meta Bar & Empty State ---------- */
    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "sq-clear-filters-btn";
    clearBtn.textContent = "Clear filters";
    clearBtn.hidden = true;
    applyBtn.insertAdjacentElement("afterend", clearBtn);

    const errorEl = document.createElement("p");
    errorEl.className = "sq-filter-error";
    errorEl.setAttribute("role", "alert");
    errorEl.hidden = true;
    (applyBtn.closest("div") || filterForm || applyBtn).insertAdjacentElement("afterend", errorEl);
    const loadingEl = document.querySelector("[data-activities-loading]");
    const activitiesRegion = document.querySelector("[data-activities-region]");

    function setLoading(isLoading) {
        if (loadingEl) loadingEl.hidden = !isLoading;
        if (activitiesRegion) activitiesRegion.setAttribute("aria-busy", String(isLoading));
    }

    const metaBar = document.createElement("div");
    metaBar.className = "sq-filter-meta-bar";
    metaBar.hidden = true;
    const countLabel = document.createElement("span");
    countLabel.className = "sq-filter-count";
    metaBar.appendChild(countLabel);

    const listAnchor = (isTable ? table.closest(".table-wrap, .table-responsive") || table : rowsContainer);
    listAnchor.insertAdjacentElement("beforebegin", metaBar);

    const emptyNode = isTable ? document.createElement("tr") : document.createElement("div");
    emptyNode.dataset.filterEmptyRow = "true";
    emptyNode.hidden = true;
    const emptyContentTarget = isTable ? document.createElement("td") : emptyNode;
    if (isTable) {
        emptyContentTarget.colSpan = columnIndices.totalCols;
        emptyNode.appendChild(emptyContentTarget);
    }
    rowsContainer.appendChild(emptyNode);

    function renderNoResultsState() {
        if (window.SideQuestUI && typeof window.SideQuestUI.renderEmptyState === "function") {
            window.SideQuestUI.renderEmptyState(emptyContentTarget, {
                icon: "search",
                compact: true,
                title: "No activities match your filters",
                message: "Try adjusting your search keywords, category, status, or due date range.",
                actionLabel: "Clear filters",
                secondaryAction: true,
                onAction: () => clearFilters(),
            });
            return;
        }
        emptyContentTarget.innerHTML = "";
        const wrap = document.createElement("div");
        wrap.className = "sq-empty-state sq-empty-state--compact";
        wrap.innerHTML = `<h3 class="sq-empty-state-title">No activities match your filters</h3><p class="sq-empty-state-message">Try adjusting your search keywords, category, status, or due date range.</p>`;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "button button--secondary";
        btn.textContent = "Clear filters";
        btn.addEventListener("click", () => clearFilters());
        wrap.appendChild(btn);
        emptyContentTarget.appendChild(wrap);
    }

    function showDateError(message) {
        errorEl.textContent = message;
        errorEl.hidden = false;
        if (dueToInput) {
            dueToInput.classList.add("is-invalid");
            dueToInput.setAttribute("aria-invalid", "true");
            dueToInput.focus();
        }
        if (window.SideQuestUI && typeof window.SideQuestUI.showToast === "function") {
            window.SideQuestUI.showToast({ type: "error", title: "Invalid date range", message });
        }
    }

    function clearDateError() {
        errorEl.textContent = "";
        errorEl.hidden = true;
        if (dueToInput) {
            dueToInput.classList.remove("is-invalid");
            dueToInput.removeAttribute("aria-invalid");
        }
    }

    /* ---------- State & URL Synchronization ---------- */
    let activeCategory = normalizeCategory(new URLSearchParams(window.location.search).get("category") || "");
    const defaultSortValue = sortSelect ? sortSelect.value : "";

    function selectAllStatusOption() {
        if (!statusSelect) return;
        const allOpt = Array.from(statusSelect.options).find((opt) => !normalizeStatus(opt.value || opt.textContent));
        if (allOpt) statusSelect.value = allOpt.value;
        else statusSelect.selectedIndex = 0;
    }

    function syncControlsFromUrl() {
        const params = new URLSearchParams(window.location.search);
        activeCategory = normalizeCategory(params.get("category") || "");
        if (searchInput) searchInput.value = params.get("q") || "";
        if (statusSelect && params.has("status")) {
            const target = normalizeStatus(params.get("status"));
            const match = Array.from(statusSelect.options).find(
                (opt) => normalizeStatus(opt.value) === target || normalizeStatus(opt.textContent) === target
            );
            if (match) statusSelect.value = match.value;
        }
        if (sortSelect && params.has("sort")) {
            const target = (params.get("sort") || "").trim().toLowerCase();
            const match = Array.from(sortSelect.options).find(
                (opt) => opt.value.toLowerCase() === target || opt.textContent.trim().toLowerCase() === target
            );
            if (match) sortSelect.value = match.value;
        }
        if (dueFromInput) dueFromInput.value = params.get("due_from") || "";
        if (dueToInput) dueToInput.value = params.get("due_to") || "";
    }

    function readFilterState() {
        const statusRaw = statusSelect
            ? statusSelect.value || statusSelect.options[statusSelect.selectedIndex]?.text || ""
            : "";
        const sortOpt = sortSelect ? sortSelect.options[sortSelect.selectedIndex] : null;
        return {
            category: activeCategory,
            q: searchInput ? searchInput.value.trim() : "",
            status: normalizeStatus(statusRaw),
            sort: sortOpt ? `${sortOpt.value} ${sortOpt.textContent}`.trim() : "",
            sortValue: sortSelect ? sortSelect.value : "",
            dueFrom: dueFromInput ? dueFromInput.value.trim() : "",
            dueTo: dueToInput ? dueToInput.value.trim() : "",
        };
    }

    function updateUrl(filters) {
        const params = new URLSearchParams();
        if (filters.category) params.set("category", filters.category);
        if (filters.q) params.set("q", filters.q);
        if (filters.status) params.set("status", filters.status);
        if (filters.sortValue) params.set("sort", filters.sortValue);
        if (filters.dueFrom) params.set("due_from", filters.dueFrom);
        if (filters.dueTo) params.set("due_to", filters.dueTo);

        const nextSearch = params.toString();
        const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`;
        try {
            window.history.replaceState(null, "", nextUrl);
        } catch (_) {
            // ignore history restriction
        }
    }

    function sortRecords(items, sortDescriptor) {
        const s = String(sortDescriptor || "").toLowerCase();
        const sorted = items.slice();

        if (s.includes("latest") || s.includes("newest") || (s.includes("due") && s.includes("desc"))) {
            sorted.sort((a, b) => {
                if (a.dateKey === null && b.dateKey === null) return a.origIndex - b.origIndex;
                if (a.dateKey === null) return 1;
                if (b.dateKey === null) return -1;
                return b.dateKey - a.dateKey || a.origIndex - b.origIndex;
            });
        } else if (
            s.includes("earliest") ||
            s.includes("soonest") ||
            s.includes("oldest") ||
            (s.includes("due") && s.includes("asc"))
        ) {
            sorted.sort((a, b) => {
                if (a.dateKey === null && b.dateKey === null) return a.origIndex - b.origIndex;
                if (a.dateKey === null) return 1;
                if (b.dateKey === null) return -1;
                return a.dateKey - b.dateKey || a.origIndex - b.origIndex;
            });
        } else if ((s.includes("title") || s.includes("name")) && (s.includes("z") || s.includes("desc"))) {
            sorted.sort((a, b) => b.title.localeCompare(a.title));
        } else if (s.includes("title") || s.includes("name") || s.includes("a-z") || s.includes("a–z")) {
            sorted.sort((a, b) => a.title.localeCompare(b.title));
        } else if (s.includes("status")) {
            sorted.sort((a, b) => (STATUS_ORDER[a.status] || 99) - (STATUS_ORDER[b.status] || 99));
        } else if (s.includes("difficulty")) {
            const asc = s.includes("easy") || s.includes("low") || s.includes("asc");
            sorted.sort((a, b) => (asc ? a.difficultyRank - b.difficultyRank : b.difficultyRank - a.difficultyRank));
        } else {
            sorted.sort((a, b) => a.origIndex - b.origIndex);
        }

        return sorted;
    }

    function applyLocalFilters({ silent = false, updateUrlParams = true } = {}) {
        const filters = readFilterState();
        const fromKey = parseDateToKey(filters.dueFrom);
        const toKey = parseDateToKey(filters.dueTo);

        if (fromKey !== null && toKey !== null && fromKey > toKey) {
            showDateError('"Due from" date cannot be later than "Due to" date.');
            return;
        }
        clearDateError();

        const query = filters.q.toLowerCase();
        const matched = rowRecords.filter((rec) => {
            if (filters.category && rec.category !== filters.category) return false;
            if (query && !rec.searchText.includes(query)) return false;
            if (filters.status && rec.status !== filters.status) return false;
            if (fromKey !== null && (rec.dateKey === null || rec.dateKey < fromKey)) return false;
            if (toKey !== null && (rec.dateKey === null || rec.dateKey > toKey)) return false;
            return true;
        });

        const sortedMatches = sortRecords(matched, filters.sort);
        const hasActiveFilter = Boolean(
            filters.category || filters.q || filters.status || filters.dueFrom || filters.dueTo
        );
        const matchedSet = new Set(sortedMatches.map((rec) => rec.row));

        rowRecords.forEach((rec) => {
            if (!matchedSet.has(rec.row)) {
                rec.row.hidden = true;
                rec.row.classList.add("sq-row-hidden");
            }
        });

        sortedMatches.forEach((rec) => {
            rec.row.hidden = false;
            rec.row.classList.remove("sq-row-hidden");
            rowsContainer.appendChild(rec.row);
        });
        rowsContainer.appendChild(emptyNode);

        const defaultEmptyState = document.querySelector("[data-category-empty]");
        if (sortedMatches.length === 0 && (rowRecords.length > 0 || hasActiveFilter)) {
            renderNoResultsState();
            emptyNode.hidden = false;
        } else {
            emptyNode.hidden = true;
        }
        if (defaultEmptyState) {
            defaultEmptyState.hidden =
                sortedMatches.length > 0 || rowRecords.length > 0 || hasActiveFilter;
        }

        updateSummaryCounts(sortedMatches);

        clearBtn.hidden = !hasActiveFilter;
        metaBar.hidden = !hasActiveFilter && sortedMatches.length === rowRecords.length;
        countLabel.innerHTML = "";
        const strong = document.createElement("strong");
        strong.textContent = String(sortedMatches.length);
        countLabel.append("Showing ", strong, ` of ${rowRecords.length} activities`);

        if (updateUrlParams) updateUrl(filters);

        if (typeof hooks.onApplyFilters === "function") {
            hooks.onApplyFilters({ ...filters, count: sortedMatches.length, total: rowRecords.length });
        }

        document.dispatchEvent(
            new CustomEvent("sidequest:activities-filtered", {
                detail: { ...filters, count: sortedMatches.length, total: rowRecords.length },
            })
        );

        if (!silent && window.SideQuestUI && typeof window.SideQuestUI.showToast === "function") {
            window.SideQuestUI.showToast({
                type: sortedMatches.length === 0 ? "info" : "success",
                title: "Filters applied",
                message:
                    sortedMatches.length === 0
                        ? "No activities match the selected filters."
                        : `Showing ${sortedMatches.length} of ${rowRecords.length} activities.`,
            });
        }
    }

    const activityRequests = window.SideQuestActivityRequests.createController(window.fetch.bind(window));

    async function applyFilters({ silent = false, updateUrlParams = true } = {}) {
        const filters = readFilterState();
        const fromKey = parseDateToKey(filters.dueFrom);
        const toKey = parseDateToKey(filters.dueTo);
        if (fromKey !== null && toKey !== null && fromKey > toKey) {
            activityRequests.invalidate();
            setLoading(false);
            showDateError('"Due from" date cannot be later than "Due to" date.');
            return false;
        }
        clearDateError();
        errorEl.hidden = true;

        const params = new URLSearchParams();
        if (filters.q) params.set("q", filters.q);
        if (filters.category) params.set("category", filters.category);
        if (filters.status) params.set("status", filters.status);
        if (filters.dueFrom) params.set("date_from", filters.dueFrom);
        if (filters.dueTo) params.set("date_to", filters.dueTo);

        const query = params.toString();
        const result = await activityRequests.load(
            `/api/activities${query ? `?${query}` : ""}`,
            {
                onLoading: setLoading,
                onSuccess(activities) {
                    if (!window.ActivityModals || typeof window.ActivityModals.renderActivities !== "function") {
                        throw new Error("Activity display is not available on this page.");
                    }

                    if (
                        !filters.q &&
                        !filters.category &&
                        !filters.status &&
                        !filters.dueFrom &&
                        !filters.dueTo &&
                        !window.ActivityModals.cacheActivityCollection(activities)
                    ) {
                        if (window.SideQuestUI && typeof window.SideQuestUI.showToast === "function") {
                            window.SideQuestUI.showToast({
                                type: "warning",
                                title: "Activity sync limited",
                                message: "Calendar and overview may not reflect all activities on navigation.",
                            });
                        }
                    }
                    window.ActivityModals.renderActivities(activities);
                    rowRecords.splice(0, rowRecords.length);
                    activities.forEach(registerActivityRow);
                    applyLocalFilters({ silent, updateUrlParams });
                },
                onError(error) {
                    errorEl.textContent =
                        error instanceof Error ? error.message : "Could not load activities. Try again.";
                    errorEl.hidden = false;
                    if (window.SideQuestUI && typeof window.SideQuestUI.showToast === "function") {
                        window.SideQuestUI.showToast({
                            type: "error",
                            title: "Activity search unavailable",
                            message: errorEl.textContent,
                        });
                    }
                },
            }
        );
        return result.status === "success";
    }

    async function clearFilters() {
        activeCategory = "";
        syncActiveTabUI("");
        if (searchInput) searchInput.value = "";
        selectAllStatusOption();
        if (sortSelect) sortSelect.value = defaultSortValue;
        if (dueFromInput) dueFromInput.value = "";
        if (dueToInput) dueToInput.value = "";
        clearDateError();

        const applied = await applyFilters({ silent: true, updateUrlParams: true });
        if (typeof hooks.onClearFilters === "function") hooks.onClearFilters();

        if (applied && window.SideQuestUI && typeof window.SideQuestUI.showToast === "function") {
            window.SideQuestUI.showToast({
                type: "info",
                title: "Filters cleared",
                message: `Showing all ${rowRecords.length} activities.`,
            });
        }
    }

    /* ---------- Event Bindings ---------- */
    categoryTabs.forEach((tab) => {
        tab.addEventListener("click", (event) => {
            event.preventDefault();
            activeCategory = getTabCategory(tab);
            syncActiveTabUI(activeCategory);
            applyFilters({ silent: true, updateUrlParams: true });
        });
    });

    if (filterForm) {
        filterForm.addEventListener("submit", (event) => {
            event.preventDefault();
            applyFilters();
        });
    }

    applyBtn.addEventListener("click", (event) => {
        if (filterForm && applyBtn.type === "submit") return;
        event.preventDefault();
        applyFilters();
    });

    clearBtn.addEventListener("click", clearFilters);

    if (searchInput && !filterForm) {
        searchInput.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
                event.preventDefault();
                applyFilters();
            }
        });
    }

    [dueFromInput, dueToInput].forEach((input) => {
        if (input) input.addEventListener("change", clearDateError);
    });

    window.addEventListener("popstate", () => {
        syncControlsFromUrl();
        syncActiveTabUI(activeCategory);
        applyFilters({ silent: true, updateUrlParams: false });
    });

    function registerActivityRow(activity) {
        if (!activity || !activity.id) return;
        const row = document.querySelector(
            `[data-activity-id="${CSS.escape(String(activity.id))}"]`
        );
        if (!row || rowRecords.some((record) => record.row === row)) return;

        const titleEl = row.querySelector(".activities-name h3");
        const title = titleEl ? titleEl.textContent.trim() : activity.title;
        const description = row.querySelector(".activities-name p")?.textContent.trim() || "";
        const difficulty = String(activity.difficulty || "").toLowerCase();
        const status = normalizeStatus(activity.status) || "scheduled";
        const previousStatus =
            status === "completed"
                ? normalizeStatus(activity.previous_status) || "scheduled"
                : status;
        const record = {
            row,
            id: String(activity.id),
            title,
            searchText: `${title} ${description}`.toLowerCase(),
            category: normalizeCategory(activity.category),
            dateKey: parseDateToKey(activity.scheduled_date),
            difficultyRank: DIFFICULTY_ORDER[difficulty] || 0,
            status,
            previousStatus,
            origIndex: rowRecords.length,
        };
        row.dataset.sqOrigIndex = String(record.origIndex);
        row.dataset.sqActivityRow = "true";
        row.dataset.sqTitleText = title;
        row.dataset.previousStatus = previousStatus;
        const checkbox = row.querySelector('input[type="checkbox"]');
        if (checkbox) {
            checkbox.disabled = false;
            checkbox.checked = status === "completed";
            checkbox.setAttribute(
                "aria-label",
                status === "completed"
                    ? `Undo completion for ${title}`
                    : `Mark ${title} as completed`
            );
            checkbox.addEventListener("change", () => toggleRowCompletion(record, checkbox.checked));
        }
        rowRecords.push(record);
    }

    document.addEventListener("sidequest:activity-create", (event) => {
        registerActivityRow(event.detail);
        applyFilters({ silent: true, updateUrlParams: false });
    });
    document.addEventListener("sidequest:activity-update", (event) => {
        const activity = event.detail;
        if (!activity || !activity.id) return;
        for (let index = rowRecords.length - 1; index >= 0; index--) {
            if (rowRecords[index].id === String(activity.id)) rowRecords.splice(index, 1);
        }
        registerActivityRow(activity);
        applyFilters({ silent: true, updateUrlParams: false });
    });
    document.addEventListener("sidequest:activity-delete", (event) => {
        const detail = event.detail || {};
        const activityId = String(detail.id || (detail.activity && detail.activity.id) || "");
        if (!activityId) return;
        for (let index = rowRecords.length - 1; index >= 0; index--) {
            if (rowRecords[index].id === activityId) rowRecords.splice(index, 1);
        }
        applyFilters({ silent: true, updateUrlParams: false });
    });
    document.addEventListener("sidequest:activity-toggle-rollback", (event) => {
        const detail = event.detail || {};
        const record = rowRecords.find((item) => item.id === String(detail.id || ""));
        if (!record) return;
        record.status = normalizeStatus(detail.status) || "scheduled";
        if (record.status !== "completed") record.previousStatus = record.status;
        else if (detail.previousStatus) record.previousStatus = detail.previousStatus;
        record.row.dataset.previousStatus = record.previousStatus;
        syncRowVisualState(record.row, record.status);
        updateSummaryCounts(getVisibleRecords());
        applyLocalFilters({ silent: true, updateUrlParams: false });
    });

    /* ---------- Initial Sync ---------- */
    syncControlsFromUrl();
    syncActiveTabUI(activeCategory);

    updateSummaryCounts(rowRecords);
    applyFilters({ silent: true, updateUrlParams: false });

    // Public API for Member 4 backend integration
    window.ActivityFilters = {
        registerHooks(customHooks = {}) {
            Object.assign(hooks, customHooks);
        },
        apply: () => applyFilters(),
        clear: () => clearFilters(),
        setCategory(category) {
            activeCategory = normalizeCategory(category);
            syncActiveTabUI(activeCategory);
            applyFilters({ silent: true, updateUrlParams: true });
        },
    };
})();