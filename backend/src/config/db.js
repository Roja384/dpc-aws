import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { envConfig } from "./env.js";

const { dynamoEndpoint } = envConfig;
if (dynamoEndpoint) {
    const endpoint = new URL(dynamoEndpoint);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname)) {
        throw new Error("DYNAMODB_ENDPOINT must point to DynamoDB Local on loopback.");
    }
}

export const dynamoClient = new DynamoDBClient(
    dynamoEndpoint
        ? {
              endpoint: dynamoEndpoint,
              region: "us-east-1",
              credentials: { accessKeyId: "local", secretAccessKey: "local" },
          }
        : {}
);
export const database = DynamoDBDocumentClient.from(dynamoClient, {
    marshallOptions: { removeUndefinedValues: true },
});
