import { plainToInstance } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  Min,
  MinLength,
  validateSync,
} from 'class-validator';

enum NodeEnvironment {
  Development = 'development',
  Test = 'test',
  Production = 'production',
}

export class EnvironmentVariables {
  @IsEnum(NodeEnvironment)
  NODE_ENV!: NodeEnvironment;

  @IsInt()
  @Min(1)
  @Max(65_535)
  PORT!: number;

  @IsString()
  @Matches(/^mongodb(\+srv)?:\/\//, {
    message: 'MONGODB_URI must be a valid MongoDB connection string',
  })
  MONGODB_URI!: string;

  @IsOptional()
  @IsString()
  @IsUrl(
    {
      protocols: ['https', 'http'],
      require_protocol: true,
      require_tld: false,
    },
    {
      message: 'PUBLIC_WEB_URL must be a valid HTTP or HTTPS URL',
    },
  )
  PUBLIC_WEB_URL?: string;

  @IsString()
  @MinLength(32)
  JWT_SECRET!: string;

  @IsInt()
  @Min(300)
  @Max(86400)
  JWT_EXPIRES_IN_SECONDS!: number;

  @IsUrl({ require_tld: false })
  FRONTEND_ORIGIN!: string;

  /**
   * Number of reverse proxies in front of the API. Rate limiting keys on the
   * client IP, so behind a proxy this must be set or all clients share one limit.
   */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10)
  TRUST_PROXY_HOPS?: number;

  /**
   * Google sign-in. All three are required together or not at all. The redirect
   * URI must be on the SPA origin and route to /api/auth/google/callback so the
   * session cookie lands on the SPA origin.
   */
  @IsOptional()
  @IsString()
  GOOGLE_CLIENT_ID?: string;

  @IsOptional()
  @IsString()
  GOOGLE_CLIENT_SECRET?: string;

  @IsOptional()
  @IsUrl(
    {
      protocols: ['https', 'http'],
      require_protocol: true,
      require_tld: false,
    },
    { message: 'GOOGLE_REDIRECT_URI must be a valid HTTP or HTTPS URL' },
  )
  GOOGLE_REDIRECT_URI?: string;

  /**
   * Email through Resend. Both are required together or not at all; without
   * them no email is sent. EMAIL_FROM must be on a domain verified in Resend.
   */
  @IsOptional()
  @IsString()
  RESEND_API_KEY?: string;

  @IsOptional()
  @IsString()
  EMAIL_FROM?: string;
}

const GOOGLE_CALLBACK_PATH = '/api/auth/google/callback';

const GOOGLE_KEYS = [
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'GOOGLE_REDIRECT_URI',
] as const;

const EMAIL_KEYS = ['RESEND_API_KEY', 'EMAIL_FROM'] as const;

export function validateEnvironment(
  config: Record<string, unknown>,
): EnvironmentVariables {
  // Blank values (e.g. from compose files) count as unset.
  const normalizedConfig: Record<string, unknown> = { ...config };
  for (const key of [...GOOGLE_KEYS, ...EMAIL_KEYS]) {
    const value = normalizedConfig[key];
    if (typeof value === 'string' && value.trim() === '') {
      delete normalizedConfig[key];
    }
  }

  const validatedConfig = plainToInstance(
    EnvironmentVariables,
    {
      NODE_ENV: NodeEnvironment.Development,
      PORT: 3000,
      ...normalizedConfig,
    },
    {
      enableImplicitConversion: true,
    },
  );

  const errors = validateSync(validatedConfig, {
    skipMissingProperties: false,
  });

  if (errors.length > 0) {
    throw new Error(errors.toString());
  }

  const googleKeysSet = GOOGLE_KEYS.filter(
    (key) => validatedConfig[key] !== undefined,
  );

  if (googleKeysSet.length > 0 && googleKeysSet.length < GOOGLE_KEYS.length) {
    throw new Error(
      `Google sign-in requires all of ${GOOGLE_KEYS.join(', ')} or none of them`,
    );
  }

  const emailKeysSet = EMAIL_KEYS.filter(
    (key) => validatedConfig[key] !== undefined,
  );

  if (emailKeysSet.length > 0 && emailKeysSet.length < EMAIL_KEYS.length) {
    throw new Error(
      `Email requires all of ${EMAIL_KEYS.join(', ')} or none of them`,
    );
  }

  if (emailKeysSet.length > 0 && validatedConfig.PUBLIC_WEB_URL === undefined) {
    throw new Error(
      'PUBLIC_WEB_URL is required when email is configured, for the links in emails',
    );
  }

  if (validatedConfig.GOOGLE_REDIRECT_URI !== undefined) {
    const redirectUri = new URL(validatedConfig.GOOGLE_REDIRECT_URI);

    if (redirectUri.pathname !== GOOGLE_CALLBACK_PATH) {
      throw new Error(
        `GOOGLE_REDIRECT_URI path must be ${GOOGLE_CALLBACK_PATH}`,
      );
    }

    if (
      validatedConfig.NODE_ENV === NodeEnvironment.Production &&
      redirectUri.protocol !== 'https:'
    ) {
      throw new Error('GOOGLE_REDIRECT_URI must use https in production');
    }
  }

  return validatedConfig;
}
