const originGuard = require('../../middleware/originGuard');

const allowed = ['https://app.example.com'];

function run(method, headers = {}) {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  const req = { method, get: (name) => lower[name.toLowerCase()] };
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  const next = jest.fn();
  originGuard(allowed)(req, res, next);
  return { res, next };
}

describe('originGuard', () => {
  it('lets safe methods through from any origin', () => {
    expect(run('GET', { Origin: 'https://evil.example' }).next).toHaveBeenCalled();
  });

  it('allows state-changing requests from an allowed origin', () => {
    expect(run('POST', { Origin: 'https://app.example.com' }).next).toHaveBeenCalled();
  });

  it('blocks state-changing requests from another origin', () => {
    const { res, next } = run('POST', { Origin: 'https://evil.example' });
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
  });

  it('blocks the opaque "null" origin', () => {
    expect(run('DELETE', { Origin: 'null' }).res.statusCode).toBe(403);
  });

  it('falls back to the Referer when Origin is missing', () => {
    expect(run('PUT', { Referer: 'https://app.example.com/index.html' }).next).toHaveBeenCalled();
    expect(run('PUT', { Referer: 'https://evil.example/x' }).res.statusCode).toBe(403);
  });

  it('allows requests with neither header (non-browser clients)', () => {
    expect(run('POST').next).toHaveBeenCalled();
  });
});
