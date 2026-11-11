//todo implement typed, feature-scoped configuration
export const ConfigKey = {
  NodeEnvironment: 'NODE_ENV',
  Port: 'PORT',
  JWT_SECRET: 'JWT_SECRET',
  JwtExpiresInSeconds: 'JWT_EXPIRES_IN_SECONDS',
  TrustProxyHops: 'TRUST_PROXY_HOPS',
} as const;
