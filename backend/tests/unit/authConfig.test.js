const { authCookieOptions } = require('../../utils/sendTokenResponse');
const { getAllowedOrigins } = require('../../config/allowedOrigins');

describe('authCookieOptions', () => {
  const saved = { ...process.env };
  afterEach(() => { process.env = { ...saved }; });

  it('uses a cross-site capable cookie in production', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.COOKIE_SAMESITE;
    expect(authCookieOptions()).toEqual({
      httpOnly: true, secure: true, sameSite: 'none', partitioned: true, path: '/',
    });
  });

  it('can be switched to lax when frontend and API share a site', () => {
    process.env.NODE_ENV = 'production';
    process.env.COOKIE_SAMESITE = 'lax';
    expect(authCookieOptions()).toEqual({ httpOnly: true, secure: true, sameSite: 'lax', path: '/' });
  });

  it('stays strict and non-secure for local development', () => {
    process.env.NODE_ENV = 'development';
    delete process.env.COOKIE_SAMESITE;
    expect(authCookieOptions()).toEqual({ httpOnly: true, secure: false, sameSite: 'strict', path: '/' });
  });
});

describe('getAllowedOrigins', () => {
  const saved = { ...process.env };
  afterEach(() => { process.env = { ...saved }; });

  it('accepts a comma-separated FRONTEND_URL and strips trailing slashes', () => {
    process.env.NODE_ENV = 'production';
    process.env.FRONTEND_URL = 'https://a.example/, https://b.example';
    const origins = getAllowedOrigins();
    expect(origins).toEqual(expect.arrayContaining(['https://a.example', 'https://b.example']));
  });

  it('does not allow localhost origins in production', () => {
    process.env.NODE_ENV = 'production';
    process.env.FRONTEND_URL = 'https://a.example';
    expect(getAllowedOrigins().some(o => o.includes('localhost') || o.includes('127.0.0.1'))).toBe(false);
  });

  it('allows the local dev server outside production', () => {
    process.env.NODE_ENV = 'development';
    expect(getAllowedOrigins()).toContain('http://localhost:5500');
  });
});
