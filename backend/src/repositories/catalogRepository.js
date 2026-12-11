import { GetCommand, paginateQuery, paginateScan } from "@aws-sdk/lib-dynamodb";
import { database } from "../config/db.js";
import { envConfig } from "../config/env.js";

async function scanTable(TableName) {
    const items = [];

    for await (const page of paginateScan(
        { client: database },
        { TableName, ConsistentRead: true }
    )) {
        items.push(...(page.Items || []));
    }

    return items;
}

async function queryRules(productId) {
    const items = [];

    for await (const page of paginateQuery(
        { client: database },
        {
            TableName: envConfig.productAccessoriesTable,
            ConsistentRead: true,
            KeyConditionExpression: "productId = :id",
            ExpressionAttributeValues: { ":id": productId },
        }
    )) {
        items.push(...(page.Items || []));
    }

    return items;
}

async function getCatalogItem(TableName, Key) {
    const { Item } = await database.send(
        new GetCommand({
            TableName,
            Key,
            ConsistentRead: true,
        })
    );
    return Item;
}

function normalizePrice(value) {
    return typeof value === "number" && Number.isFinite(value) && value >= 0
        ? value
        : null;
}

function extractModelURLPathname(modelURL = "") {
    if (typeof modelURL !== "string") return "";
    const trimmed = modelURL.trim();
    if (!trimmed) return "";

    if (/^https?:\/\//i.test(trimmed)) {
        try {
            return new URL(trimmed).pathname;
        } catch {
            return trimmed;
        }
    }

    return trimmed;
}

function deriveFileFromModelURL(modelURL = "", fallbackFile = "") {
    if (typeof fallbackFile === "string" && fallbackFile.trim()) {
        return fallbackFile.trim();
    }

    const pathname = extractModelURLPathname(modelURL);
    if (!pathname) return "";

    const configuredPrefix = `${envConfig.assetsRoute}/models/`;
    if (pathname.startsWith(configuredPrefix)) {
        return decodeURIComponent(pathname.slice(configuredPrefix.length));
    }

    const legacyPrefix = "/assets/models/";
    if (pathname.startsWith(legacyPrefix)) {
        return decodeURIComponent(pathname.slice(legacyPrefix.length));
    }

    return pathname.replace(/^\/+/, "");
}

function normalizeCatalogModelURL(modelURL = "") {
    if (typeof modelURL !== "string") return "";
    const trimmed = modelURL.trim();
    if (!trimmed) return "";

    const legacyPrefix = "/assets/models/";
    if (envConfig.assetsRoute !== "/assets" && trimmed.startsWith(legacyPrefix)) {
        return `${envConfig.assetsRoute}/models/${trimmed.slice(legacyPrefix.length)}`;
    }

    return trimmed;
}

export function mapAccessoryToCatalogDto(accessoryDoc, ruleDoc = null) {
    const specs = accessoryDoc.specifications || {};
    const attachment = ruleDoc?.attachment || {};
    const currency =
        typeof specs.currency === "string" && specs.currency.trim()
            ? specs.currency.trim()
            : "USD";

    const resolvedModelURL = normalizeCatalogModelURL(accessoryDoc.modelURL);

    return {
        id: accessoryDoc.accessoryId,
        name: accessoryDoc.name,
        type: accessoryDoc.type || "accessory",
        description: accessoryDoc.description || "",
        file: deriveFileFromModelURL(resolvedModelURL, specs.file),
        modelPath: resolvedModelURL,
        modelURL: resolvedModelURL,
        exclusiveGroup: ruleDoc?.exclusiveGroup ?? null,
        requires: Array.isArray(ruleDoc?.requires) ? ruleDoc.requires : [],
        excludes: Array.isArray(ruleDoc?.excludes) ? ruleDoc.excludes : [],
        price: normalizePrice(accessoryDoc.price),
        currency,
        samplePricing: Boolean(specs.samplePricing),
        position: Array.isArray(attachment.position)
            ? attachment.position
            : [0, 0, 0],
        rotation: Array.isArray(attachment.rotation)
            ? attachment.rotation
            : [0, 0, 0],
        scale:
            typeof attachment.scale === "number" &&
            Number.isFinite(attachment.scale)
                ? attachment.scale
                : 1,
        hotspots: Array.isArray(accessoryDoc.hotspots)
            ? accessoryDoc.hotspots
            : [],
        specifications: specs,
        modelVersion: accessoryDoc.modelVersion || "1.0.0",
    };
}

export function mapProductToCatalogDto(
    productDoc,
    accessoriesById = new Map(),
    ruleDocs = []
) {
    const specs = productDoc.specifications || {};
    const activeRules = [...ruleDocs]
        .sort((a, b) => a.order - b.order)
        .filter((rule) => accessoriesById.has(rule.accessoryId));

    const accessories = activeRules.map((rule) =>
        mapAccessoryToCatalogDto(accessoriesById.get(rule.accessoryId), rule)
    );

    const resolvedModelURL = normalizeCatalogModelURL(productDoc.modelURL);

    return {
        id: productDoc.productId,
        name: productDoc.name,
        series: productDoc.series || "",
        category: specs.category || productDoc.series || "Multifunction Printer",
        description: productDoc.description || "",
        file: deriveFileFromModelURL(resolvedModelURL, specs.file),
        modelPath: resolvedModelURL,
        modelURL: resolvedModelURL,
        rotation: Array.isArray(specs.rotation) ? specs.rotation : [0, 0, 0],
        scale:
            typeof specs.scale === "number" && Number.isFinite(specs.scale)
                ? specs.scale
                : 1,
        supportsHotspots: Boolean(specs.supportsHotspots),
        price: normalizePrice(productDoc.price),
        currency:
            typeof productDoc.currency === "string" && productDoc.currency.trim()
                ? productDoc.currency.trim()
                : "USD",
        samplePricing: Boolean(specs.samplePricing),
        maxAccessories:
            typeof specs.maxAccessories === "number" && specs.maxAccessories > 0
                ? specs.maxAccessories
                : 5,
        dimensions: productDoc.dimensions || {
            width: 0,
            height: 0,
            depth: 0,
            unit: "m",
        },
        hotspots: Array.isArray(productDoc.hotspots) ? productDoc.hotspots : [],
        specifications: specs,
        modelVersion: productDoc.modelVersion || "1.0.0",
        accessoryIds: accessories.map((item) => item.id),
        accessories,
    };
}

export async function getAllActiveCatalogProducts() {
    const [products, accessories, rules] = await Promise.all([
        scanTable(envConfig.productsTable),
        scanTable(envConfig.accessoriesTable),
        scanTable(envConfig.productAccessoriesTable),
    ]);

    const accessoriesById = new Map(
        accessories
            .filter((item) => item.isActive)
            .map((item) => [item.accessoryId, item])
    );

    const rulesByProductId = new Map();
    for (const rule of rules.filter((item) => item.isActive)) {
        if (!rulesByProductId.has(rule.productId)) {
            rulesByProductId.set(rule.productId, []);
        }
        rulesByProductId.get(rule.productId).push(rule);
    }

    return products
        .filter((item) => item.isActive)
        .sort((a, b) => a.productId.localeCompare(b.productId))
        .map((product) =>
            mapProductToCatalogDto(
                product,
                accessoriesById,
                rulesByProductId.get(product.productId) || []
            )
        );
}

export async function getCatalogProductById(
    productId,
    { includeInactive = false } = {}
) {
    const product = await getCatalogItem(envConfig.productsTable, { productId });
    if (!product || (!includeInactive && !product.isActive)) {
        return null;
    }

    const rules = (await queryRules(productId)).filter(
        (rule) => includeInactive || rule.isActive
    );

    const accessories = await Promise.all(
        rules.map((rule) =>
            getCatalogItem(envConfig.accessoriesTable, {
                accessoryId: rule.accessoryId,
            })
        )
    );

    const accessoriesById = new Map(
        accessories
            .filter((item) => item && (includeInactive || item.isActive))
            .map((item) => [item.accessoryId, item])
    );

    return mapProductToCatalogDto(product, accessoriesById, rules);
}

export async function loadCatalogFromDatabase() {
    const catalogProducts = await getAllActiveCatalogProducts();

    const arProducts = Object.fromEntries(
        catalogProducts.map((product) => [
            product.id,
            {
                id: product.id,
                name: product.name,
                file: product.file,
                rotation: product.rotation || [0, 0, 0],
                scale: product.scale ?? 1,
                accessories: product.accessoryIds || [],
                modelVersion: product.modelVersion || "1.0.0",
            },
        ])
    );

    const arAccessories = {};
    for (const product of catalogProducts) {
        for (const accessory of product.accessories || []) {
            if (!Object.hasOwn(arAccessories, accessory.id)) {
                arAccessories[accessory.id] = {
                    file: accessory.file,
                    exclusiveGroup: accessory.exclusiveGroup,
                    requires: accessory.requires || [],
                    excludes: accessory.excludes || [],
                    position: accessory.position || [0, 0, 0],
                    rotation: accessory.rotation || [0, 0, 0],
                    scale: accessory.scale ?? 1,
                    modelVersion: accessory.modelVersion || "1.0.0",
                };
            }
        }
    }

    return {
        catalogProducts,
        arProducts,
        arAccessories,
    };
}