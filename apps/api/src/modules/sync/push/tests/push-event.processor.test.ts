import {
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

import type {
    SyncPushEvent,
} from "@repo/shared";

import type {
    AuthenticatedBranch,
} from "@/middleware/branch-auth.middleware";

import {
    processPushEvent,
} from "../push-event.processor";

import {
    persistPushEvent,
} from "../push-persistence.service";

import {
    createAppliedAck,
    createDuplicateAck,
    createRejectedAck,
} from "../push-response.builder";

vi.mock(
    "../push-persistence.service",
    () => ({
        persistPushEvent: vi.fn(),
    })
);

const persistence =
    vi.mocked(persistPushEvent);

const BRANCH: AuthenticatedBranch = {
    id:
        "edaa44df-ab43-4d85-8c4a-8ea1ef048e82",

    branchCode: "EMB-MAIN",

    branchName: "EMB MAIN",

    credentialId:
        "75c693c4-9f3b-4ab0-9c92-22a7fd748b81",
};

const EVENT: SyncPushEvent = {
    eventId:
        "b32c8a23-419d-4bc2-9191-31d248938702",

    branchId: BRANCH.id,

    entityType: "BUSINESS_RECORD",

    entityId:
        "d12c7d3e-8231-4b39-8dc4-2ea32794e381",

    operation: "CREATE",

    schemaVersion: 1,

    baseVersion: null,

    createdAt:
        "2026-12-16T01:00:00.000Z",

    payload: {
        id:
            "d12c7d3e-8231-4b39-8dc4-2ea32794e381",

        branchId: BRANCH.id,

        referenceNumber: "TEST-PROCESSOR",

        description: "Processor test",

        amount: "1500.00",

        version: 1,

        isDeleted: false,

        deletedAt: null,

        createdAt:
            "2026-12-16T01:00:00.000Z",

        updatedAt:
            "2026-12-16T01:00:00.000Z",
    },
};

describe("Push event processor", () => {

    beforeEach(() => {
        vi.resetAllMocks();
    });

    it("returns APPLIED after successful persistence", async () => {

        persistence.mockResolvedValue(
            createAppliedAck(EVENT, 1)
        );

        const result =
            await processPushEvent(
                BRANCH,
                EVENT
            );

        expect(result).toMatchObject({
            status: "APPLIED",

            appliedVersion: 1,
        });
    });

    it("preserves DUPLICATE acknowledgments", async () => {

        persistence.mockResolvedValue(
            createDuplicateAck(EVENT)
        );

        const result =
            await processPushEvent(
                BRANCH,
                EVENT
            );

        expect(result.status)
            .toBe("DUPLICATE");
    });

    it("preserves REJECTED acknowledgments", async () => {

        persistence.mockResolvedValue(
            createRejectedAck(
                EVENT,
                {
                    code: "EVENT_ID_CONFLICT",

                    message:
                        "Event identity mismatch",
                }
            )
        );

        const result =
            await processPushEvent(
                BRANCH,
                EVENT
            );

        expect(result).toMatchObject({
            status: "REJECTED",

            code: "EVENT_ID_CONFLICT",
        });
    });

    it("returns a safe retryable acknowledgment on failure", async () => {

        const logger = vi.spyOn(
            console,
            "error"
        ).mockImplementation(() => {});

        try {

            persistence.mockRejectedValue(
                new Error(
                    "Internal database connection details"
                )
            );

            const result =
                await processPushEvent(
                    BRANCH,
                    EVENT
                );

            expect(result).toMatchObject({
                status: "RETRYABLE_ERROR",

                code: "TRANSACTION_FAILED",
            });

            expect(
                JSON.stringify(result)
            ).not.toContain(
                "Internal database connection details"
            );

        } finally {

            logger.mockRestore();
        }
    });
});