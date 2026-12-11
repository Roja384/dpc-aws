import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {
    CreateTableCommand,
    waitUntilTableExists,
} from "@aws-sdk/client-dynamodb";
import { PutCommand } from "@aws-sdk/lib-dynamodb";
import { database, dynamoClient } from "../config/db.js";
import { envConfig } from "../config/env.js";

async function ensureLocalTable(TableName, keys) {
    try {
        await dynamoClient.send(
            new CreateTableCommand({
                TableName,
                BillingMode: "PAY_PER_REQUEST",
                KeySchema: keys.map((AttributeName, index) => ({
                    AttributeName,
                    KeyType: index === 0 ? "HASH" : "RANGE",
                })),
                AttributeDefinitions: keys.map((AttributeName) => ({
                    AttributeName,
                    AttributeType: "S",
                })),
            })
        );
    } catch (error) {
        if (error.name !== "ResourceInUseException") {
            throw error;
        }
    }

    await waitUntilTableExists(
        { client: dynamoClient, maxWaitTime: 30 },
        { TableName }
    );
}

const productsPath = new URL("../data/products.json", import.meta.url);
const accessoriesPath = new URL("../data/accessories.json", import.meta.url);
const hotspotsPath = new URL("../data/hotspots.json", import.meta.url);

const ACCESSORY_HOTSPOTS = {
    "bp-tr12": [
        {
            id: "bp-tr12",
            title: "BP TR12",
            description:
                "Extended upper output exit tray for high-volume document separation.",
            anchor: [0.58, 0.5, 0.5],
            videoURL: null,
        },
    ],
    "bp-tr12-variant": [
        {
            id: "bp-tr12-variant",
            title: "BP TR12 Variant",
            description:
                "Compact upper exit tray optimized for smaller office footprints.",
            anchor: [0.58, 0.5, 0.5],
            videoURL: null,
        },
    ],
    "finisher-fn15": [
        {
            id: "finisher-fn15",
            title: "Finisher FN15",
            description:
                "Multi-tray floor-standing finisher with stapling and sorting support.",
            anchor: [0.55, 0.62, 1],
            videoURL: null,
        },
    ],
    "large-capacitor-lc10": [
        {
            id: "large-capacitor-lc10",
            title: "Large Capacitor LC10",
            description:
                "Side high-capacity paper feed cabinet for continuous print runs.",
            anchor: [0.5, 0.54, 1],
            videoURL: null,
        },
    ],
    "tray-de12": [
        {
            id: "tray-de12",
            title: "Tray DE12",
            description:
                "Dual-drawer pedestal paper cassette unit supporting extra media sizes.",
            anchor: [0.5, 0.5, 1],
            videoURL: null,
        },
    ],
};

function inferSeries(product) {
    if (typeof product.series === "string" && product.series.trim()) {
        return product.series.trim();
    }
    const match = String(product.name || "").match(/\b([A-Z]{2}\d+)\b/);
    return match ? match[1] : "TU11";
}

function inferAccessoryType(accessory) {
    if (typeof accessory.type === "string" && accessory.type.trim()) {
        return accessory.type.trim();
    }
    if (accessory.exclusiveGroup) {
        return "output-tray";
    }
    if (accessory.id.includes("finisher")) {
        return "finisher";
    }
    if (accessory.id.includes("capacitor")) {
        return "paper-feed";
    }
    if (accessory.id.includes("tray")) {
        return "paper-tray";
    }
    return "accessory";
}

export async function seedDatabase() {
    const productsData = JSON.parse(readFileSync(productsPath, "utf-8"));
    const accessoriesData = JSON.parse(readFileSync(accessoriesPath, "utf-8"));
    const hotspotsData = JSON.parse(readFileSync(hotspotsPath, "utf-8"));

    if (envConfig.dynamoEndpoint) {
        await Promise.all([
            ensureLocalTable(envConfig.productsTable, ["productId"]),
            ensureLocalTable(envConfig.accessoriesTable, ["accessoryId"]),
            ensureLocalTable(envConfig.productAccessoriesTable, [
                "productId",
                "accessoryId",
            ]),
            ensureLocalTable(envConfig.configurationsTable, ["configurationId"]),
            ensureLocalTable(envConfig.proposalsTable, ["proposalId"]),
        ]);
    } else if (
        !["PRODUCTS_TABLE", "ACCESSORIES_TABLE", "PRODUCT_ACCESSORIES_TABLE"]
            .every((name) => process.env[name]?.trim())
    ) {
        throw new Error(
            "Set DYNAMODB_ENDPOINT for local seeding or explicitly set all three catalogue table names for AWS."
        );
    }

    const productItems = productsData.map((product) => ({
        productId: product.id,
        name: product.name,
        series: inferSeries(product),
        description: product.description || "",
        price: typeof product.price === "number" ? product.price : null,
        currency: product.currency || "USD",
        modelURL: product.modelPath || `/assets/models/${product.file}`,
        specifications: {
            category: product.category || "Multifunction Printer",
            file: product.file,
            rotation: product.rotation || [0, 0, 0],
            scale: product.scale ?? 1,
            supportsHotspots: Boolean(product.supportsHotspots),
            samplePricing: Boolean(product.samplePricing),
            maxAccessories: product.maxAccessories ?? 5,
        },
        dimensions: product.dimensions || {
            width: 0,
            height: 0,
            depth: 0,
            unit: "m",
        },
        hotspots: product.supportsHotspots ? hotspotsData : [],
        modelVersion: product.modelVersion || "1.0.0",
        isActive: true,
    }));

    const accessoryItems = accessoriesData.map((accessory) => ({
        accessoryId: accessory.id,
        name: accessory.name,
        type: inferAccessoryType(accessory),
        description: accessory.description || "",
        price: typeof accessory.price === "number" ? accessory.price : null,
        modelURL: accessory.modelPath || `/assets/models/${accessory.file}`,
        specifications: {
            file: accessory.file,
            currency: accessory.currency || "USD",
            samplePricing: Boolean(accessory.samplePricing),
        },
        hotspots: ACCESSORY_HOTSPOTS[accessory.id] || [],
        modelVersion: accessory.modelVersion || "1.0.0",
        isActive: true,
    }));

    const accessoryById = new Map(
        accessoriesData.map((item) => [item.id, item])
    );

    const ruleItems = [];
    for (const product of productsData) {
        const accessoryIds = product.accessoryIds || [];

        for (const [index, accessoryId] of accessoryIds.entries()) {
            const accessory = accessoryById.get(accessoryId);
            if (!accessory) continue;

            ruleItems.push({
                productId: product.id,
                accessoryId,
                order: index,
                attachment: {
                    position: accessory.position || [0, 0, 0],
                    rotation: accessory.rotation || [0, 0, 0],
                    scale: accessory.scale ?? 1,
                },
                exclusiveGroup: accessory.exclusiveGroup || null,
                requires: Array.isArray(accessory.requires)
                    ? accessory.requires
                    : [],
                excludes: Array.isArray(accessory.excludes)
                    ? accessory.excludes
                    : [],
                isActive: true,
            });
        }
    }

    const tableItems = [
        [envConfig.productsTable, productItems],
        [envConfig.accessoriesTable, accessoryItems],
        [envConfig.productAccessoriesTable, ruleItems],
    ];

    for (const [TableName, items] of tableItems) {
        for (const Item of items) {
            await database.send(new PutCommand({ TableName, Item }));
        }
    }

    return {
        products: productItems.length,
        accessories: accessoryItems.length,
        product_accessories: ruleItems.length,
    };
}

const isMainModule =
    process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMainModule) {
    seedDatabase()
        .then((summary) => {
            console.info("[Seed] Database seeded successfully:", summary);
        })
        .catch((error) => {
            console.error("[Seed] Database seed failed:", error?.message);
            process.exitCode = 1;
        })
        .finally(() => {
            database.destroy();
        });
}