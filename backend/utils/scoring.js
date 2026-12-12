// Pure scoring helper for submitted test answers.
//
// The client sends `answers` as [{ questionIndex, selectedOption, timeTaken }].
// Nothing about that payload can be trusted, so this function:
//   - ignores entries whose questionIndex is not an integer in 0..questions.length-1
//   - keeps only the FIRST answer for each question (duplicates can't add points)
//   - treats a missing/non-integer selectedOption as "not answered" (-1)
// That makes the score bounded by questions.length no matter what is sent.

function scoreAnswers(questions, answers) {
    const total = Array.isArray(questions) ? questions.length : 0;
    const seen = new Set();
    const processedAnswers = [];
    let score = 0;

    for (const answer of Array.isArray(answers) ? answers : []) {
        if (!answer || typeof answer !== 'object') continue;

        const index = answer.questionIndex;
        if (!Number.isInteger(index) || index < 0 || index >= total || seen.has(index)) continue;
        seen.add(index);

        const selectedOption = Number.isInteger(answer.selectedOption) ? answer.selectedOption : -1;
        const isCorrect = selectedOption >= 0 && selectedOption === questions[index].correctAnswer;
        if (isCorrect) score++;

        const timeTaken = Number.isFinite(answer.timeTaken) && answer.timeTaken >= 0 ? answer.timeTaken : 0;

        processedAnswers.push({ questionIndex: index, selectedOption, isCorrect, timeTaken });
    }

    processedAnswers.sort((a, b) => a.questionIndex - b.questionIndex);
    return { score, processedAnswers };
}

module.exports = { scoreAnswers };
