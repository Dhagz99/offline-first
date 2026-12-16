import { randomUUID } from "node:crypto";

import {
    prisma,
} from "@/lib/database/prisma";

import {
    assertIntegrationDatabase,
} from "@/tests/integration/integration-db.guard";

/* ==========================================
   TYPES
========================================== */

export interface PushFailureFixture {
    remove: () => Promise<void>;
}

/* ==========================================
   UUID VALIDATION
========================================== */

const UUID_PATTERN =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* ==========================================
   VERIFY ACTUAL DATABASE
========================================== */

async function verifyIntegrationDatabase():
    Promise<void> {

    assertIntegrationDatabase();

    const result = await prisma.$queryRaw<
        {
            database_name: string;
        }[]
    >`
        SELECT current_database() AS database_name
    `;

    if (
        result[0]?.database_name !==
        "central_test_db"
    ) {
        throw new Error(
            "Failure fixtures are only allowed in central_test_db"
        );
    }
}

/* ==========================================
   INSTALL CHANGE LOG FAILURE
========================================== */

export async function installPushChangeLogFailure(
    eventId: string
): Promise<PushFailureFixture> {

    /* ==========================================
       VERIFY SAFE INTEGRATION ENVIRONMENT
    ========================================== */

    await verifyIntegrationDatabase();

    if (!UUID_PATTERN.test(eventId)) {
        throw new Error(
            "Invalid integration event UUID"
        );
    }

    /* ==========================================
       GENERATE UNIQUE SQL IDENTIFIERS
    ========================================== */

    const suffix = randomUUID()
        .replace(/-/g, "");

    const functionName =
        `it_push_fail_fn_${suffix}`;

    const triggerName =
        `it_push_fail_trg_${suffix}`;

    /* ==========================================
       INSTALL FAILURE FUNCTION AND TRIGGER
    ========================================== */

    await prisma.$transaction(async (tx) => {

        await tx.$executeRawUnsafe(`
            CREATE FUNCTION public.${functionName}()
            RETURNS trigger
            LANGUAGE plpgsql
            AS $failure$
            BEGIN

                IF NEW.event_id = '${eventId}'::uuid THEN

                    RAISE EXCEPTION
                        'Integration test: forced push change log failure'
                        USING ERRCODE = 'P0001';

                END IF;

                RETURN NEW;

            END;
            $failure$;
        `);

        await tx.$executeRawUnsafe(`
            CREATE TRIGGER ${triggerName}
            AFTER INSERT
            ON public.sync_change_logs
            FOR EACH ROW
            EXECUTE FUNCTION public.${functionName}();
        `);
    });

    /* ==========================================
       RETURN CLEANUP FUNCTION
    ========================================== */

    let removed = false;

    return {

        remove: async (): Promise<void> => {

            if (removed) {
                return;
            }

            await verifyIntegrationDatabase();

            await prisma.$transaction(async (tx) => {

                await tx.$executeRawUnsafe(`
                    DROP TRIGGER IF EXISTS
                        ${triggerName}
                    ON public.sync_change_logs;
                `);

                await tx.$executeRawUnsafe(`
                    DROP FUNCTION IF EXISTS
                        public.${functionName}();
                `);
            });

            removed = true;
        },
    };
}