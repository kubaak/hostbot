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
}

export function validateEnvironment(
  config: Record<string, unknown>,
): EnvironmentVariables {
  const validatedConfig = plainToInstance(
    EnvironmentVariables,
    {
      NODE_ENV: NodeEnvironment.Development,
      PORT: 3000,
      ...config,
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

  return validatedConfig;
}
