import { saveHangReport, type HangReport } from "./HangReportStorage";

const CHECK_INTERVAL_MS = 1000;
const HANG_THRESHOLD_MS = 5000;
const WATCHDOG_DELAY_THRESHOLD_MS = 3000;

type PendingPing = {
    id: number;
    sentAt: number;
};

const sessionId = crypto.randomUUID();

let nextPingId = 0;
let pendingPing: PendingPing | null = null;

let visibilityState: DocumentVisibilityState | null = null;
let visibleSince = 0;

let lastCheckAt = performance.now();
let lastWallClockCheckAt = Date.now();
let lastWatchdogDelayAt = 0;

let activeHangReport: HangReport | null = null;
let pendingReportWrite = Promise.resolve();

console.info("[Watchdog] Worker started");

function persistReport(report: HangReport): void {
    pendingReportWrite = pendingReportWrite
        .then(() => saveHangReport(report))
        .then(() => {
            console.info("[Watchdog] Hang report persisted", report);
        })
        .catch((error) => {
            console.error("[Watchdog] Failed to persist hang report", error);
        });
}

function startHang(elapsed: number): void {
    activeHangReport = {
        id: crypto.randomUUID(),
        sessionId,
        detectedAt: Date.now(),
        recoveredAt: null,
        observedUnresponsiveForMs: Math.round(elapsed),
    };

    console.warn("[Watchdog] Main thread unresponsive");

    persistReport(activeHangReport);
}

function endHang(): void {
    if (activeHangReport === null) {
        return;
    }

    const recoveredReport: HangReport = {
        ...activeHangReport,
        recoveredAt: Date.now(),
    };

    activeHangReport = null;

    console.info("[Watchdog] Main thread recovered");

    persistReport(recoveredReport);
}

function updateVisibility(state: DocumentVisibilityState): void {
    if (state === visibilityState) {
        return;
    }

    visibilityState = state;

    if (state === "visible") {
        visibleSince = performance.now();
    }

    console.info(`[Watchdog] Visibility changed: ${state}`);
}

function sendPing(): void {
    pendingPing = {
        id: nextPingId++,
        sentAt: performance.now(),
    };

    self.postMessage({
        type: "ping",
        id: pendingPing.id,
    });

    console.info("[Watchdog] Ping sent", pendingPing.id);
}

function checkForWatchdogDelay(): boolean {
    const now = performance.now();
    const wallClockNow = Date.now();

    const elapsed = now - lastCheckAt;
    const wallClockElapsed = wallClockNow - lastWallClockCheckAt;

    lastCheckAt = now;
    lastWallClockCheckAt = wallClockNow;

    if (
        elapsed >= WATCHDOG_DELAY_THRESHOLD_MS ||
        wallClockElapsed >= WATCHDOG_DELAY_THRESHOLD_MS ||
        wallClockElapsed < 0
    ) {
        lastWatchdogDelayAt = now;

        console.info("[Watchdog] Watchdog execution delayed", {
            elapsed,
            wallClockElapsed,
        });

        return true;
    }

    return false;
}

self.addEventListener("message", (event) => {
    if (event.data.type === "visibility-change") {
        updateVisibility(event.data.visibilityState);
        return;
    }

    if (event.data.type !== "pong" || pendingPing === null || event.data.id !== pendingPing.id) {
        return;
    }

    updateVisibility(event.data.visibilityState);

    const elapsed = performance.now() - pendingPing.sentAt;

    console.info(`[Watchdog] Pong received after ${Math.round(elapsed)} ms`);

    pendingPing = null;

    endHang();
});

setInterval(() => {
    const watchdogDelayed = checkForWatchdogDelay();

    if (watchdogDelayed || visibilityState !== "visible") {
        return;
    }

    if (pendingPing === null) {
        sendPing();
        return;
    }

    const elapsed = performance.now() - Math.max(pendingPing.sentAt, visibleSince, lastWatchdogDelayAt);

    if (elapsed >= HANG_THRESHOLD_MS && activeHangReport === null) {
        startHang(elapsed);
    }
}, CHECK_INTERVAL_MS);
