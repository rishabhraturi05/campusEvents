// MongoDB Atlas — shared client for the app and @auth/mongodb-adapter
import { MongoClient } from "mongodb";

const dbName = process.env.MONGODB_DB || "campusEvents";

function getMongoUri() {
  let raw = process.env.MONGODB_URI?.trim() || "";
  if (raw.startsWith("MONGODB_URI=")) {
    raw = raw.slice("MONGODB_URI=".length).trim();
  }

  if (!raw) {
    throw new Error("Missing MONGODB_URI in .env.local");
  }

  if (!raw.startsWith("mongodb://") && !raw.startsWith("mongodb+srv://")) {
    throw new Error(
      `Invalid MONGODB_URI in .env.local. Must start with "mongodb://" or "mongodb+srv://", received: "${raw}"`
    );
  }

  return raw;
}

const uri = getMongoUri();

const clientOptions = {
  maxPoolSize: 10,
  minPoolSize: 1,
  serverSelectionTimeoutMS: 5000,
  socketTimeoutMS: 45000,
};

let client;
let clientPromise;

function enrichMongoError(err) {
  const message = err?.message ?? "";
  err.userMessage =
    message ||
    "Cannot connect to MongoDB Atlas. Check: 1) Is your Atlas cluster active/resumed? 2) Does your current network/Wi-Fi allow port 27017? (Try switching to a mobile hotspot).";
  return err;
}

function createConnectedPromise() {
  const c = new MongoClient(uri, clientOptions);
  return c.connect().catch((err) => {
    if (process.env.NODE_ENV === "development") {
      global._mongoClientPromise = null;
      global._mongoClientInstance = null;
    }
    throw enrichMongoError(err);
  });
}

if (process.env.NODE_ENV === "development") {
  if (!global._mongoClientPromise) {
    global._mongoClientInstance = new MongoClient(uri, clientOptions);
    global._mongoClientPromise = createConnectedPromise();
  }
  clientPromise = global._mongoClientPromise;
} else {
  client = new MongoClient(uri, clientOptions);
  clientPromise = client.connect();
}

export default clientPromise;

export async function getDb() {
  try {
    let connectedClient;
    if (process.env.NODE_ENV === "development") {
      if (!global._mongoClientPromise) {
        global._mongoClientPromise = createConnectedPromise();
      }
      connectedClient = await global._mongoClientPromise;
    } else {
      connectedClient = await clientPromise;
    }
    return connectedClient.db(dbName);
  } catch (err) {
    throw enrichMongoError(err);
  }
}
