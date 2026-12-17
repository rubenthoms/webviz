export class Watchdog {
    private _worker: Worker | null = null;

    start(): void {
        if (this._worker !== null) {
            return;
        }

        const worker = new Worker(new URL("./watchdog.worker.ts", import.meta.url), {
            type: "module",
            name: "watchdog",
        });

        worker.addEventListener("message", (event) => {
            if (event.data.type === "ping") {
                worker.postMessage({
                    type: "pong",
                    id: event.data.id,
                    visibilityState: document.visibilityState,
                });
            }
        });

        worker.addEventListener("error", (event) => {
            console.error("[Watchdog] Worker error", event);
        });

        this._worker = worker;

        document.addEventListener("visibilitychange", this.sendVisibilityState);

        this.sendVisibilityState();
    }

    stop(): void {
        document.removeEventListener("visibilitychange", this.sendVisibilityState);

        this._worker?.terminate();
        this._worker = null;
    }

    private sendVisibilityState = (): void => {
        this._worker?.postMessage({
            type: "visibility-change",
            visibilityState: document.visibilityState,
        });
    };
}
