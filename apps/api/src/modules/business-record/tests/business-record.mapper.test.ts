import {
    describe,
    expect,
    it,
} from "vitest";

import {
    Prisma,
    type BusinessRecord,
} from "../../../../generated/prisma/client";

import {
    mapBusinessRecordPayload,
    mapBusinessRecordPayloadList,
} from "../business-record.mapper";

/* =========================
   TEST CONSTANTS
========================= */

const RECORD_ID =
    "d12c7d3e-8231-4b39-8dc4-2ea32794e381";

const BRANCH_ID =
    "edaa44df-ab43-4d85-8c4a-8ea1ef048e82";

const CREATED_AT =
    "2026-12-09T02:00:00.000Z";

const UPDATED_AT =
    "2026-12-09T03:00:00.000Z";

/* =========================
   TEST FIXTURE
========================= */

function createRecord(
    overrides: Partial<BusinessRecord> = {}
): BusinessRecord {
    return {
        id: RECORD_ID,

        branchId: BRANCH_ID,

        referenceNumber: "BR-00001",

        description: "Test business record",

        amount: new Prisma.Decimal("1500.00"),

        version: 1,

        isDeleted: false,

        deletedAt: null,

        createdAt: new Date(CREATED_AT),

        updatedAt: new Date(UPDATED_AT),

        ...overrides,
    };
}

/* =========================
   BUSINESS RECORD MAPPER
========================= */

describe("Business record payload mapper", () => {
    it("maps a complete business record", () => {
        const result =
            mapBusinessRecordPayload(createRecord());

        expect(result).toEqual({
            id: RECORD_ID,

            branchId: BRANCH_ID,

            referenceNumber: "BR-00001",

            description: "Test business record",

            amount: "1500.00",

            version: 1,

            isDeleted: false,

            deletedAt: null,

            createdAt: CREATED_AT,

            updatedAt: UPDATED_AT,
        });
    });

    it.each([
        ["1500", "1500.00"],
        ["1500.5", "1500.50"],
        ["0", "0.00"],
        ["0.01", "0.01"],
        ["9999999999999.99", "9999999999999.99"],
    ])(
        "maps decimal %s to %s",
        (input, expected) => {
            const record = createRecord({
                amount: new Prisma.Decimal(input),
            });

            const result =
                mapBusinessRecordPayload(record);

            expect(result.amount).toBe(expected);
        }
    );

    it("converts Date objects to ISO strings", () => {
        const result =
            mapBusinessRecordPayload(createRecord());

        expect(result.createdAt).toBe(CREATED_AT);

        expect(result.updatedAt).toBe(UPDATED_AT);

        expect(typeof result.createdAt).toBe("string");

        expect(typeof result.updatedAt).toBe("string");
    });

    it("preserves a null deletion timestamp", () => {
        const result =
            mapBusinessRecordPayload(createRecord());

        expect(result.isDeleted).toBe(false);

        expect(result.deletedAt).toBeNull();
    });

    it("maps a deleted business record", () => {
        const record = createRecord({
            version: 2,

            isDeleted: true,

            deletedAt: new Date(UPDATED_AT),
        });

        const result =
            mapBusinessRecordPayload(record);

        expect(result.version).toBe(2);

        expect(result.isDeleted).toBe(true);

        expect(result.deletedAt).toBe(UPDATED_AT);
    });

    it("rejects a deleted record without deletedAt", () => {
        const record = createRecord({
            isDeleted: true,

            deletedAt: null,
        });

        expect(() =>
            mapBusinessRecordPayload(record)
        ).toThrow();
    });

    it("rejects a negative amount", () => {
        const record = createRecord({
            amount: new Prisma.Decimal("-100.00"),
        });

        expect(() =>
            mapBusinessRecordPayload(record)
        ).toThrow();
    });

    it("rejects an invalid record version", () => {
        const record = createRecord({
            version: 0,
        });

        expect(() =>
            mapBusinessRecordPayload(record)
        ).toThrow();
    });

    it("rejects invalid timestamp ordering", () => {
        const record = createRecord({
            createdAt: new Date(UPDATED_AT),

            updatedAt: new Date(CREATED_AT),
        });

        expect(() =>
            mapBusinessRecordPayload(record)
        ).toThrow();
    });

    it("produces a JSON-compatible payload", () => {
        const result =
            mapBusinessRecordPayload(createRecord());

        const serialized =
            JSON.stringify(result);

        const deserialized: unknown =
            JSON.parse(serialized);

        expect(deserialized).toEqual(result);
    });

    it("does not modify the original Prisma record", () => {
        const record = createRecord();

        mapBusinessRecordPayload(record);

        expect(record.amount).toBeInstanceOf(
            Prisma.Decimal
        );

        expect(record.createdAt).toBeInstanceOf(Date);

        expect(record.updatedAt).toBeInstanceOf(Date);
    });
});

/* =========================
   BUSINESS RECORD LIST
========================= */

describe("Business record payload list mapper", () => {
    it("maps multiple business records", () => {
        const records = [
            createRecord(),

            createRecord({
                id: "9b7d0f51-2e5a-4d88-95f0-8b491e45aa01",

                referenceNumber: "BR-00002",

                amount: new Prisma.Decimal("2500.50"),
            }),
        ];

        const result =
            mapBusinessRecordPayloadList(records);

        expect(result).toHaveLength(2);

        expect(result[0]?.amount).toBe("1500.00");

        expect(result[1]?.amount).toBe("2500.50");
    });

    it("maps an empty record list", () => {
        const result =
            mapBusinessRecordPayloadList([]);

        expect(result).toEqual([]);
    });

    it("rejects a list containing an invalid record", () => {
        const records = [
            createRecord(),

            createRecord({
                version: 0,
            }),
        ];

        expect(() =>
            mapBusinessRecordPayloadList(records)
        ).toThrow();
    });
});