import {
    describe,
    expect,
    it,
} from "vitest";

import type {
    SyncPushEvent,
} from "@repo/shared";

import {
    hashPushEvent,
} from "../push-event.hash";

const EVENT: SyncPushEvent = {
    eventId:
        "b32c8a23-419d-4bc2-9191-31d248938702",

    branchId:
        "edaa44df-ab43-4d85-8c4a-8ea1ef048e82",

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

        branchId:
            "edaa44df-ab43-4d85-8c4a-8ea1ef048e82",

        referenceNumber: "TEST-PUSH-001",

        description: "Hash test",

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

describe("Push event hashing", () => {

    it("generates a valid SHA-256 hash", () => {

        expect(
            hashPushEvent(EVENT)
        ).toMatch(/^[a-f0-9]{64}$/);
    });

    it("generates identical hashes for identical events", () => {

        expect(
            hashPushEvent(EVENT)
        ).toBe(
            hashPushEvent(
                structuredClone(EVENT)
            )
        );
    });

    it("ignores object property ordering", () => {

    const reordered: SyncPushEvent = {
        createdAt: EVENT.createdAt,

        baseVersion: EVENT.baseVersion,

        schemaVersion: EVENT.schemaVersion,

        operation: EVENT.operation,

        entityId: EVENT.entityId,

        entityType: EVENT.entityType,

        branchId: EVENT.branchId,

        eventId: EVENT.eventId,

        payload: {
            updatedAt: EVENT.payload.updatedAt,

            createdAt: EVENT.payload.createdAt,

            deletedAt: EVENT.payload.deletedAt,

            isDeleted: EVENT.payload.isDeleted,

            version: EVENT.payload.version,

            amount: EVENT.payload.amount,

            description: EVENT.payload.description,

            referenceNumber: EVENT.payload.referenceNumber,

            branchId: EVENT.payload.branchId,

            id: EVENT.payload.id,
        },
    };

    expect(
        JSON.stringify(reordered)
    ).not.toBe(
        JSON.stringify(EVENT)
    );

    expect(
        hashPushEvent(reordered)
    ).toBe(
        hashPushEvent(EVENT)
    );
});

    it("detects a modified amount", () => {

        const modified = {
            ...EVENT,

            payload: {
                ...EVENT.payload,

                amount: "9999.00",
            },
        };

        expect(
            hashPushEvent(modified)
        ).not.toBe(
            hashPushEvent(EVENT)
        );
    });

    it("detects a modified description", () => {

        const modified = {
            ...EVENT,

            payload: {
                ...EVENT.payload,

                description: "Modified",
            },
        };

        expect(
            hashPushEvent(modified)
        ).not.toBe(
            hashPushEvent(EVENT)
        );
    });

    it("detects a modified event ID", () => {

        const modified = {
            ...EVENT,

            eventId:
                "c32c8a23-419d-4bc2-9191-31d248938702",
        };

        expect(
            hashPushEvent(modified)
        ).not.toBe(
            hashPushEvent(EVENT)
        );
    });

    it("detects a modified base version", () => {

        const modified = {
            ...EVENT,

            baseVersion: 1,
        };

        expect(
            hashPushEvent(modified)
        ).not.toBe(
            hashPushEvent(EVENT)
        );
    });
});