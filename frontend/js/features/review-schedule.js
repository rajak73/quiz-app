// Spaced repetition for Read & Remember (Leitner boxes), kept per subject in localStorage.
// "Got it" moves a question up one box, "Again" puts it back in box 1, which is due straight away.
// A question in box n comes back REVIEW_INTERVAL_DAYS[n - 1] days after it was graded; a question
// that was never graded is due now. Questions are keyed by their text, as everywhere else in the app.
const REVIEW_INTERVAL_DAYS = [0, 1, 3, 7, 16];
const REVIEW_DAY_MS = 24 * 60 * 60 * 1000;

function reviewScheduleKey() { return `rrSchedule_${activeSubject}`; }

function loadReviewSchedule() {
    try { return JSON.parse(localStorage.getItem(reviewScheduleKey()) || '{}') || {}; } catch { return {}; }
}

function saveReviewSchedule(schedule) {
    try { localStorage.setItem(reviewScheduleKey(), JSON.stringify(schedule)); }
    catch { alert('Could not save your review progress: browser storage is full.'); }
}

function isReviewDue(schedule, question, now = Date.now()) {
    const entry = schedule[question];
    return !entry || entry.due <= now;
}

function gradeReview(schedule, question, remembered, now = Date.now()) {
    const box = remembered ? Math.min((schedule[question]?.box || 1) + 1, REVIEW_INTERVAL_DAYS.length) : 1;
    schedule[question] = { box, due: now + REVIEW_INTERVAL_DAYS[box - 1] * REVIEW_DAY_MS };
    return schedule[question];
}

function describeNextReview(entry) {
    const days = Math.round((entry.due - Date.now()) / REVIEW_DAY_MS);
    return days <= 0 ? 'again today' : days === 1 ? 'tomorrow' : `in ${days} days`;
}

window.REVIEW_INTERVAL_DAYS = REVIEW_INTERVAL_DAYS;
window.loadReviewSchedule = loadReviewSchedule;
window.saveReviewSchedule = saveReviewSchedule;
window.isReviewDue = isReviewDue;
window.gradeReview = gradeReview;
window.describeNextReview = describeNextReview;
