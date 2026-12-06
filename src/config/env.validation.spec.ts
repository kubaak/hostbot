import 'reflect-metadata';
import { validateEnvironment } from './env.validation';

const base = {
  NODE_ENV: 'test',
  PORT: '3000',
  MONGODB_URI: 'mongodb://localhost:27017/x',
  JWT_SECRET: 'a'.repeat(32),
  JWT_EXPIRES_IN_SECONDS: '3600',
  FRONTEND_ORIGIN: 'http://localhost:5173',
};

const google = {
  GOOGLE_CLIENT_ID: 'id',
  GOOGLE_CLIENT_SECRET: 'secret',
  GOOGLE_REDIRECT_URI: 'http://localhost:5173/api/auth/google/callback',
};

describe('validateEnvironment Google settings', () => {
  it('accepts none of them', () => {
    expect(() => validateEnvironment(base)).not.toThrow();
  });

  it('treats blank values as unset', () => {
    expect(() =>
      validateEnvironment({
        ...base,
        GOOGLE_CLIENT_ID: '',
        GOOGLE_CLIENT_SECRET: ' ',
        GOOGLE_REDIRECT_URI: '',
      }),
    ).not.toThrow();
  });

  it('accepts all of them', () => {
    expect(validateEnvironment({ ...base, ...google }).GOOGLE_CLIENT_ID).toBe(
      'id',
    );
  });

  it.each(Object.keys(google))('rejects when only %s is missing', (key) => {
    const partial: Record<string, string> = { ...google };
    delete partial[key];

    expect(() => validateEnvironment({ ...base, ...partial })).toThrow(
      /all of/,
    );
  });

  it('rejects a non-http redirect URI', () => {
    expect(() =>
      validateEnvironment({
        ...base,
        ...google,
        GOOGLE_REDIRECT_URI: 'ftp://localhost/cb',
      }),
    ).toThrow(/GOOGLE_REDIRECT_URI/);
  });

  it('rejects a redirect URI with the wrong path', () => {
    expect(() =>
      validateEnvironment({
        ...base,
        ...google,
        GOOGLE_REDIRECT_URI: 'http://localhost:5173/callback',
      }),
    ).toThrow(/path must be/);
  });

  it('requires https for the redirect URI in production', () => {
    const production = { ...base, NODE_ENV: 'production' };

    expect(() => validateEnvironment({ ...production, ...google })).toThrow(
      /https in production/,
    );
    expect(() =>
      validateEnvironment({
        ...production,
        ...google,
        GOOGLE_REDIRECT_URI: 'https://app.example.com/api/auth/google/callback',
      }),
    ).not.toThrow();
  });
});

const email = {
  RESEND_API_KEY: 're_test_key',
  EMAIL_FROM: 'Hostomat <notifications@example.com>',
};

describe('validateEnvironment email settings', () => {
  it('treats blank values as unset', () => {
    expect(() =>
      validateEnvironment({ ...base, RESEND_API_KEY: ' ', EMAIL_FROM: '' }),
    ).not.toThrow();
  });

  it.each(Object.keys(email))('rejects when only %s is missing', (key) => {
    const partial: Record<string, string> = {
      ...email,
      PUBLIC_WEB_URL: 'https://app.example.com',
    };
    delete partial[key];

    expect(() => validateEnvironment({ ...base, ...partial })).toThrow(
      /all of/,
    );
  });

  it('accepts both of them with PUBLIC_WEB_URL', () => {
    expect(() =>
      validateEnvironment({
        ...base,
        ...email,
        PUBLIC_WEB_URL: 'https://app.example.com',
      }),
    ).not.toThrow();
  });

  it('requires PUBLIC_WEB_URL when they are set', () => {
    expect(() => validateEnvironment({ ...base, ...email })).toThrow(
      /PUBLIC_WEB_URL/,
    );
  });
});
