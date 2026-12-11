// CSRF defence for cookie-authenticated requests.
//
// The auth cookie is SameSite=None in production (the frontend and API are on different
// sites), so the browser would attach it to a cross-site form POST. CORS alone does not stop
// that: the request still reaches the handler, only the response is hidden. This middleware
// rejects state-changing requests whose Origin (or, failing that, Referer) is not on the
// allow-list. Requests with neither header (curl, server-to-server, tests) are not browser
// cross-site requests and carry no victim cookie, so they pass.
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function originOf(value) {
    try {
        return new URL(value).origin;
    } catch (e) {
        return 'invalid';
    }
}

const originGuard = (allowedOrigins) => (req, res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();

    const origin = req.get('origin');
    const referer = req.get('referer');

    let source = null;
    if (origin) source = origin === 'null' ? 'null' : originOf(origin);
    else if (referer) source = originOf(referer);

    if (source === null || allowedOrigins.includes(source)) return next();

    return res.status(403).json({
        success: false,
        message: 'Request origin not allowed'
    });
};

module.exports = originGuard;
