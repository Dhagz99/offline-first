export function assertIntegrationDatabase(): void {
    const nodeEnv = process.env.NODE_ENV;
    const appMode = process.env.APP_MODE;
    const syncEnabled = process.env.SYNC_ENABLED;
    const databaseUrl = process.env.DATABASE_URL;

    if (nodeEnv !== "test") {
        throw new Error(
            "[INTEGRATION GUARD] NODE_ENV must be test."
        );
    }

    if (appMode !== "CENTRAL") {
        throw new Error(
            "[INTEGRATION GUARD] APP_MODE must be CENTRAL."
        );
    }

    if (syncEnabled !== "false") {
        throw new Error(
            "[INTEGRATION GUARD] SYNC_ENABLED must be false."
        );
    }

    if (!databaseUrl) {
        throw new Error(
            "[INTEGRATION GUARD] DATABASE_URL is required."
        );
    }

    let parsedUrl: URL;

    try {
        parsedUrl = new URL(databaseUrl);
    } catch {
        throw new Error(
            "[INTEGRATION GUARD] Invalid DATABASE_URL."
        );
    }

    const allowedProtocols = [
        "postgresql:",
        "postgres:",
    ];

    if (!allowedProtocols.includes(parsedUrl.protocol)) {
        throw new Error(
            "[INTEGRATION GUARD] PostgreSQL is required."
        );
    }

    const allowedHosts = [
        "localhost",
        "127.0.0.1",
    ];

    if (!allowedHosts.includes(parsedUrl.hostname)) {
        throw new Error(
            "[INTEGRATION GUARD] Database must be local."
        );
    }

    if (parsedUrl.port !== "15436") {
        throw new Error(
            "[INTEGRATION GUARD] Database port must be 15436."
        );
    }

    if (parsedUrl.pathname !== "/central_test_db") {
        throw new Error(
            "[INTEGRATION GUARD] Database must be central_test_db."
        );
    }

    console.info(
        "[INTEGRATION GUARD] Test database configuration validated."
    );
}