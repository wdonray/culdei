/**
 * DynamoDB JSON API transport over fetch with SigV4 signing.
 *
 * No AWS SDK dependency: the four operations Culdei needs
 * (PutItem/GetItem/Query, plus CreateTable for local dynalite
 * seeding) are plain signed HTTPS POSTs. The same code runs
 * against dynalite locally (dummy credentials, http endpoint)
 * and would run against real DynamoDB after Donray approves
 * provisioning (#141); credentials then come from the runtime
 * role, never from code or long-lived keys in the repo.
 *
 * Server-only module: nothing in the client bundle imports it.
 */
import { createHash, createHmac } from "node:crypto";
import {
  assertItemSize,
  assertNoPersonalFinanceFields,
  STATE_INDEX_NAME,
  TABLE_NAME,
  ZIP_INDEX_NAME,
  type DynamoItem,
  type DynamoTransport,
  type PutCondition,
  type QueryOptions,
} from "./dynamo";

export interface DynamoHttpConfig {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  tableName?: string;
  timeoutMs?: number;
}

type AttributeValue =
  | { S: string }
  | { N: string }
  | { BOOL: boolean }
  | { NULL: true }
  | { L: AttributeValue[] }
  | { M: Record<string, AttributeValue> };

export function marshal(value: unknown): AttributeValue {
  if (value === null || value === undefined) return { NULL: true };
  if (typeof value === "string") return { S: value };
  if (typeof value === "number") {
    if (!Number.isFinite(value))
      throw new Error("Cannot store non-finite number.");
    return { N: String(value) };
  }
  if (typeof value === "boolean") return { BOOL: value };
  if (Array.isArray(value)) return { L: value.map(marshal) };
  if (typeof value === "object") {
    const map: Record<string, AttributeValue> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) map[k] = marshal(v);
    }
    return { M: map };
  }
  throw new Error(`Cannot marshal ${typeof value} for DynamoDB.`);
}

export function unmarshal(value: AttributeValue): unknown {
  if ("S" in value) return value.S;
  if ("N" in value) return Number(value.N);
  if ("BOOL" in value) return value.BOOL;
  if ("NULL" in value) return null;
  if ("L" in value) return value.L.map(unmarshal);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value.M)) out[k] = unmarshal(v);
  return out;
}

export function marshalItem(item: DynamoItem): Record<string, AttributeValue> {
  const out: Record<string, AttributeValue> = {};
  for (const [k, v] of Object.entries(item)) {
    if (v !== undefined) out[k] = marshal(v);
  }
  return out;
}

function unmarshalItem(raw: Record<string, AttributeValue>): DynamoItem {
  return unmarshal({ M: raw }) as DynamoItem;
}

function sha256Hex(data: string): string {
  return createHash("sha256").update(data, "utf8").digest("hex");
}

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac("sha256", key).update(data, "utf8").digest();
}

/** SigV4 signing for service dynamodb; exported for unit tests. */
export function signRequest(
  config: DynamoHttpConfig,
  target: string,
  body: string,
  now: Date,
): Record<string, string> {
  const url = new URL(config.endpoint);
  const amzDate = now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
  const dateStamp = amzDate.slice(0, 8);
  const headers: Record<string, string> = {
    "content-type": "application/x-amz-json-1.0",
    host: url.host,
    "x-amz-date": amzDate,
    "x-amz-target": target,
  };
  if (config.sessionToken)
    headers["x-amz-security-token"] = config.sessionToken;
  const signedHeaderNames = Object.keys(headers).sort();
  const canonicalHeaders = signedHeaderNames
    .map((name) => `${name}:${headers[name]!.trim()}\n`)
    .join("");
  const canonicalRequest = [
    "POST",
    url.pathname || "/",
    "",
    canonicalHeaders,
    signedHeaderNames.join(";"),
    sha256Hex(body),
  ].join("\n");
  const scope = `${dateStamp}/${config.region}/dynamodb/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    sha256Hex(canonicalRequest),
  ].join("\n");
  const kDate = hmac(`AWS4${config.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, config.region);
  const kService = hmac(kRegion, "dynamodb");
  const kSigning = hmac(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning)
    .update(stringToSign, "utf8")
    .digest("hex");
  headers.authorization =
    `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, ` +
    `SignedHeaders=${signedHeaderNames.join(";")}, Signature=${signature}`;
  return headers;
}

export class DynamoHttpTransport implements DynamoTransport {
  private readonly tableName: string;

  constructor(private readonly config: DynamoHttpConfig) {
    this.tableName = config.tableName ?? TABLE_NAME;
  }

  private async call(
    operation: string,
    payload: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const body = JSON.stringify(payload);
    const target = `DynamoDB_20120810.${operation}`;
    const headers = signRequest(this.config, target, body, new Date());
    const response = await fetch(this.config.endpoint, {
      method: "POST",
      headers,
      body,
      signal: AbortSignal.timeout(this.config.timeoutMs ?? 10_000),
    });
    const text = await response.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      const error = new Error(
        `DynamoDB ${operation} failed (${response.status}): non-JSON response.`,
      );
      error.name = "DynamoError";
      throw error;
    }
    if (!response.ok) {
      const type = String(parsed.__type ?? parsed.code ?? "");
      const message = String(parsed.message ?? parsed.Message ?? text);
      const error = new Error(
        `DynamoDB ${operation} failed (${response.status}): ${message}`,
      );
      error.name =
        type.split("#").pop() ||
        (/ConditionalCheckFailed/.test(message)
          ? "ConditionalCheckFailedException"
          : "DynamoError");
      throw error;
    }
    return parsed;
  }

  async put(item: DynamoItem, condition?: PutCondition): Promise<boolean> {
    assertNoPersonalFinanceFields(item);
    assertItemSize(item);
    const payload: Record<string, unknown> = {
      TableName: this.tableName,
      Item: marshalItem(item),
    };
    if (condition) {
      if (condition.equals === null) {
        payload.ConditionExpression = "attribute_not_exists(pk)";
      } else {
        payload.ConditionExpression = "#cond = :cond";
        payload.ExpressionAttributeNames = { "#cond": condition.attribute };
        payload.ExpressionAttributeValues = {
          ":cond": marshal(condition.equals),
        };
      }
    }
    try {
      await this.call("PutItem", payload);
      return true;
    } catch (error) {
      if ((error as Error).name === "ConditionalCheckFailedException") {
        return false;
      }
      throw error;
    }
  }

  async get(pk: string, sk: string): Promise<DynamoItem | null> {
    const result = await this.call("GetItem", {
      TableName: this.tableName,
      Key: { pk: { S: pk }, sk: { S: sk } },
      ConsistentRead: true,
    });
    const item = result.Item as Record<string, AttributeValue> | undefined;
    return item ? unmarshalItem(item) : null;
  }

  private async queryAll(
    payload: Record<string, unknown>,
    options: QueryOptions = {},
  ): Promise<DynamoItem[]> {
    const items: DynamoItem[] = [];
    let startKey: unknown = options.startKey
      ? Object.fromEntries(
          Object.entries(options.startKey).map(([key, value]) => [
            key,
            { S: value },
          ]),
        )
      : undefined;
    const seenKeys = new Set<string>();
    do {
      const result = await this.call("Query", {
        ...payload,
        ...(options.limit ? { Limit: options.limit } : {}),
        ...(startKey ? { ExclusiveStartKey: startKey } : {}),
      });
      for (const raw of (result.Items as Record<string, AttributeValue>[]) ??
        []) {
        items.push(unmarshalItem(raw));
      }
      // A capped query stops at the cap: pagination beyond it is
      // the caller's explicit next page, never a silent full scan.
      if (options.limit && items.length >= options.limit) break;
      startKey = result.LastEvaluatedKey;
      if (startKey) {
        const fingerprint = JSON.stringify(startKey);
        if (seenKeys.has(fingerprint)) {
          throw new Error("DynamoDB Query pagination did not advance.");
        }
        seenKeys.add(fingerprint);
      }
    } while (startKey);
    return items;
  }

  async query(
    pk: string,
    skPrefix = "",
    options: QueryOptions = {},
  ): Promise<DynamoItem[]> {
    return this.queryAll(
      {
        TableName: this.tableName,
        KeyConditionExpression: skPrefix
          ? "pk = :pk AND begins_with(sk, :sk)"
          : "pk = :pk",
        ExpressionAttributeValues: {
          ":pk": { S: pk },
          ...(skPrefix ? { ":sk": { S: skPrefix } } : {}),
        },
        ConsistentRead: true,
      },
      options,
    );
  }

  async queryIndex(
    indexName: string,
    indexPk: string,
    indexSkPrefix = "",
    options: QueryOptions = {},
  ): Promise<DynamoItem[]> {
    const pkField = indexName === ZIP_INDEX_NAME ? "gsi1pk" : "gsi2pk";
    const skField = indexName === ZIP_INDEX_NAME ? "gsi1sk" : "gsi2sk";
    return this.queryAll(
      {
        TableName: this.tableName,
        IndexName: indexName,
        KeyConditionExpression: indexSkPrefix
          ? `${pkField} = :pk AND begins_with(${skField}, :sk)`
          : `${pkField} = :pk`,
        ExpressionAttributeValues: {
          ":pk": { S: indexPk },
          ...(indexSkPrefix ? { ":sk": { S: indexSkPrefix } } : {}),
        },
      },
      options,
    );
  }

  /**
   * Create the table with both GSIs. Local dynalite seeding and
   * the gated provisioning runbook only; runtime code never calls
   * this (runtime IAM has no table administration).
   */
  async createTable(): Promise<void> {
    try {
      await this.call("CreateTable", {
        TableName: this.tableName,
        BillingMode: "PAY_PER_REQUEST",
        AttributeDefinitions: [
          { AttributeName: "pk", AttributeType: "S" },
          { AttributeName: "sk", AttributeType: "S" },
          { AttributeName: "gsi1pk", AttributeType: "S" },
          { AttributeName: "gsi1sk", AttributeType: "S" },
          { AttributeName: "gsi2pk", AttributeType: "S" },
          { AttributeName: "gsi2sk", AttributeType: "S" },
        ],
        KeySchema: [
          { AttributeName: "pk", KeyType: "HASH" },
          { AttributeName: "sk", KeyType: "RANGE" },
        ],
        GlobalSecondaryIndexes: [
          {
            IndexName: ZIP_INDEX_NAME,
            KeySchema: [
              { AttributeName: "gsi1pk", KeyType: "HASH" },
              { AttributeName: "gsi1sk", KeyType: "RANGE" },
            ],
            Projection: { ProjectionType: "ALL" },
          },
          {
            IndexName: STATE_INDEX_NAME,
            KeySchema: [
              { AttributeName: "gsi2pk", KeyType: "HASH" },
              { AttributeName: "gsi2sk", KeyType: "RANGE" },
            ],
            Projection: { ProjectionType: "ALL" },
          },
        ],
      });
    } catch (error) {
      if ((error as Error).name !== "ResourceInUseException") throw error;
    }
    // Table creation is asynchronous (dynalite and real DynamoDB):
    // poll until ACTIVE so the first write cannot race activation.
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const described = await this.call("DescribeTable", {
        TableName: this.tableName,
      });
      const status = (described.Table as { TableStatus?: string } | undefined)
        ?.TableStatus;
      if (status === "ACTIVE") return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`Table ${this.tableName} did not become ACTIVE.`);
  }
}
