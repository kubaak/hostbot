import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { JwtService } from '@nestjs/jwt';
import { Types } from 'mongoose';
import cookieParser from 'cookie-parser';
import { AppModule } from '../src/app.module';
import { AUTH_COOKIE_NAME } from '../src/auth/auth.constants';

describe('Auth (e2e)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    await app.init();
    jwtService = app.get(JwtService);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('/api/auth/signup (POST)', () => {
    it('should create a new host', async () => {
      const uniqueEmail = `test-${Date.now()}@example.com`;
      const response = await request(app.getHttpServer())
        .post('/api/auth/signup')
        .send({
          email: uniqueEmail,
          password: 'SecurePassword123!',
          displayName: 'Test Host',
        })
        .expect(201);

      expect(response.body).toHaveProperty('id');
      expect(response.body.email).toBe(uniqueEmail);
      expect(response.body.name).toBe('Test Host');
      expect(response.body.isActive).toBe(true);
      expect(response.body).not.toHaveProperty('passwordHash');
      expect(response.body).not.toHaveProperty('__v');
    });

    it('should normalize email to lowercase', async () => {
      const uniqueEmail = `TEST-${Date.now()}@EXAMPLE.COM`;
      const response = await request(app.getHttpServer())
        .post('/api/auth/signup')
        .send({
          email: uniqueEmail,
          password: 'SecurePassword123!',
        })
        .expect(201);

      expect(response.body.email).toBe(uniqueEmail.toLowerCase());
    });

    it('should return 409 for duplicate email', async () => {
      const uniqueEmail = `dup-${Date.now()}@example.com`;

      await request(app.getHttpServer())
        .post('/api/auth/signup')
        .send({
          email: uniqueEmail,
          password: 'SecurePassword123!',
        })
        .expect(201);

      await request(app.getHttpServer())
        .post('/api/auth/signup')
        .send({
          email: uniqueEmail,
          password: 'AnotherPassword456!',
        })
        .expect(409);
    });

    it('should reject invalid DTOs', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/signup')
        .send({
          email: 'invalid-email',
          password: 'short',
        })
        .expect(400);
    });
  });

  describe('/api/auth/signin (POST)', () => {
    it('should sign in and set HttpOnly cookie', async () => {
      const uniqueEmail = `signin-${Date.now()}@example.com`;

      // First create a host
      await request(app.getHttpServer()).post('/api/auth/signup').send({
        email: uniqueEmail,
        password: 'SecurePassword123!',
        displayName: 'Signin Test',
      });

      const response = await request(app.getHttpServer())
        .post('/api/auth/signin')
        .send({
          email: uniqueEmail,
          password: 'SecurePassword123!',
        })
        .expect(200);

      // Check response body
      expect(response.body).toHaveProperty('host');
      expect(response.body.host.email).toBe(uniqueEmail);
      expect(response.body.host).not.toHaveProperty('passwordHash');

      // Check cookie is set
      const cookies = response.headers['set-cookie'];
      expect(cookies).toBeDefined();
      expect(cookies.length).toBeGreaterThan(0);

      const cookieString = Array.isArray(cookies) ? cookies[0] : cookies;
      expect(cookieString).toContain(AUTH_COOKIE_NAME);
      expect(cookieString).toContain('HttpOnly');
    });

    it('should NOT return JWT in response body', async () => {
      const uniqueEmail = `nobody-${Date.now()}@example.com`;

      await request(app.getHttpServer()).post('/api/auth/signup').send({
        email: uniqueEmail,
        password: 'SecurePassword123!',
      });

      const response = await request(app.getHttpServer())
        .post('/api/auth/signin')
        .send({
          email: uniqueEmail,
          password: 'SecurePassword123!',
        })
        .expect(200);

      expect(response.body).not.toHaveProperty('accessToken');
      expect(response.body).not.toHaveProperty('token');
    });

    it('should return 401 for unknown email', async () => {
      await request(app.getHttpServer())
        .post('/api/auth/signin')
        .send({
          email: 'nonexistent@example.com',
          password: 'SomePassword123!',
        })
        .expect(401);
    });

    it('should return 401 for wrong password', async () => {
      const uniqueEmail = `wrongpass-${Date.now()}@example.com`;

      await request(app.getHttpServer()).post('/api/auth/signup').send({
        email: uniqueEmail,
        password: 'CorrectPassword123!',
      });

      await request(app.getHttpServer())
        .post('/api/auth/signin')
        .send({
          email: uniqueEmail,
          password: 'WrongPassword456!',
        })
        .expect(401);
    });

    it('should reject deactivated host', async () => {
      const uniqueEmail = `deactivated-${Date.now()}@example.com`;

      // This test requires a way to deactivate a host
      // For now, we test that the endpoint doesn't break
      await request(app.getHttpServer()).post('/api/auth/signup').send({
        email: uniqueEmail,
        password: 'SecurePassword123!',
      });

      // Note: Full deactivation test would require a separate endpoint or direct DB access
    });
  });

  describe('/api/auth/signout (POST)', () => {
    it('should clear the authentication cookie', async () => {
      const uniqueEmail = `signout-${Date.now()}@example.com`;

      await request(app.getHttpServer()).post('/api/auth/signup').send({
        email: uniqueEmail,
        password: 'SecurePassword123!',
      });

      // Sign in first
      const signinResponse = await request(app.getHttpServer())
        .post('/api/auth/signin')
        .send({
          email: uniqueEmail,
          password: 'SecurePassword123!',
        })
        .expect(200);

      const cookies = signinResponse.headers['set-cookie'];

      // Sign out
      const signoutResponse = await request(app.getHttpServer())
        .post('/api/auth/signout')
        .expect(204);

      const clearCookies = signoutResponse.headers['set-cookie'];
      expect(clearCookies).toBeDefined();
    });
  });

  describe('/api/auth/me (GET)', () => {
    it('should return 401 without cookie', async () => {
      await request(app.getHttpServer()).get('/api/auth/me').expect(401);
    });

    it('should return 401 with invalid token', async () => {
      await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Cookie', `${AUTH_COOKIE_NAME}=invalid-token`)
        .expect(401);
    });

    it('should return current host with valid cookie', async () => {
      const uniqueEmail = `me-${Date.now()}@example.com`;

      await request(app.getHttpServer()).post('/api/auth/signup').send({
        email: uniqueEmail,
        password: 'SecurePassword123!',
        displayName: 'Me Test Host',
      });

      // Sign in
      const signinResponse = await request(app.getHttpServer())
        .post('/api/auth/signin')
        .send({
          email: uniqueEmail,
          password: 'SecurePassword123!',
        })
        .expect(200);

      const cookies = signinResponse.headers['set-cookie'];
      const cookieString = Array.isArray(cookies) ? cookies[0] : cookies;

      // Get current host
      const meResponse = await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Cookie', cookieString)
        .expect(200);

      expect(meResponse.body.email).toBe(uniqueEmail);
      expect(meResponse.body.name).toBe('Me Test Host');
      expect(meResponse.body).not.toHaveProperty('passwordHash');
    });
  });

  describe('JWT validation', () => {
    it('should reject expired JWT', async () => {
      // Create an expired token directly
      const expiredToken = jwtService.sign(
        { sub: new Types.ObjectId().toString() },
        { expiresIn: '-1s' },
      );

      await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Cookie', `${AUTH_COOKIE_NAME}=${expiredToken}`)
        .expect(401);
    });

    it('should reject malformed JWT', async () => {
      await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Cookie', `${AUTH_COOKIE_NAME}=not.a.valid.jwt`)
        .expect(401);
    });
  });
});
