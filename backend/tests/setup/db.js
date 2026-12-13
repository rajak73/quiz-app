const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

let mongoServer;

jest.setTimeout(30000); // 30 seconds to allow for MongoMemoryServer download on first run

// Mock the email sender to avoid connection errors during testing
jest.mock('../../utils/sendEmail.js', () => ({
  sendVerificationEmail: jest.fn().mockResolvedValue(true),
  sendPasswordResetEmail: jest.fn().mockResolvedValue(true),
  sendWelcomeEmail: jest.fn().mockResolvedValue(true)
}));

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  const mongoUri = mongoServer.getUri();
  
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  
  // The mongodb 7 driver loads its `os` adapter with a dynamic import(), which Jest's CommonJS
  // sandbox rejects (no --experimental-vm-modules). The driver swallows that error and sends an
  // empty client-metadata handshake, which a real mongod refuses, so the connect never succeeds.
  // Handing the driver Node's os module directly avoids the dynamic import (tests only; plain
  // Node in production loads it fine).
  await mongoose.connect(mongoUri, { runtimeAdapters: { os: require('os') } });
});

afterAll(async () => {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (mongoServer) {
    await mongoServer.stop();
  }
});

afterEach(async () => {
  if (mongoose.connection.readyState === 1) {
    const collections = mongoose.connection.collections;
    for (const key in collections) {
      const collection = collections[key];
      await collection.deleteMany();
    }
  }
});
