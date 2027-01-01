const request = require('supertest');
const app = require('../../server');
const payloads = require('../fixtures/authPayloads');
const { createTestUser } = require('../factories/userFactory');
const { getAuthCookie } = require('../helpers/authHelper');
const User = require('../../models/User');

describe('Auth Integration Tests', () => {
  describe('POST /api/auth/signup', () => {
    it('should register a new user successfully', async () => {
      const res = await request(app)
        .post('/api/auth/signup')
        .send(payloads.validUser);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toMatch(/Account created successfully/i);
      
      // Verify user in DB
      const user = await User.findOne({ email: payloads.validUser.email });
      expect(user).not.toBeNull();
      expect(user.isVerified).toBe(true); // Is verified by default right now
    });

    it('should fail with invalid email', async () => {
      const res = await request(app)
        .post('/api/auth/signup')
        .send(payloads.invalidEmailUser);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/valid email/i);
    });

    it('should fail if email already exists', async () => {
      // Create user first
      await createTestUser({ email: payloads.validUser.email });

      // Try to register again
      const res = await request(app)
        .post('/api/auth/signup')
        .send(payloads.validUser);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/already registered/i);
    });
  });

  describe('POST /api/auth/login', () => {
    it('should login successfully and return cookie', async () => {
      // Create verified user
      await createTestUser({ 
        email: payloads.loginPayload.email,
        password: payloads.loginPayload.password
      });

      const res = await request(app)
        .post('/api/auth/login')
        .send(payloads.loginPayload);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.token).toBeDefined();

      // Check HTTP-only cookie
      const cookies = res.headers['set-cookie'];
      expect(cookies).toBeDefined();
      expect(cookies.some(cookie => cookie.includes('token='))).toBe(true);
      expect(cookies.some(cookie => cookie.includes('HttpOnly'))).toBe(true);
    });

    it('should fail with incorrect password', async () => {
      await createTestUser({ 
        email: payloads.invalidLoginPayload.email, 
        password: 'correctPassword' 
      });

      const res = await request(app)
        .post('/api/auth/login')
        .send(payloads.invalidLoginPayload);

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toMatch(/credentials/i);
    });
  });

  describe('GET /api/auth/me', () => {
    it('should get current user profile with valid cookie', async () => {
      const email = 'profile@example.com';
      const password = 'Password123!';
      await createTestUser({ email, password });
      
      const cookie = await getAuthCookie(email, password);

      const res = await request(app)
        .get('/api/auth/me')
        .set('Cookie', cookie);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.user.email).toBe(email);
    });

    it('should block access without cookie', async () => {
      const res = await request(app)
        .get('/api/auth/me');

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });
  });

  describe('POST /api/auth/reset-password', () => {
    const email = 'reset@example.com';

    async function issueOtp() {
      const user = await createTestUser({ email, password: 'Password123!' });
      const otp = user.generateOTP();
      await user.save();
      return otp;
    }

    const wrongCode = (otp) => (otp === '000000' ? '111111' : '000000');

    it('resets the password with the right code', async () => {
      const otp = await issueOtp();
      const res = await request(app)
        .post('/api/auth/reset-password')
        .send({ email, otp, newPassword: 'newpass123' });

      expect(res.status).toBe(200);
      const login = await request(app).post('/api/auth/login').send({ email, password: 'newpass123' });
      expect(login.status).toBe(200);
    });

    it('burns the code after 5 wrong guesses, so the right code no longer works', async () => {
      const otp = await issueOtp();
      for (let i = 0; i < 5; i++) {
        const res = await request(app)
          .post('/api/auth/reset-password')
          .send({ email, otp: wrongCode(otp), newPassword: 'newpass123' });
        expect(res.status).toBe(400);
      }

      const res = await request(app)
        .post('/api/auth/reset-password')
        .send({ email, otp, newPassword: 'newpass123' });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/invalid or expired/i);
    });

    it('gives the same answer for an unknown email (no account enumeration)', async () => {
      const res = await request(app)
        .post('/api/auth/reset-password')
        .send({ email: 'nobody@example.com', otp: '123456', newPassword: 'newpass123' });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/invalid or expired/i);
    });

    it('rejects non-string fields with 400 instead of crashing', async () => {
      const res = await request(app)
        .post('/api/auth/reset-password')
        .send({ email, otp: 123456, newPassword: 'newpass123' });

      expect(res.status).toBe(400);
    });
  });

  describe('Input validation and CSRF origin check', () => {
    it('answers a request without a body with 400, not a crash', async () => {
      const res = await request(app).post('/api/auth/forgot-password');

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/email is required/i);
    });

    it('rejects a non-string login email with 400', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({ email: { $gt: '' }, password: 'x' });

      expect(res.status).toBe(400);
    });

    it('blocks state-changing requests from a foreign Origin', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .set('Origin', 'https://evil.example')
        .send(payloads.loginPayload);

      expect(res.status).toBe(403);
    });

    it('allows requests from the configured frontend origin', async () => {
      await createTestUser({
        email: payloads.loginPayload.email,
        password: payloads.loginPayload.password
      });

      const res = await request(app)
        .post('/api/auth/login')
        .set('Origin', 'http://localhost:5500')
        .send(payloads.loginPayload);

      expect(res.status).toBe(200);
    });

    it('logout clears the auth cookie', async () => {
      await createTestUser({ email: 'logout@example.com', password: 'Password123!' });
      const cookie = await getAuthCookie('logout@example.com', 'Password123!');

      const res = await request(app).post('/api/auth/logout').set('Cookie', cookie);

      expect(res.status).toBe(200);
      const setCookie = res.headers['set-cookie'].join(';');
      expect(setCookie).toMatch(/token=;/);
      expect(setCookie).toMatch(/Expires=Thu, 01 Jan 1970/);
    });
  });
});
