// Route + controller checks for the public test API with the Test model mocked, so they run
// without a database. The DB-backed versions are in tests/integration/publicTests.test.js.
process.env.MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/unit-placeholder';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'unit-test-secret';
process.env.FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5500';

jest.mock('../../models/Test', () => ({
  find: jest.fn(),
  findOne: jest.fn(),
  countDocuments: jest.fn()
}));

const request = require('supertest');
const app = require('../../server');
const Test = require('../../models/Test');
const { _effectiveStatus } = require('../../controllers/publicTestController');

const chain = (result, calls) => {
  const q = {};
  for (const m of ['select', 'sort', 'skip', 'limit', 'populate']) {
    q[m] = jest.fn((arg) => { calls.push([m, arg]); return q; });
  }
  q.lean = jest.fn(() => Promise.resolve(result));
  return q;
};

const ID = '64b000000000000000000001';
const questions = [
  { _id: 'a', question: 'What is 2 + 2?', options: ['3', '4'], correctAnswer: 1, explanation: 'Basic addition' },
  { _id: 'b', question: 'What is 5 * 5?', options: ['10', '25'], correctAnswer: 1 }
];
const doc = (overrides = {}) => ({
  _id: ID, title: 'Maths', description: 'Easy', subject: 'Math', duration: 15, status: 'waiting',
  createdAt: new Date('2026-12-01'), questions, participants: [{ _id: 'p1' }], ...overrides
});

describe('effectiveStatus', () => {
  it('reports an active test past its end time as completed', () => {
    const now = new Date('2026-12-14T00:00:00Z');
    expect(_effectiveStatus({ status: 'active', endTime: new Date('2026-12-13T00:00:00Z') }, now)).toBe('completed');
    expect(_effectiveStatus({ status: 'active', endTime: new Date('2026-12-15T00:00:00Z') }, now)).toBe('active');
    expect(_effectiveStatus({ status: 'waiting' }, now)).toBe('waiting');
  });
});

describe('GET /api/public/tests (mocked model)', () => {
  it('needs no login, filters to public tests and hides content', async () => {
    const calls = [];
    Test.find.mockReturnValue(chain([doc()], calls));
    Test.countDocuments.mockResolvedValue(1);

    const res = await request(app).get('/api/public/tests?page=2&limit=500');

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=60');
    const filter = Test.find.mock.calls[0][0];
    expect(filter).toMatchObject({ type: 'public', isActive: true, status: { $in: ['waiting', 'active', 'completed'] } });
    expect(filter['questions.0']).toEqual({ $exists: true });
    expect(calls).toContainEqual(['limit', 50]);
    expect(calls).toContainEqual(['skip', 50]);
    expect(res.body.pagination).toEqual({ page: 2, limit: 50, total: 1, totalPages: 1 });
    expect(res.body.tests).toEqual([{
      id: ID, title: 'Maths', description: 'Easy', subject: 'Math', questionCount: 2, duration: 15,
      participantCount: 1, status: 'waiting', createdAt: '2026-12-01T00:00:00.000Z'
    }]);
  });

  it('returns 500 without details when the database fails', async () => {
    Test.find.mockImplementation(() => { throw new Error('db down'); });
    Test.countDocuments.mockResolvedValue(0);
    const res = await request(app).get('/api/public/tests');
    expect(res.status).toBe(500);
    expect(res.body).toEqual({ success: false, message: 'Failed to fetch public tests' });
  });
});

describe('GET /api/public/tests/:id (mocked model)', () => {
  it('hides answers while a test is running', async () => {
    Test.findOne.mockReturnValue(chain(doc({ status: 'active', endTime: new Date(Date.now() + 60000) }), []));
    const res = await request(app).get(`/api/public/tests/${ID}`);
    expect(res.status).toBe(200);
    expect(Test.findOne.mock.calls[0][0]).toMatchObject({ _id: ID, type: 'public', isActive: true });
    expect(res.body.test.answersAvailable).toBe(false);
    expect(res.body.test.questions).toEqual([
      { question: 'What is 2 + 2?', options: ['3', '4'] },
      { question: 'What is 5 * 5?', options: ['10', '25'] }
    ]);
    expect(res.body.test).not.toHaveProperty('participants');
    expect(res.body.test).not.toHaveProperty('creator');
  });

  it('shows answers once the time is up', async () => {
    Test.findOne.mockReturnValue(chain(doc({ status: 'active', endTime: new Date(Date.now() - 60000) }), []));
    const res = await request(app).get(`/api/public/tests/${ID}`);
    expect(res.body.test.status).toBe('completed');
    expect(res.body.test.answersAvailable).toBe(true);
    expect(res.body.test.questions[0]).toEqual({ question: 'What is 2 + 2?', options: ['3', '4'], correctAnswer: 1, explanation: 'Basic addition' });
    expect(res.body.test.questions[1]).not.toHaveProperty('explanation');
  });

  it('returns 404 for a malformed id without querying, and for a missing or empty test', async () => {
    let res = await request(app).get('/api/public/tests/not-an-id');
    expect(res.status).toBe(404);
    expect(Test.findOne).not.toHaveBeenCalled();

    Test.findOne.mockReturnValue(chain(null, []));
    res = await request(app).get(`/api/public/tests/${ID}`);
    expect(res.status).toBe(404);

    Test.findOne.mockReturnValue(chain(doc({ questions: [] }), []));
    res = await request(app).get(`/api/public/tests/${ID}`);
    expect(res.status).toBe(404);
  });

  it('does not touch the logged-in test routes', async () => {
    const res = await request(app).get('/api/tests/public');
    expect(res.status).toBe(401);
  });
});
