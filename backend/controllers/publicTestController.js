// Read-only endpoints for public tests that work without logging in.
//
// They power the public test pages (frontend/tests.html and frontend/test.html), so people and
// search engines can find and try public tests before signing up. Rules:
//   - only tests with type 'public', isActive true and a non-draft status are served
//   - the creator's name and the participant list are never returned
//   - correct answers and explanations are returned only once a test has finished, so a
//     running competition can't be answered from here
//   - nothing is written to the database (an expired 'active' test is reported as
//     'completed' without saving)
const mongoose = require('mongoose');
const Test = require('../models/Test');

// A fresh object each call: Mongoose casts query filters in place.
function publicFilter(extra = {}) {
    return {
        type: 'public',
        isActive: true,
        status: { $in: ['waiting', 'active', 'completed'] },
        ...extra
    };
}

function effectiveStatus(test, now = new Date()) {
    if (test.status === 'active' && test.endTime && test.endTime <= now) return 'completed';
    return test.status;
}

function getPagination(query) {
    const page = Math.max(1, parseInt(query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(query.limit, 10) || 20));
    return { page, limit, skip: (page - 1) * limit };
}

function summary(test) {
    return {
        id: test._id,
        title: test.title,
        description: test.description || '',
        subject: test.subject,
        questionCount: Array.isArray(test.questions) ? test.questions.length : 0,
        duration: test.duration,
        participantCount: Array.isArray(test.participants) ? test.participants.length : 0,
        status: effectiveStatus(test),
        createdAt: test.createdAt
    };
}

// GET /api/public/tests
exports.listPublicTests = async (req, res) => {
    try {
        const { page, limit, skip } = getPagination(req.query);
        const filter = publicFilter({ 'questions.0': { $exists: true } });

        const [tests, total] = await Promise.all([
            Test.find(filter)
                .select('title description subject duration status endTime createdAt questions._id participants._id')
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            Test.countDocuments(publicFilter({ 'questions.0': { $exists: true } }))
        ]);

        res.set('Cache-Control', 'public, max-age=60');
        res.json({
            success: true,
            tests: tests.map(summary),
            pagination: { page, limit, total, totalPages: Math.ceil(total / limit) }
        });
    } catch (error) {
        console.error('List public tests error:', error);
        res.status(500).json({ success: false, message: 'Failed to fetch public tests' });
    }
};

// GET /api/public/tests/:id
exports.getPublicTest = async (req, res) => {
    try {
        const { id } = req.params;
        if (!mongoose.isValidObjectId(id)) {
            return res.status(404).json({ success: false, message: 'Test not found' });
        }

        const test = await Test.findOne(publicFilter({ _id: id }))
            .select('title description subject duration status endTime createdAt questions participants._id')
            .lean();

        if (!test || !Array.isArray(test.questions) || test.questions.length === 0) {
            return res.status(404).json({ success: false, message: 'Test not found' });
        }

        const status = effectiveStatus(test);
        const answersAvailable = status === 'completed';

        res.set('Cache-Control', 'public, max-age=60');
        res.json({
            success: true,
            test: {
                ...summary(test),
                answersAvailable,
                questions: test.questions.map(q => {
                    const item = {
                        question: q.question,
                        options: Array.isArray(q.options) ? q.options : []
                    };
                    if (answersAvailable) {
                        item.correctAnswer = q.correctAnswer;
                        if (q.explanation) item.explanation = q.explanation;
                    }
                    return item;
                })
            }
        });
    } catch (error) {
        console.error('Get public test error:', error);
        res.status(500).json({ success: false, message: 'Failed to fetch test' });
    }
};

exports._effectiveStatus = effectiveStatus;
