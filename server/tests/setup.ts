import { beforeAll, afterAll, beforeEach, vi } from "vitest";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";

process.env.BREVO_API_KEY = "test-brevo-api-key";
process.env.RAZORPAY_KEY_ID = "rzp_test_key";
process.env.RAZORPAY_KEY_SECRET = "test-razorpay-secret";
process.env.NODE_ENV = "test";
process.env.ACCESS_SECRET ||= "test_access_secret_key_123";
process.env.REFRESH_SECRET ||= "test_refresh_secret_key_456";
process.env.GEMINI_API_KEY ||= "test_dummy_key";

//* Mock email utilities so tests never trigger real SMTP requests
vi.mock("../src/utils/sendMail.ts", () => ({
  sendResetPasswordLink: vi.fn(),
  sendResetPasswordSuccess: vi.fn(),
}));

let mongoServer: MongoMemoryReplSet | undefined;

beforeAll(async () => {
  mongoServer = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  const uri = mongoServer.getUri();
  await mongoose.connect(uri);
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

beforeEach(async () => {
  //* Wipe all collections before each test for clean isolation
  const collections = mongoose.connection.collections;
  for (const key in collections) {
    await collections[key].deleteMany({});
  }
  vi.clearAllMocks();
});
