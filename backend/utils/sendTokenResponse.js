const generateToken = require('./generateToken');

// Cookie attributes for the auth cookie. The same attributes must be used to set AND clear
// the cookie, otherwise the browser treats them as different cookies.
//
// Production: the frontend (Netlify) and the API (Render) are on different sites, so a
// SameSite=Strict/Lax cookie is never sent with the frontend's fetch() calls. The cookie is
// therefore `SameSite=None; Secure; Partitioned` in production, and the API protects
// state-changing requests with an Origin allow-list check (see middleware/originGuard.js).
// If the frontend and API are later served from the same site (custom domains such as
// app.example.com + api.example.com, or a same-origin proxy), set COOKIE_SAMESITE=lax.
const authCookieOptions = () => {
    const isProduction = process.env.NODE_ENV === 'production';
    const configured = (process.env.COOKIE_SAMESITE || '').toLowerCase();
    const sameSite = ['strict', 'lax', 'none'].includes(configured)
        ? configured
        : (isProduction ? 'none' : 'strict');

    const options = {
        httpOnly: true, // not readable from JavaScript
        secure: isProduction || sameSite === 'none', // browsers reject SameSite=None without Secure
        sameSite,
        path: '/'
    };
    if (sameSite === 'none') {
        // CHIPS: keeps the cross-site cookie working where unpartitioned third-party cookies are blocked
        options.partitioned = true;
    }
    return options;
};

// Issue JWT, set it as an httpOnly cookie, and send the standard auth JSON response.
// Shared by password login, signup and Google login so both flows behave identically.
const sendTokenResponse = (user, statusCode, res, message) => {
    const token = generateToken(user._id, user.role);

    const options = {
        ...authCookieOptions(),
        expires: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) // 7 days
    };

    res.status(statusCode)
        .cookie('token', token, options)
        .json({
            success: true,
            message,
            token,
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                avatar: user.avatar,
                role: user.role,
                isVerified: user.isVerified
            }
        });
};

module.exports = sendTokenResponse;
module.exports.authCookieOptions = authCookieOptions;
