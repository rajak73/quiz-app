const { scoreAnswers } = require('../../utils/scoring');

const questions = [
  { question: 'Q1', options: ['a', 'b'], correctAnswer: 1 },
  { question: 'Q2', options: ['a', 'b', 'c'], correctAnswer: 2 },
  { question: 'Q3', options: ['a', 'b'], correctAnswer: 0 },
];

describe('scoreAnswers', () => {
  it('scores one point per correct answer', () => {
    const { score, processedAnswers } = scoreAnswers(questions, [
      { questionIndex: 0, selectedOption: 1 },
      { questionIndex: 1, selectedOption: 0 },
      { questionIndex: 2, selectedOption: 0 },
    ]);
    expect(score).toBe(2);
    expect(processedAnswers.map(a => a.isCorrect)).toEqual([true, false, true]);
  });

  it('does not let a repeated questionIndex inflate the score', () => {
    const repeated = Array.from({ length: 50 }, () => ({ questionIndex: 0, selectedOption: 1 }));
    const { score, processedAnswers } = scoreAnswers(questions, repeated);
    expect(score).toBe(1);
    expect(processedAnswers).toHaveLength(1);
  });

  it('keeps only the first answer per question (no "try every option")', () => {
    const { score } = scoreAnswers(questions, [
      { questionIndex: 1, selectedOption: 0 },
      { questionIndex: 1, selectedOption: 1 },
      { questionIndex: 1, selectedOption: 2 },
    ]);
    expect(score).toBe(0);
  });

  it('never exceeds the number of questions', () => {
    const spam = [];
    for (let i = 0; i < 3; i++) for (let opt = 0; opt < 3; opt++) spam.push({ questionIndex: i, selectedOption: opt });
    const { score } = scoreAnswers(questions, spam);
    expect(score).toBeLessThanOrEqual(questions.length);
  });

  it('ignores out-of-range, negative, non-integer and malformed entries', () => {
    const { score, processedAnswers } = scoreAnswers(questions, [
      { questionIndex: 3, selectedOption: 0 },
      { questionIndex: -1, selectedOption: 0 },
      { questionIndex: '0', selectedOption: 1 },
      { questionIndex: 0.5, selectedOption: 1 },
      null,
      'junk',
      { questionIndex: 2, selectedOption: '0' },
    ]);
    expect(score).toBe(0);
    expect(processedAnswers).toEqual([{ questionIndex: 2, selectedOption: -1, isCorrect: false, timeTaken: 0 }]);
  });

  it('treats -1 (unanswered) as wrong and sanitises timeTaken', () => {
    const { processedAnswers } = scoreAnswers(questions, [
      { questionIndex: 0, selectedOption: -1, timeTaken: -5 },
      { questionIndex: 1, selectedOption: 2, timeTaken: 12 },
    ]);
    expect(processedAnswers[0]).toMatchObject({ isCorrect: false, timeTaken: 0 });
    expect(processedAnswers[1]).toMatchObject({ isCorrect: true, timeTaken: 12 });
  });

  it('handles a non-array payload without throwing', () => {
    expect(scoreAnswers(questions, undefined)).toEqual({ score: 0, processedAnswers: [] });
  });
});
