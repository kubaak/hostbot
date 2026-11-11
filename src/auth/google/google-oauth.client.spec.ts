import { ConfigService } from '@nestjs/config';
import { GoogleOAuthClient } from './google-oauth.client';

const client = (values: Record<string, string>) =>
  new GoogleOAuthClient(new ConfigService(values));

describe('GoogleOAuthClient.isConfigured', () => {
  const full = {
    GOOGLE_CLIENT_ID: 'id',
    GOOGLE_CLIENT_SECRET: 'secret',
    GOOGLE_REDIRECT_URI: 'https://x.example/api/auth/google/callback',
  };

  it('is configured when all values are set', () => {
    expect(client(full).isConfigured()).toBe(true);
  });

  it.each(Object.keys(full))('treats a whitespace-only %s as unset', (key) => {
    expect(client({ ...full, [key]: '   ' }).isConfigured()).toBe(false);
  });

  it('is not configured with no values', () => {
    expect(client({}).isConfigured()).toBe(false);
  });
});
