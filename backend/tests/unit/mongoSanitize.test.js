const { parseQuery, sanitizeRequest } = require('../../middleware/mongoSanitize');

describe('parseQuery', () => {
  it('drops operator and dotted keys and keeps the rest', () => {
    expect({ ...parseQuery('page=2&$where=1&a.b=x&limit=5') }).toEqual({ page: '2', limit: '5' });
  });

  it('keeps simple parsing: brackets are part of the key, never a nested object', () => {
    expect({ ...parseQuery('subject[$ne]=x') }).toEqual({ 'subject[$ne]': 'x' });
  });
});

describe('sanitizeRequest', () => {
  const run = (req) => {
    const next = jest.fn();
    sanitizeRequest(req, {}, next);
    expect(next).toHaveBeenCalledTimes(1);
    return req;
  };

  it('removes operators at any depth of the body', () => {
    const req = run({ body: { email: { $gt: '' }, answers: [{ q: 1, $where: 'x' }] }, headers: {} });
    expect(req.body).toEqual({ email: {}, answers: [{ q: 1 }] });
  });

  it('gives a request without a body an empty one', () => {
    expect(run({ headers: {} }).body).toEqual({});
  });

  it('removes operator keys from the headers', () => {
    expect(run({ headers: { host: 'api', $x: '1' } }).headers).toEqual({ host: 'api' });
  });
});
