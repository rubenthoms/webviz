const DATABASE_NAME = "webviz-diagnostics";
const DATABASE_VERSION = 1;
const HANG_REPORTS_STORE = "hang-reports";

export type HangReport = {
    id: string;
    sessionId: string;
    detectedAt: number;
    recoveredAt: number | null;
    observedUnresponsiveForMs: number;
    acknowledgedAt?: number;
};

function openDatabase(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

        request.onupgradeneeded = () => {
            const database = request.result;

            if (!database.objectStoreNames.contains(HANG_REPORTS_STORE)) {
                database.createObjectStore(HANG_REPORTS_STORE, {
                    keyPath: "id",
                });
            }
        };

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function runTransaction<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => T): Promise<T> {
    const database = await openDatabase();

    try {
        return await new Promise<T>((resolve, reject) => {
            const transaction = database.transaction(HANG_REPORTS_STORE, mode);

            const store = transaction.objectStore(HANG_REPORTS_STORE);

            let result: T;

            transaction.oncomplete = () => resolve(result);
            transaction.onabort = () => reject(transaction.error);

            try {
                result = operation(store);
            } catch (error) {
                transaction.abort();
                reject(error);
            }
        });
    } finally {
        database.close();
    }
}

export async function saveHangReport(report: HangReport): Promise<void> {
    await runTransaction("readwrite", (store) => {
        const request = store.get(report.id);

        request.onsuccess = () => {
            const existingReport = request.result as HangReport | undefined;

            store.put({
                ...report,
                acknowledgedAt: existingReport?.acknowledgedAt ?? report.acknowledgedAt,
            });
        };
    });
}

export async function getUnacknowledgedHangReports(): Promise<HangReport[]> {
    const request = await runTransaction("readonly", (store) => store.getAll());

    const reports = request.result as HangReport[];

    return reports.filter((report) => report.acknowledgedAt === undefined).sort((a, b) => b.detectedAt - a.detectedAt);
}

export async function acknowledgeHangReports(ids: string[]): Promise<void> {
    const acknowledgedAt = Date.now();

    await runTransaction("readwrite", (store) => {
        for (const id of ids) {
            const request = store.get(id);

            request.onsuccess = () => {
                const report = request.result as HangReport | undefined;

                if (report && report.acknowledgedAt === undefined) {
                    store.put({
                        ...report,
                        acknowledgedAt,
                    });
                }
            };
        }
    });
}
