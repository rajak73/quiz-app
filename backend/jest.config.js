// Two Jest projects:
//   unit        - pure logic, no database (fast, runs anywhere)
//   integration - full HTTP tests against an in-memory MongoDB (mongodb-memory-server)
const shared = {
  testEnvironment: 'node',
  clearMocks: true,
  resetMocks: true,
  restoreMocks: true,
};

module.exports = {
  verbose: true,
  forceExit: true,
  projects: [
    {
      ...shared,
      displayName: 'unit',
      testMatch: ['<rootDir>/tests/unit/**/*.test.js'],
    },
    {
      ...shared,
      displayName: 'integration',
      setupFilesAfterEnv: ['<rootDir>/tests/setup/db.js'],
      testMatch: ['<rootDir>/tests/integration/**/*.test.js'],
    },
  ],
};
