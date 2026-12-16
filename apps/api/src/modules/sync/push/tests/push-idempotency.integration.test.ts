import {
    afterAll,
    describe,
    expect,
    it,
} from "vitest";

import {
    prisma,
} from "@/lib/database/prisma";

describe("Central push integration environment", () => {

    afterAll(async () => {
        await prisma.$disconnect();
    });

    it("connects to the dedicated integration database", async () => {

        const result = await prisma.$queryRaw<
            Array<{
                databaseName: string;
            }>
        >`
            SELECT current_database() AS "databaseName"
        `;

        expect(result).toHaveLength(1);

        expect(result[0]?.databaseName).toBe(
            "central_test_db"
        );
    });

    it("has an initialized synchronization version counter", async () => {

        const result = await prisma.$queryRaw<
            Array<{
                id: number;
                lastVersion: bigint;
            }>
        >`
            SELECT
                id,
                last_version AS "lastVersion"
            FROM sync_version_counters
            WHERE id = 1
        `;

        expect(result).toHaveLength(1);

        expect(result[0]?.id).toBe(1);

        expect(
            result[0]?.lastVersion
        ).toBeGreaterThanOrEqual(0n);
    });

    it("supports PostgreSQL interactive transactions", async () => {

        const result = await prisma.$transaction(
            async (tx) => {

                return tx.$queryRaw<
                    Array<{
                        value: number;
                    }>
                >`
                    SELECT 1::integer AS value
                `;
            }
        );

        expect(result).toEqual([
            {
                value: 1,
            },
        ]);
    });

    it("contains the required Central push tables", async () => {

        const result = await prisma.$queryRaw<
            Array<{
                tableName: string;
            }>
        >`
            SELECT
                table_name AS "tableName"
            FROM information_schema.tables
            WHERE table_schema = 'public'
              AND table_name IN (
                  'business_records',
                  'sync_inbox',
                  'sync_change_logs',
                  'sync_version_counters'
              )
        `;

        const tableNames = result.map(
            (table) => table.tableName
        );

        expect(tableNames).toEqual(
            expect.arrayContaining([
                "business_records",
                "sync_inbox",
                "sync_change_logs",
                "sync_version_counters",
            ])
        );

        expect(tableNames).toHaveLength(4);
    });
});