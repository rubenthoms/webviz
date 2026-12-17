import { useEffect, useRef, useState } from "react";

import {
    acknowledgeHangReports,
    getUnacknowledgedHangReports,
    type HangReport,
} from "@framework/internal/Watchdog/HangReportStorage";
import { Button } from "@lib/components/Button";
import { Dialog } from "@lib/components/Dialog";

type Props = {
    onEnableDiagnosticMode?: () => void | Promise<void>;
};

export function HangRecoveryDialog({ onEnableDiagnosticMode }: Props) {
    const [reports, setReports] = useState<HangReport[]>([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const dialogRef = useRef<HTMLDialogElement>(null);

    useEffect(() => {
        let cancelled = false;

        getUnacknowledgedHangReports()
            .then((reports) => {
                if (!cancelled) {
                    setReports(reports);
                }
            })
            .catch((error) => {
                console.error("[HangRecoveryDialog] Failed to retrieve reports", error);
            });

        return () => {
            cancelled = true;
        };
    }, []);

    const hasReports = reports.length > 0;

    useEffect(() => {
        const dialog = dialogRef.current;

        if (hasReports && dialog && !dialog.open) {
            dialog.showModal();
        }
    }, [hasReports]);

    async function handleDecision(enableDiagnosticMode: boolean): Promise<void> {
        if (busy) {
            return;
        }

        setBusy(true);
        setError(null);

        try {
            if (enableDiagnosticMode) {
                if (!onEnableDiagnosticMode) {
                    return;
                }

                await onEnableDiagnosticMode();
            }

            await acknowledgeHangReports(reports.map((report) => report.id));

            dialogRef.current?.close();
            setReports([]);
        } catch (error) {
            console.error("[HangRecoveryDialog] Failed to handle hang reports", error);

            setError("Something went wrong. Please try again.");
        } finally {
            setBusy(false);
        }
    }

    if (!hasReports) {
        return null;
    }

    return (
        <Dialog.Popup open={hasReports}>
            <Dialog.Header closeIconVisible>
                <Dialog.Title>Webviz became unresponsive</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body>
                <Dialog.Description>
                    <p>Webviz previously detected that the application stopped responding.</p>

                    <p>Would you like to enable diagnostic mode to help us investigate the cause?</p>

                    <p>
                        Diagnostic mode collects additional information about application activity to help diagnose
                        future incidents.
                    </p>

                    <p>Diagnostic reports are stored locally in your browser and are not submitted automatically.</p>

                    {error && <p role="alert">{error}</p>}
                </Dialog.Description>
                <Dialog.Actions>
                    <Button disabled={busy} onClick={() => void handleDecision(false)}>
                        Not now
                    </Button>
                    <Button disabled={busy || !onEnableDiagnosticMode} onClick={() => void handleDecision(true)}>
                        Enable diagnostic mode
                    </Button>
                </Dialog.Actions>
            </Dialog.Body>
        </Dialog.Popup>
    );
}
