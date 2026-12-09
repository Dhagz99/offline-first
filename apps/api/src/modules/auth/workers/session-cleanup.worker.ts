import { logger } from "@/lib/logger/logger";

import {
    sessionCleanupConfig,
} from "@/config/session-cleanup.config";

import {
    cleanupExpiredSessions,
} from "../internal/session.service";

/* ==========================================
   SESSION CLEANUP WORKER
========================================== */

class SessionCleanupWorker {

    private timer:
        ReturnType<typeof setTimeout> | null = null;

    private running = false;

    private activeTask: Promise<void> | null = null;

    /* ======================================
       START WORKER
    ====================================== */

    public start(): void {

        if (!sessionCleanupConfig.enabled) {

            logger.info(
                "[SESSION CLEANUP] Worker disabled"
            );

            return;
        }

        if (this.running || this.activeTask) {
            return;
        }

        this.running = true;

        logger.info(
            {
                intervalMs:
                    sessionCleanupConfig.intervalMs,
            },
            "[SESSION CLEANUP] Worker started"
        );

        this.run();
    }

    /* ======================================
       EXECUTE CLEANUP
    ====================================== */

    private run(): void {

        if (!this.running || this.activeTask) {
            return;
        }

        this.activeTask = this.executeCleanup()
            .finally(() => {

                this.activeTask = null;

                if (this.running) {
                    this.scheduleNextRun();
                }
            });
    }

    /* ======================================
       CLEANUP OPERATION
    ====================================== */

    private async executeCleanup(): Promise<void> {

        const startedAt = Date.now();

        try {

            const deletedCount =
                await cleanupExpiredSessions();

            logger.info(
                {
                    deletedCount,

                    durationMs:
                        Date.now() - startedAt,
                },
                "[SESSION CLEANUP] Completed"
            );

        } catch (error) {

            logger.error(
                {
                    err: error,

                    durationMs:
                        Date.now() - startedAt,
                },
                "[SESSION CLEANUP] Failed"
            );
        }
    }

    /* ======================================
       SCHEDULE NEXT EXECUTION
    ====================================== */

    private scheduleNextRun(): void {

        if (!this.running) {
            return;
        }

        this.timer = setTimeout(() => {

            this.timer = null;

            this.run();

        }, sessionCleanupConfig.intervalMs);

        this.timer.unref();
    }

    /* ======================================
       STOP WORKER
    ====================================== */

    public async stop(): Promise<void> {

        this.running = false;

        if (this.timer) {

            clearTimeout(this.timer);

            this.timer = null;
        }

        if (this.activeTask) {

            await this.activeTask;
        }

        logger.info(
            "[SESSION CLEANUP] Worker stopped"
        );
    }
}

/* ==========================================
   WORKER INSTANCE
========================================== */

export const sessionCleanupWorker =
    new SessionCleanupWorker();