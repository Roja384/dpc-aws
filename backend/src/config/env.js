import dotenv from "dotenv";
import { fileURLToPath } from "node:url";

dotenv.config({
    path: fileURLToPath(new URL("../../.env", import.meta.url)),
    quiet: true,
});

function trimEnv(value) {
    if (typeof value !== "string") {
        return "";
    }
    return value.trim().replace(/^['"]+|['"]+$/g, "");
}

function parseTrustProxy(rawValue) {
    const trimmed = trimEnv(rawValue);
    if (!trimmed || trimmed.toLowerCase() === "true") {
        // Trust only private/loopback reverse proxies so direct HTTP clients cannot
        // spoof X-Forwarded-Proto or X-Forwarded-Host headers.
        return "loopback, linklocal, uniquelocal";
    }
    if (trimmed.toLowerCase() === "false") {
        return false;
    }
    if (/^\d+$/.test(trimmed)) {
        return Number.parseInt(trimmed, 10);
    }
    return trimmed;
}

function normalizeRoutePath(rawValue, fallback, { allowRoot = false } = {}) {
    const trimmed = trimEnv(rawValue);
    if (!trimmed) {
        return fallback;
    }
    const withLeadingSlash = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
    const normalized = withLeadingSlash.replace(/\/+$/, "");
    if (!normalized) {
        return allowRoot ? "/" : fallback;
    }
    return normalized;
}

function parsePositiveInt(rawValue, fallback) {
    const parsed = Number.parseInt(trimEnv(rawValue), 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseOptionalBoolean(rawValue) {
    const normalized = trimEnv(rawValue).toLowerCase();
    if (normalized === "true") return true;
    if (normalized === "false") return false;
    return null;
}

function normalizeOriginEntry(rawEntry) {
    const cleaned = trimEnv(rawEntry).replace(/\/+$/, "");
    if (!cleaned) {
        return "";
    }
    try {
        return new URL(cleaned).origin;
    } catch {
        return cleaned;
    }
}

const rawOrigins = [
    process.env.FRONTEND_URL || "",
    process.env.ALLOWED_ORIGINS || "",
]
    .filter(Boolean)
    .join(",");

const arSessionCacheUrl =
    trimEnv(process.env.AR_SESSION_CACHE_URL) || trimEnv(process.env.REDIS_URL);

function resolveARSessionCacheProvider(rawValue, cacheUrl) {
    const normalized = trimEnv(rawValue).toLowerCase();
    if (normalized) {
        return normalized;
    }
    return cacheUrl ? "redis" : "memory";
}

export const envConfig = {
    port: Number(process.env.PORT || 5000),
    host: trimEnv(process.env.HOST) || "0.0.0.0",
    allowedOrigins: [
        ...new Set(
            rawOrigins
                .split(",")
                .map(normalizeOriginEntry)
                .filter(Boolean)
        ),
    ],
    allowLocalOrigins: process.env.ALLOW_LOCAL_ORIGINS !== "false",
    trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
    requireHttps: parseOptionalBoolean(process.env.REQUIRE_HTTPS),
    apiPrefix: normalizeRoutePath(process.env.API_PREFIX, "/api/v1"),
    assetsRoute: normalizeRoutePath(process.env.ASSETS_ROUTE, "/assets"),
    arLiveRoute: normalizeRoutePath(process.env.AR_LIVE_ROUTE, "/ar/live"),
    arSessionTtlMs: parsePositiveInt(process.env.AR_SESSION_TTL_MS, 180 * 1000),
    arSessionMaxDevices: parsePositiveInt(process.env.AR_SESSION_MAX_DEVICES, 5),
    arSessionCacheProvider: resolveARSessionCacheProvider(
        process.env.AR_SESSION_CACHE_PROVIDER,
        arSessionCacheUrl
    ),
    arSessionCacheUrl,
    arSessionCacheKeyPrefix:
        trimEnv(process.env.AR_SESSION_CACHE_KEY_PREFIX) || "dpc:ar:session:",
    arSessionCacheCleanupIntervalMs: parsePositiveInt(
        process.env.AR_SESSION_CACHE_CLEANUP_INTERVAL_MS,
        30 * 1000
    ),
    arSessionCacheConnectTimeoutMs: parsePositiveInt(
        process.env.AR_SESSION_CACHE_CONNECT_TIMEOUT_MS,
        5000
    ),
    arSessionCacheCommandTimeoutMs: parsePositiveInt(
        process.env.AR_SESSION_CACHE_COMMAND_TIMEOUT_MS,
        5000
    ),
    arSessionCacheTlsRejectUnauthorized:
        process.env.AR_SESSION_CACHE_TLS_REJECT_UNAUTHORIZED !== "false",
    dynamoEndpoint: trimEnv(process.env.DYNAMODB_ENDPOINT),
    productsTable:
        trimEnv(process.env.PRODUCTS_TABLE) || "dpc-local-products",
    accessoriesTable:
        trimEnv(process.env.ACCESSORIES_TABLE) || "dpc-local-accessories",
    productAccessoriesTable:
        trimEnv(process.env.PRODUCT_ACCESSORIES_TABLE) || "dpc-local-product-accessories",
    configurationsTable:
        trimEnv(process.env.CONFIGURATIONS_TABLE) || "dpc-local-configurations",
    proposalsTable:
        trimEnv(process.env.PROPOSALS_TABLE) || "dpc-local-proposals",
    assemblyVersion: trimEnv(process.env.ASSEMBLY_VERSION) || "1.0.0",
};