const request = require('supertest');
const app = require('../../server');
const payloads = require('../fixtures/quizPayloads');
const { createTestUser } = require('../factories/userFactory');
const Test = require('../../models/Test');

describe('Public test pages API (no login)', () => {
  let creator;

  const makeTest = (overrides = {}) =>
    Test.create({ ...payloads.validQuiz, creator: creator._id, ...overrides });

  beforeEach(async () => {
    creator = await createTestUser({ email: 'public-creator@quiz.com', password: 'Password123!' });
  });

  describe('GET /api/public/tests', () => {
    it('lists only active public tests, without a login', async () => {
      await makeTest({ title: 'Open quiz' });
      await makeTest({ title: 'Group quiz', type: 'groupwise', maxParticipants: 5 });
      await makeTest({ title: 'Personal quiz', type: 'personal' });
      await makeTest({ title: 'Hidden quiz', isActive: false });
      await makeTest({ title: 'Draft quiz', status: 'draft' });

      const res = await request(app).get('/api/public/tests');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.tests.map(t => t.title)).toEqual(['Open quiz']);
      const [test] = res.body.tests;
      expect(test.questionCount).toBe(2);
      expect(test).not.toHaveProperty('creator');
      expect(test).not.toHaveProperty('questions');
      expect(res.body.pagination.total).toBe(1);
    });

    it('caps the page size at 50', async () => {
      const res = await request(app).get('/api/public/tests?limit=500');
      expect(res.status).toBe(200);
      expect(res.body.pagination.limit).toBe(50);
    });
  });

  describe('GET /api/public/tests/:id', () => {
    it('shows the questions of a running test but not its answers', async () => {
      const test = await makeTest({ status: 'waiting' });

      const res = await request(app).get(`/api/public/tests/${test._id}`);

      expect(res.status).toBe(200);
      expect(res.body.test.answersAvailable).toBe(false);
      expect(res.body.test.questions).toHaveLength(2);
      for (const q of res.body.test.questions) {
        expect(q.options).toHaveLength(4);
        expect(q).not.toHaveProperty('correctAnswer');
        expect(q).not.toHaveProperty('explanation');
      }
      expect(res.body.test).not.toHaveProperty('participants');
      expect(res.body.test).not.toHaveProperty('creator');
    });

    it('includes answers and explanations once the test is completed', async () => {
      const test = await makeTest({ status: 'completed' });

      const res = await request(app).get(`/api/public/tests/${test._id}`);

      expect(res.status).toBe(200);
      expect(res.body.test.answersAvailable).toBe(true);
      expect(res.body.test.questions[1].correctAnswer).toBe(2);
      expect(res.body.test.questions[1].explanation).toBe('Basic multiplication');
    });

    it('treats an active test whose time is up as completed, without saving', async () => {
      const past = new Date(Date.now() - 60 * 1000);
      const test = await makeTest({ status: 'active', startTime: new Date(Date.now() - 3600 * 1000), endTime: past });

      const res = await request(app).get(`/api/public/tests/${test._id}`);

      expect(res.status).toBe(200);
      expect(res.body.test.status).toBe('completed');
      expect(res.body.test.answersAvailable).toBe(true);
      const stored = await Test.findById(test._id);
      expect(stored.status).toBe('active');
    });

    it('returns 404 for groupwise, personal, inactive, draft, unknown and malformed ids', async () => {
      const group = await makeTest({ type: 'groupwise', maxParticipants: 5 });
      const personal = await makeTest({ type: 'personal' });
      const inactive = await makeTest({ isActive: false });
      const draft = await makeTest({ status: 'draft' });

      for (const id of [group._id, personal._id, inactive._id, draft._id, '64b000000000000000000000', 'not-an-id']) {
        const res = await request(app).get(`/api/public/tests/${id}`);
        expect(res.status).toBe(404);
        expect(res.body.success).toBe(false);
      }
    });
  });
});
