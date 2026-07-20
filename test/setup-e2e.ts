// Set environment variables for e2e tests before any imports
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET =
  'test-jwt-secret-that-is-long-enough-for-testing-purposes';
process.env.JWT_EXPIRES_IN_SECONDS = '3600';
process.env.FRONTEND_ORIGIN = 'http://localhost:3000';
// Use credentials for MongoDB authentication (matches docker compose environment variables)
process.env.MONGODB_URI =
  'mongodb://root:local-development-password@localhost:27017/hostomat-test?authSource=admin';
