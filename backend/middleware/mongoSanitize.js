// NoSQL injection defence: drop keys that start with `$` or contain `.` from what a client
// sends, so a value like { "$gt": "" } never reaches a Mongo query.
//
// express-mongo-sanitize's own middleware assigns req.query, which Express 5 made a read-only
// getter. So the query is cleaned while Express parses it, and the body and headers in place.
const querystring = require('node:querystring');
const { sanitize } = require('express-mongo-sanitize');

// For app.set('query parser', ...). Keeps Express 5's default "simple" parsing.
const parseQuery = (query) => sanitize(querystring.parse(query));

// Express 5 leaves req.body undefined when a request has no body; the controllers destructure it.
const sanitizeRequest = (req, res, next) => {
    req.body = sanitize(req.body ?? {});
    sanitize(req.headers);
    next();
};

module.exports = { parseQuery, sanitizeRequest };
