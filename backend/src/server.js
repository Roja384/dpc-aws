import app from "./app.js";
import { resetARSessionCache } from "./cache/arSessionCache.js";
import { database } from "./config/db.js";
import { envConfig } from "./config/env.js";

let server = null;
let isShuttingDown = false;

async function shutdown(signal) {
    if (isShuttingDown) {
        return;
    }
    isShuttingDown = true;

    console.info(`[Server] Received ${signal}. Shutting down gracefully...`);

    const closeServer = () =>
        new Promise((resolve) => {
            if (!server) {
                resolve();
                return;
            }
            server.close(() => resolve());
        });

    try {
        await closeServer();
        await resetARSessionCache();
        database.destroy();
        console.info("[Server] Shutdown complete.");
        process.exit(0);
    } catch (error) {
        console.error("[Server] Error during shutdown:", error?.message);
        process.exit(1);
    }
}

async function startServer() {
    try {
        server = app.listen(envConfig.port, envConfig.host, () => {
            console.log(
                `DPC Backend running on ${envConfig.host}:${envConfig.port}`
            );
        });

        process.on("SIGINT", () => shutdown("SIGINT"));
        process.on("SIGTERM", () => shutdown("SIGTERM"));
    } catch (error) {
        console.error("[Server] Failed to start:", error?.message);
        process.exit(1);
    }
}

startServer();
