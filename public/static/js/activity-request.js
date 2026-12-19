((root) => {
    "use strict";

    function createController(fetcher) {
        let latestRequest = 0;
        let activeRequest = null;

        return {
            invalidate() {
                latestRequest += 1;
                if (activeRequest) activeRequest.abort();
                activeRequest = null;
            },

            async load(url, callbacks = {}) {
                const requestId = ++latestRequest;
                if (activeRequest) activeRequest.abort();
                const request = new AbortController();
                activeRequest = request;
                if (callbacks.onLoading) callbacks.onLoading(true);

                try {
                    const response = await fetcher(url, {
                        headers: { Accept: "application/json" },
                        signal: request.signal,
                    });
                    let body;
                    try {
                        body = await response.json();
                    } catch (_) {
                        throw new Error("The activity service returned an invalid response.");
                    }
                    if (!response.ok || !body || !Array.isArray(body.activities)) {
                        const message =
                            body && typeof body.error === "string"
                                ? body.error
                                : "Could not load activities.";
                        throw new Error(message);
                    }
                    if (requestId !== latestRequest) return { status: "stale" };

                    activeRequest = null;
                    if (callbacks.onSuccess) callbacks.onSuccess(body.activities);
                    if (callbacks.onLoading) callbacks.onLoading(false);
                    return { status: "success", activities: body.activities };
                } catch (error) {
                    if (requestId !== latestRequest) return { status: "stale" };

                    activeRequest = null;
                    if (callbacks.onLoading) callbacks.onLoading(false);
                    if (callbacks.onError) callbacks.onError(error);
                    return { status: "error", error };
                }
            },
        };
    }

    const api = { createController };
    root.SideQuestActivityRequests = api;
    if (typeof module === "object" && module.exports) {
        module.exports = api;
    }
})(typeof globalThis === "undefined" ? this : globalThis);
