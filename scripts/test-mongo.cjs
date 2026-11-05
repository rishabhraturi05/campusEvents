const fs = require("fs");
const net = require("net");
const { MongoClient } = require("mongodb");

// 1. Read .env.local
let env = {};
if (fs.existsSync(".env.local")) {
  for (const line of fs.readFileSync(".env.local", "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx !== -1) {
      const key = trimmed.slice(0, idx).trim();
      const val = trimmed.slice(idx + 1).trim().replace(/^['"]|['"]$/g, "");
      env[key] = val;
    }
  }
}

const uri = env.MONGODB_URI;
const dbName = env.MONGODB_DB || "campusEvents";

console.log("=== MongoDB Diagnostic Test ===");
console.log("Database Name:", dbName);
console.log("URI:", uri ? uri.replace(/:([^:@]+)@/, ":****@") : "MISSING");

if (!uri) {
  console.error("ERROR: MONGODB_URI is not set in .env.local");
  process.exit(1);
}

// 2. TCP Port Test to Atlas Shards
const targetHost = "ac-lolwzh4-shard-00-00.zgyy5ar.mongodb.net";
const targetPort = 27017;

console.log(`\nTesting TCP socket connection to ${targetHost}:${targetPort}...`);

const socket = new net.Socket();
socket.setTimeout(5000);

socket.on("connect", () => {
  console.log("✓ SUCCESS: TCP port 27017 is OPEN on your network!");
  socket.destroy();
  testMongoDriver();
});

socket.on("timeout", () => {
  console.error("✗ FAILED: Connection timed out. Port 27017 is BLOCKED by your current Wi-Fi / Network.");
  socket.destroy();
  printNetworkAdvice();
});

socket.on("error", (err) => {
  console.error("✗ FAILED: Socket error -", err.message);
  socket.destroy();
  printNetworkAdvice();
});

socket.connect(targetPort, targetHost);

function testMongoDriver() {
  console.log("\nTesting MongoDB Driver authentication and ping...");
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  client
    .connect()
    .then(async () => {
      console.log("✓ SUCCESS: Connected to MongoDB Atlas successfully!");
      const ping = await client.db(dbName).command({ ping: 1 });
      console.log("✓ Ping result:", ping);
      await client.close();
      console.log("\nYour database connection is working perfectly!");
      process.exit(0);
    })
    .catch((err) => {
      console.error("\n✗ Connection failed inside MongoDB Driver:");
      console.error("Error Code:", err.code);
      console.error("Error Message:", err.message);
      if (err.message.includes("bad auth") || err.message.includes("Authentication failed")) {
        console.error("\n-> DIAGNOSIS: Database username or password in .env.local is incorrect.");
        console.error("   Check Atlas -> Database Access -> Database Users.");
      } else {
        console.error("\n-> DIAGNOSIS: Atlas cluster might be Paused or reset by firewall.");
      }
      process.exit(1);
    });
}

function printNetworkAdvice() {
  console.log("\n==================================================");
  console.log("DIAGNOSIS: PORT 27017 IS BLOCKED BY YOUR WI-FI");
  console.log("==================================================");
  console.log("Your computer is on a network (like college / hostel Wi-Fi)");
  console.log("that blocks database port 27017.");
  console.log("\nHOW TO FIX IN 10 SECONDS:");
  console.log("1. Turn on your mobile phone's hotspot.");
  console.log("2. Connect your laptop to your mobile hotspot.");
  console.log("3. Run this script again: node scripts/test-mongo.cjs");
  console.log("==================================================");
  process.exit(1);
}
