import "dotenv/config";

import { prisma } from "../../src/lib/database/prisma";

import { seedPermissions } from "../seeders/permission.seed";

async function main() {
    const appMode = process.env.APP_MODE;

    /* ==========================================
       CENTRAL MODE VALIDATION
    ========================================== */

    if (appMode !== "CENTRAL") {
        throw new Error(
            `Permission seeding is only allowed in CENTRAL mode. Current mode: ${appMode}`
        );
    }

    console.log("========================================");
    console.log("Starting Permission Seed");
    console.log("Application Mode:", appMode);
    console.log("========================================");

    /* ==========================================
       TRANSACTIONAL PERMISSION SEED
    ========================================== */

    await prisma.$transaction(
        async (tx) => {
            await seedPermissions(tx);
        },
        {
            maxWait: 10_000,
            timeout: 30_000,
        }
    );

    console.log("========================================");
    console.log("Permission seed completed successfully");
    console.log("========================================");
}

main()
    .catch((error: unknown) => {
        console.error("Permission seed failed:", error);

        process.exitCode = 1;
    })
    .finally(async () => {
        await prisma.$disconnect();
    });