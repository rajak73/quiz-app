const request = require('supertest');
const app = require('../../server');
const payloads = require('../fixtures/quizPayloads');
const { createTestUser } = require('../factories/userFactory');
const { getAuthCookie } = require('../helpers/authHelper');
const Test = require('../../models/Test');
const User = require('../../models/User');

describe('Quiz Integration Tests', () => {
  let creatorCookie;
  let participantCookie;
  let creator;
  let participant;

  beforeEach(async () => {
    // Setup users fresh for each test due to DB clear
    creator = await createTestUser({ email: 'creator@quiz.com', password: 'Password123!' });
    participant = await createTestUser({ email: 'participant@quiz.com', password: 'Password123!' });
    
    creatorCookie = await getAuthCookie('creator@quiz.com', 'Password123!');
    participantCookie = await getAuthCookie('participant@quiz.com', 'Password123!');
  });

  describe('Quiz Creation & Update (T-11)', () => {
    it('should create a valid quiz', async () => {
      const res = await request(app)
        .post('/api/tests')
        .set('Cookie', creatorCookie)
        .send(payloads.validGroupwiseQuiz);
        
      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.test.title).toBe(payloads.validGroupwiseQuiz.title);
      expect(res.body.test.secretCode).toBeDefined();
    });

    it('should block unauthenticated creation', async () => {
      const res = await request(app)
        .post('/api/tests')
        .send(payloads.validGroupwiseQuiz);
      expect(res.status).toBe(401);
    });

    it('should reject invalid quiz creation', async () => {
      const res = await request(app)
        .post('/api/tests')
        .set('Cookie', creatorCookie)
        .send(payloads.invalidQuiz);
      expect(res.status).toBe(400);
    });

    it('should allow creator to update quiz', async () => {
      let createRes = await request(app).post('/api/tests').set('Cookie', creatorCookie).send(payloads.validQuiz);
      let testId = createRes.body.test.id;

      const res = await request(app)
        .put(`/api/tests/${testId}`)
        .set('Cookie', creatorCookie)
        .send({ title: 'Updated Title', duration: 45 });
        
      expect(res.status).toBe(200);
      expect(res.body.test.title).toBe('Updated Title');
      expect(res.body.test.duration).toBe(45);
    });

    it('should prevent non-creator from updating quiz', async () => {
      let createRes = await request(app).post('/api/tests').set('Cookie', creatorCookie).send(payloads.validQuiz);
      let testId = createRes.body.test.id;

      const res = await request(app)
        .put(`/api/tests/${testId}`)
        .set('Cookie', participantCookie)
        .send({ title: 'Hacked Title' });
        
      expect(res.status).toBe(403);
    });
  });

  describe('Quiz Retrieval & Interactions (T-11)', () => {
    let publicTestId;
    let groupTestId;
    let groupSecretCode;

    beforeEach(async () => {
      // Create quizzes fresh for each interaction test
      let res1 = await request(app).post('/api/tests').set('Cookie', creatorCookie).send(payloads.validQuiz);
      publicTestId = res1.body.test.id;

      let res2 = await request(app).post('/api/tests').set('Cookie', creatorCookie).send(payloads.validGroupwiseQuiz);
      groupTestId = res2.body.test.id;
      groupSecretCode = res2.body.test.secretCode;
    });

    it('should list public tests', async () => {
      const res = await request(app)
        .get('/api/tests/public')
        .set('Cookie', participantCookie);
        
      expect(res.status).toBe(200);
      expect(res.body.tests.length).toBeGreaterThan(0);
      expect(res.body.tests[0].questions).toBeUndefined(); // public route omits questions entirely
    });

    it('should list my tests with their participant counts and no questions', async () => {
      await request(app).post(`/api/tests/${groupTestId}/join`).set('Cookie', participantCookie).send({ secretCode: groupSecretCode });

      const res = await request(app).get('/api/tests/my').set('Cookie', creatorCookie);
      expect(res.status).toBe(200);
      expect(res.body.pagination.total).toBe(2);

      const group = res.body.tests.find((t) => t.id === groupTestId);
      const { title, type, maxParticipants, duration, subject } = await Test.findById(groupTestId);
      expect(group).toMatchObject({ title, type, maxParticipants, duration, subject, status: 'waiting', participantCount: 1 });
      expect(group.secretCode).toBe(groupSecretCode);
      expect(group.createdAt).toBeDefined();
      expect(group.questions).toBeUndefined();
      expect(res.body.tests.find((t) => t.id === publicTestId).participantCount).toBe(0);
    });

    it('should list joined tests with the creator and my own score', async () => {
      await request(app).post(`/api/tests/${groupTestId}/join`).set('Cookie', participantCookie).send({ secretCode: groupSecretCode });
      await Test.updateOne({ _id: groupTestId }, { $set: { 'participants.0.score': 7 } });

      const res = await request(app).get('/api/tests/joined').set('Cookie', participantCookie);
      expect(res.status).toBe(200);
      expect(res.body.tests).toHaveLength(1);
      expect(res.body.tests[0]).toMatchObject({
        id: groupTestId, type: 'groupwise', creator: creator.name, participantCount: 1, status: 'waiting', myScore: 7
      });

      const mine = await request(app).get('/api/tests/joined').set('Cookie', creatorCookie);
      expect(mine.body.tests).toHaveLength(0);
    });

    it('should list public tests with the fields the page shows', async () => {
      const res = await request(app).get('/api/tests/public').set('Cookie', participantCookie);
      const { title, description, duration, subject } = await Test.findById(publicTestId);
      const shown = res.body.tests.find((t) => t.id === publicTestId);
      expect(shown).toMatchObject({ title, description, duration, subject, creator: creator.name, participantCount: 0, status: 'waiting' });
      expect(shown.createdAt).toBeDefined();
    });

    it.each([
      ['post', 'start', 'Only creator can start the test'],
      ['post', 'end', 'Only creator can end the test'],
      ['get', 'analytics', 'Only the creator can view analytics'],
      ['post', 'duplicate', 'Only creator can duplicate the test']
    ])('should answer %s %s with 403 for others and 404 for a missing test', async (method, action, message) => {
      const other = await request(app)[method](`/api/tests/${publicTestId}/${action}`).set('Cookie', participantCookie);
      expect(other.status).toBe(403);
      expect(other.body).toEqual({ success: false, message });

      const gone = await request(app)[method](`/api/tests/507f1f77bcf86cd799439011/${action}`).set('Cookie', creatorCookie);
      expect(gone.status).toBe(404);
      expect(gone.body).toEqual({ success: false, message: 'Test not found' });
    });

    it('should join groupwise quiz with valid secret code', async () => {
      const res = await request(app)
        .post(`/api/tests/${groupTestId}/join`)
        .set('Cookie', participantCookie)
        .send({ secretCode: groupSecretCode });
        
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it('should reject join with invalid secret code', async () => {
      const res = await request(app)
        .post(`/api/tests/${groupTestId}/join`)
        .set('Cookie', participantCookie)
        .send({ secretCode: 'WRONG' });
        
      expect(res.status).toBe(400);
    });

    it('should retrieve test details hiding correct answers for participants', async () => {
      // Participant joins
      await request(app).post(`/api/tests/${groupTestId}/join`).set('Cookie', participantCookie).send({ secretCode: groupSecretCode });
      
      const res = await request(app)
        .get(`/api/tests/${groupTestId}`)
        .set('Cookie', participantCookie);
        
      expect(res.status).toBe(200);
      const q = res.body.test.questions[0];
      expect(q.question).toBeDefined();
      expect(q.correctAnswer).toBeUndefined(); 
    });

    it('should allow creator to start test', async () => {
      const res = await request(app)
        .post(`/api/tests/${groupTestId}/start`)
        .set('Cookie', creatorCookie);
        
      expect(res.status).toBe(200);
      
      const dbTest = await Test.findById(groupTestId);
      expect(dbTest.status).toBe('active');
    });

    it('should allow participant to submit answers', async () => {
      // Setup: Join -> Start
      await request(app).post(`/api/tests/${groupTestId}/join`).set('Cookie', participantCookie).send({ secretCode: groupSecretCode });
      await request(app).post(`/api/tests/${groupTestId}/start`).set('Cookie', creatorCookie);

      const res = await request(app)
        .post(`/api/tests/${groupTestId}/submit`)
        .set('Cookie', participantCookie)
        .send({ answers: [{ questionIndex: 0, selectedOption: 1 }, { questionIndex: 1, selectedOption: 2 }] });
        
      expect(res.status).toBe(200);
      expect(res.body.score).toBe(2);
    });

    it('should score a submit that arrives just after the end time', async () => {
      // The page submits when its timer reaches zero, so the request lands a moment after endTime.
      await request(app).post(`/api/tests/${groupTestId}/join`).set('Cookie', participantCookie).send({ secretCode: groupSecretCode });
      await request(app).post(`/api/tests/${groupTestId}/start`).set('Cookie', creatorCookie);
      await Test.updateOne({ _id: groupTestId }, { endTime: new Date(Date.now() - 5000) });

      const res = await request(app)
        .post(`/api/tests/${groupTestId}/submit`)
        .set('Cookie', participantCookie)
        .send({ answers: [{ questionIndex: 0, selectedOption: 1 }, { questionIndex: 1, selectedOption: 2 }] });

      expect(res.status).toBe(200);
      expect(res.body.score).toBe(2);
    });

    it('should refuse a submit once the grace window has passed, keeping the real end time', async () => {
      await request(app).post(`/api/tests/${groupTestId}/join`).set('Cookie', participantCookie).send({ secretCode: groupSecretCode });
      await request(app).post(`/api/tests/${groupTestId}/start`).set('Cookie', creatorCookie);
      const endTime = new Date(Date.now() - 60000);
      await Test.updateOne({ _id: groupTestId }, { endTime });

      const res = await request(app)
        .post(`/api/tests/${groupTestId}/submit`)
        .set('Cookie', participantCookie)
        .send({ answers: [{ questionIndex: 0, selectedOption: 1 }] });

      expect(res.status).toBe(400);
      expect(res.body.message).toBe('Test has ended');
      const dbTest = await Test.findById(groupTestId);
      expect(dbTest.status).toBe('completed');
      expect(dbTest.endTime.getTime()).toBe(endTime.getTime());
    });

    it('should send the server time with the test so the page can count down on it', async () => {
      await request(app).post(`/api/tests/${groupTestId}/join`).set('Cookie', participantCookie).send({ secretCode: groupSecretCode });
      const res = await request(app).get(`/api/tests/${groupTestId}`).set('Cookie', participantCookie);

      expect(res.status).toBe(200);
      expect(Math.abs(new Date(res.body.serverTime).getTime() - Date.now())).toBeLessThan(10000);
    });

    it('should not let a repeated questionIndex inflate the score', async () => {
      await request(app).post(`/api/tests/${groupTestId}/join`).set('Cookie', participantCookie).send({ secretCode: groupSecretCode });
      await request(app).post(`/api/tests/${groupTestId}/start`).set('Cookie', creatorCookie);

      const repeated = Array.from({ length: 20 }, () => ({ questionIndex: 0, selectedOption: 1 }));
      const res = await request(app)
        .post(`/api/tests/${groupTestId}/submit`)
        .set('Cookie', participantCookie)
        .send({ answers: repeated });

      expect(res.status).toBe(200);
      expect(res.body.score).toBe(1);

      const dbTest = await Test.findById(groupTestId);
      const p = dbTest.participants.find(x => x.user.toString() === participant._id.toString());
      expect(p.score).toBe(1);
      expect(p.answers).toHaveLength(1);
      expect(p.status).toBe('completed');
    });

    it('should not credit every option of the same question', async () => {
      await request(app).post(`/api/tests/${groupTestId}/join`).set('Cookie', participantCookie).send({ secretCode: groupSecretCode });
      await request(app).post(`/api/tests/${groupTestId}/start`).set('Cookie', creatorCookie);

      const everyOption = [0, 1, 2, 3].flatMap(opt => [
        { questionIndex: 0, selectedOption: opt },
        { questionIndex: 1, selectedOption: opt }
      ]);
      const res = await request(app)
        .post(`/api/tests/${groupTestId}/submit`)
        .set('Cookie', participantCookie)
        .send({ answers: everyOption });

      expect(res.status).toBe(200);
      expect(res.body.score).toBeLessThanOrEqual(1); // first answers are option 0 for both questions
    });

    it('should reject a missing/non-array answers payload with 400', async () => {
      await request(app).post(`/api/tests/${groupTestId}/join`).set('Cookie', participantCookie).send({ secretCode: groupSecretCode });
      await request(app).post(`/api/tests/${groupTestId}/start`).set('Cookie', creatorCookie);

      const res = await request(app)
        .post(`/api/tests/${groupTestId}/submit`)
        .set('Cookie', participantCookie)
        .send({ answers: 'all-correct' });

      expect(res.status).toBe(400);
    });

    it('should only accept one submission per participant', async () => {
      await request(app).post(`/api/tests/${groupTestId}/join`).set('Cookie', participantCookie).send({ secretCode: groupSecretCode });
      await request(app).post(`/api/tests/${groupTestId}/start`).set('Cookie', creatorCookie);

      const answers = [{ questionIndex: 0, selectedOption: 1 }, { questionIndex: 1, selectedOption: 2 }];
      const [a, b] = await Promise.all([
        request(app).post(`/api/tests/${groupTestId}/submit`).set('Cookie', participantCookie).send({ answers }),
        request(app).post(`/api/tests/${groupTestId}/submit`).set('Cookie', participantCookie).send({ answers })
      ]);

      const statuses = [a.status, b.status].sort();
      expect(statuses[0]).toBe(200);
      expect(statuses[1]).toBeGreaterThanOrEqual(400);
    });

    it('should include the group code in details for the creator', async () => {
      const res = await request(app).get(`/api/tests/${groupTestId}`).set('Cookie', creatorCookie);

      expect(res.status).toBe(200);
      expect(res.body.test.secretCode).toBe(groupSecretCode);
    });

    it('should not reveal questions or participants of a groupwise test to non-members', async () => {
      const outsider = await createTestUser({ email: 'outsider@quiz.com', password: 'Password123!' });
      expect(outsider).toBeTruthy();
      const outsiderCookie = await getAuthCookie('outsider@quiz.com', 'Password123!');

      const res = await request(app)
        .get(`/api/tests/${groupTestId}`)
        .set('Cookie', outsiderCookie);

      expect(res.status).toBe(200);
      expect(res.body.test).not.toHaveProperty('secretCode');
      expect(res.body.test.questions).toEqual([]);
      expect(res.body.test.participants).toEqual([]);
      expect(res.body.test.questionCount).toBe(2);
      expect(res.body.test.isParticipant).toBe(false);
    });

    it('should show questions without answers to a participant who joined with the code', async () => {
      await request(app).post(`/api/tests/${groupTestId}/join`).set('Cookie', participantCookie).send({ secretCode: groupSecretCode });

      const res = await request(app)
        .get(`/api/tests/${groupTestId}`)
        .set('Cookie', participantCookie);

      expect(res.body.test).not.toHaveProperty('secretCode');
      expect(res.body.test.questions).toHaveLength(2);
      expect(res.body.test.questions[0].correctAnswer).toBeUndefined();
      expect(res.body.test.participants).toHaveLength(1);
    });

    it('should fetch results and block unauthorized access', async () => {
      await request(app).post(`/api/tests/${groupTestId}/join`).set('Cookie', participantCookie).send({ secretCode: groupSecretCode });
      await request(app).post(`/api/tests/${groupTestId}/start`).set('Cookie', creatorCookie);
      await request(app).post(`/api/tests/${groupTestId}/submit`).set('Cookie', participantCookie).send({ answers: [] });
      await request(app).post(`/api/tests/${groupTestId}/end`).set('Cookie', creatorCookie);

      const res = await request(app)
        .get(`/api/tests/${groupTestId}/results`)
        .set('Cookie', participantCookie);
        
      expect(res.status).toBe(200);
      expect(res.body.results.participants.length).toBeGreaterThan(0);
    });

    it('should exclude unsubmitted participants from rankings and report pendingCount', async () => {
      const pending = await createTestUser({ name: 'Pending User', email: 'pending@quiz.com', password: 'Password123!' });
      expect(pending).toBeTruthy();
      const pendingCookie = await getAuthCookie('pending@quiz.com', 'Password123!');

      await request(app).post(`/api/tests/${groupTestId}/join`).set('Cookie', participantCookie).send({ secretCode: groupSecretCode });
      await request(app).post(`/api/tests/${groupTestId}/join`).set('Cookie', pendingCookie).send({ secretCode: groupSecretCode });
      await request(app).post(`/api/tests/${groupTestId}/start`).set('Cookie', creatorCookie);
      await request(app).post(`/api/tests/${groupTestId}/submit`).set('Cookie', participantCookie).send({
        answers: [{ questionIndex: 0, selectedOption: 1 }]
      });

      const pendingRes = await request(app)
        .get(`/api/tests/${groupTestId}/results`)
        .set('Cookie', pendingCookie);

      expect(pendingRes.status).toBe(200);
      expect(pendingRes.body.results.participants).toHaveLength(1);
      expect(pendingRes.body.results.participants[0]).toMatchObject({
        rank: 1,
        userId: participant._id.toString(),
        score: 1
      });
      expect(pendingRes.body.results.pendingCount).toBe(1);
      expect(pendingRes.body.results.myRank).toBe(0);

      const submittedRes = await request(app)
        .get(`/api/tests/${groupTestId}/results`)
        .set('Cookie', participantCookie);

      expect(submittedRes.status).toBe(200);
      expect(submittedRes.body.results.pendingCount).toBe(1);
      expect(submittedRes.body.results.myRank).toBe(1);
    });

    it('should break tied scores by completedAt earliest first and place missing timestamps last', async () => {
      const earlier = await createTestUser({ name: 'Earlier Finisher', email: 'earlier@quiz.com', password: 'Password123!' });
      const noTimestamp = await createTestUser({ name: 'Missing Time', email: 'missing-time@quiz.com', password: 'Password123!' });
      const earlierCookie = await getAuthCookie('earlier@quiz.com', 'Password123!');
      const noTimestampCookie = await getAuthCookie('missing-time@quiz.com', 'Password123!');

      // Join order puts participant first, earlier second, noTimestamp third
      await request(app).post(`/api/tests/${groupTestId}/join`).set('Cookie', participantCookie).send({ secretCode: groupSecretCode });
      await request(app).post(`/api/tests/${groupTestId}/join`).set('Cookie', earlierCookie).send({ secretCode: groupSecretCode });
      await request(app).post(`/api/tests/${groupTestId}/join`).set('Cookie', noTimestampCookie).send({ secretCode: groupSecretCode });
      await request(app).post(`/api/tests/${groupTestId}/start`).set('Cookie', creatorCookie);

      const oneCorrect = { answers: [{ questionIndex: 0, selectedOption: 1 }] };
      await request(app).post(`/api/tests/${groupTestId}/submit`).set('Cookie', participantCookie).send(oneCorrect);
      await request(app).post(`/api/tests/${groupTestId}/submit`).set('Cookie', earlierCookie).send(oneCorrect);
      await request(app).post(`/api/tests/${groupTestId}/submit`).set('Cookie', noTimestampCookie).send(oneCorrect);

      await Test.updateOne(
        { _id: groupTestId, 'participants.user': participant._id },
        { $set: { 'participants.$.completedAt': new Date('2026-01-01T10:05:00.000Z') } }
      );
      await Test.updateOne(
        { _id: groupTestId, 'participants.user': earlier._id },
        { $set: { 'participants.$.completedAt': new Date('2026-01-01T10:01:00.000Z') } }
      );
      await Test.updateOne(
        { _id: groupTestId, 'participants.user': noTimestamp._id },
        { $unset: { 'participants.$.completedAt': '' } }
      );

      const res = await request(app)
        .get(`/api/tests/${groupTestId}/results`)
        .set('Cookie', participantCookie);

      expect(res.status).toBe(200);
      expect(res.body.results.pendingCount).toBe(0);
      expect(res.body.results.participants.map(p => ({ rank: p.rank, userId: p.userId, score: p.score }))).toEqual([
        { rank: 1, userId: earlier._id.toString(), score: 1 },
        { rank: 2, userId: participant._id.toString(), score: 1 },
        { rank: 3, userId: noTimestamp._id.toString(), score: 1 }
      ]);
      expect(res.body.results.myRank).toBe(2);
    });

    it('should fall back to Deleted user when a participant account has been removed', async () => {
      const deletedUser = await createTestUser({ name: 'Soon Deleted', email: 'deleted@quiz.com', password: 'Password123!' });
      const deletedCookie = await getAuthCookie('deleted@quiz.com', 'Password123!');

      // Place deletedUser before participant so isParticipant hits the null entry first
      await request(app).post(`/api/tests/${groupTestId}/join`).set('Cookie', deletedCookie).send({ secretCode: groupSecretCode });
      await request(app).post(`/api/tests/${groupTestId}/join`).set('Cookie', participantCookie).send({ secretCode: groupSecretCode });
      await request(app).post(`/api/tests/${groupTestId}/start`).set('Cookie', creatorCookie);
      await request(app).post(`/api/tests/${groupTestId}/submit`).set('Cookie', deletedCookie).send({
        answers: [{ questionIndex: 0, selectedOption: 1 }]
      });
      await request(app).post(`/api/tests/${groupTestId}/submit`).set('Cookie', participantCookie).send({ answers: [] });

      await User.deleteOne({ _id: deletedUser._id });

      const res = await request(app)
        .get(`/api/tests/${groupTestId}/results`)
        .set('Cookie', participantCookie);

      expect(res.status).toBe(200);
      expect(res.body.results.pendingCount).toBe(0);
      expect(res.body.results.participants[0]).toMatchObject({
        rank: 1,
        userId: null,
        name: 'Deleted user',
        score: 1
      });
      expect(res.body.results.participants[1]).toMatchObject({
        rank: 2,
        userId: participant._id.toString(),
        score: 0
      });
      expect(res.body.results.myRank).toBe(2);
    });
  });

  describe('Quiz Deletion (T-11)', () => {
    it('should prevent non-creator from deleting', async () => {
      let createRes = await request(app).post('/api/tests').set('Cookie', creatorCookie).send(payloads.validQuiz);
      let testId = createRes.body.test.id;

      const res = await request(app)
        .delete(`/api/tests/${testId}`)
        .set('Cookie', participantCookie);
      expect(res.status).toBe(403);
    });

    it('should allow creator to delete test', async () => {
      let createRes = await request(app).post('/api/tests').set('Cookie', creatorCookie).send(payloads.validQuiz);
      let testId = createRes.body.test.id;

      const res = await request(app)
        .delete(`/api/tests/${testId}`)
        .set('Cookie', creatorCookie);
      expect(res.status).toBe(200);
      
      const check = await Test.findById(testId);
      expect(check).toBeNull();
    });
  });

  describe('Quiz Duplication (T-13)', () => {
    it('should duplicate a quiz successfully and reset runtime fields', async () => {
      let createRes = await request(app).post('/api/tests').set('Cookie', creatorCookie).send(payloads.validGroupwiseQuiz);
      let originalId = createRes.body.test.id;
      
      const res = await request(app)
        .post(`/api/tests/${originalId}/duplicate`)
        .set('Cookie', creatorCookie);
        
      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.test.id).not.toBe(originalId);
      expect(res.body.test.title).toBe(`${payloads.validGroupwiseQuiz.title} (Copy)`);
      expect(res.body.test.status).toBe('waiting');
      
      // Verify db state
      const dup = await Test.findById(res.body.test.id).select('+secretCode');
      expect(dup.participants.length).toBe(0);
      expect(dup.questions.length).toBe(payloads.validGroupwiseQuiz.questions.length);
      expect(dup.secretCode).not.toBe(createRes.body.test.secretCode);
      expect(dup.secretCode).toBeTruthy();
    });

    it('should prevent non-creator from duplicating', async () => {
      let createRes = await request(app).post('/api/tests').set('Cookie', creatorCookie).send(payloads.validQuiz);
      let originalId = createRes.body.test.id;

      const res = await request(app)
        .post(`/api/tests/${originalId}/duplicate`)
        .set('Cookie', participantCookie);
        
      expect(res.status).toBe(403);
    });
    
    it('should return 404 for non-existent quiz', async () => {
      const fakeId = '5f8d0a2f4c9b3a1a5c6d7e8f';
      const res = await request(app)
        .post(`/api/tests/${fakeId}/duplicate`)
        .set('Cookie', creatorCookie);
        
      expect(res.status).toBe(404);
    });
  });
});

