import { GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { database } from "../config/db.js";
import { envConfig } from "../config/env.js";

const SAFE_CONFIGURATION_ID = /^[a-zA-Z0-9_-]{8,128}$/;

export function redactMongoCredentials(message) {
    return String(message || "").replace(
        /(mongodb(?:\+srv)?:\/\/)([^/@\s]+)@/gi,
        "$1***:***@"
    );
}

export function isValidSavedConfigurationId(id) {
    return typeof id === "string" && SAFE_CONFIGURATION_ID.test(id);
}

function serializeConfigurationDoc(doc) {
    if (!doc) {
        return null;
    }

    const accessoryAssetVersions =
        doc.accessoryAssetVersions instanceof Map
            ? Object.fromEntries(doc.accessoryAssetVersions.entries())
            : { ...(doc.accessoryAssetVersions || {}) };

    return {
        configurationId: doc.configurationId,
        productId: doc.productId,
        accessoryIds: Array.isArray(doc.accessoryIds) ? doc.accessoryIds : [],
        productAssetVersion: doc.productAssetVersion,
        accessoryAssetVersions,
        assemblyVersion: doc.assemblyVersion,
        createdAt:
            doc.createdAt instanceof Date
                ? doc.createdAt.toISOString()
                : doc.createdAt,
    };
}

export async function saveConfigurationRecord(record) {
    if (!isValidSavedConfigurationId(record?.configurationId)) {
        throw new Error("Invalid configuration ID.");
    }

    const insertDocument = {
        configurationId: record.configurationId,
        productId: record.productId,
        accessoryIds: Array.isArray(record.accessoryIds)
            ? [...record.accessoryIds]
            : [],
        productAssetVersion: record.productAssetVersion,
        accessoryAssetVersions: record.accessoryAssetVersions || {},
        assemblyVersion: record.assemblyVersion,
        createdAt: new Date(record.createdAt ?? Date.now()).toISOString(),
    };

    try {
        await database.send(new PutCommand({
            TableName: envConfig.configurationsTable,
            Item: insertDocument,
            ConditionExpression: "attribute_not_exists(configurationId)",
        }));
        return serializeConfigurationDoc(insertDocument);
    } catch (error) {
        if (error.name === "ConditionalCheckFailedException") {
            return findConfigurationRecordById(insertDocument.configurationId);
        }
        throw error;
    }
}

export async function findConfigurationRecordById(configurationId) {
    if (!isValidSavedConfigurationId(configurationId)) {
        return null;
    }

    const { Item } = await database.send(new GetCommand({
        TableName: envConfig.configurationsTable,
        Key: { configurationId },
        ConsistentRead: true,
    }));
    return serializeConfigurationDoc(Item);
}
