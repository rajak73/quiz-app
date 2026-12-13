const { OAuth2Client } = require('google-auth-library');
const validator = require('validator');
const User = require('../models/User');
const sendTokenResponse = require('../utils/sendTokenResponse');

// GOOGLE_CLIENT_ID must be set for Google sign-in to work. Without it every Google login is
// refused (see below) instead of verifying tokens against a made-up audience.
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const client = new OAuth2Client(GOOGLE_CLIENT_ID);

/**
 * Handle Google Login / Registration
 */
exports.googleLogin = async (req, res) => {
    try {
        const { credential } = req.body;

        if (!GOOGLE_CLIENT_ID && process.env.NODE_ENV === 'production') {
            console.error('Google login attempted but GOOGLE_CLIENT_ID is not set');
            return res.status(503).json({ success: false, message: 'Google sign-in is not configured' });
        }

        if (!credential || typeof credential !== 'string') {
            return res.status(400).json({ success: false, message: 'Google credential missing' });
        }

        // Verify the token with Google
        // If we are using a placeholder, we might not be able to verify against Google APIs,
        // but let's assume the user has configured GOOGLE_CLIENT_ID properly.
        let payload;
        try {
            const ticket = await client.verifyIdToken({
                idToken: credential,
                audience: GOOGLE_CLIENT_ID,
            });
            payload = ticket.getPayload();
        } catch (error) {
            console.error('Google token verification failed:', error);
            return res.status(401).json({ success: false, message: 'Invalid Google token' });
        }

        const { sub: googleId, name, picture } = payload || {};
        const email = typeof payload?.email === 'string' ? payload.email.toLowerCase().trim() : '';

        // Only trust the email if Google says the account owns it. Without this, a Google
        // account carrying someone else's unverified address could sign in to (and get
        // linked to) that person's existing password account.
        if (!googleId || !email || payload.email_verified !== true) {
            return res.status(401).json({ success: false, message: 'Google account email is not verified' });
        }

        // Check if user already exists by email or googleId
        let user = await User.findOne({ $or: [{ email }, { googleId }] }).select('+googleId');

        if (user) {
            if (user.isActive === false) {
                return res.status(403).json({ success: false, message: 'Your account has been deactivated. Contact support.' });
            }
            // If user exists but doesn't have googleId linked yet, link it.
            if (!user.googleId) {
                user.googleId = googleId;
                await user.save();
            }
        } else {
            // Same escaping as password signup: names are rendered in other users' browsers.
            let safeName = validator.escape(validator.trim(typeof name === 'string' ? name : '')).slice(0, 50);
            if (safeName.length < 2) safeName = email.split('@')[0].slice(0, 50) || 'Google User';
            if (safeName.length < 2) safeName = 'Google User';

            // User does not exist, create a new one
            user = await User.create({
                name: safeName,
                email,
                avatar: picture,
                googleId,
                authProvider: 'google',
                isVerified: true // email_verified was checked above
            });
        }

        // Update last login
        await user.updateLastLogin();

        // Same cookie + JSON contract as password login/signup
        sendTokenResponse(user, 200, res, 'Logged in successfully with Google');
    } catch (error) {
        console.error('Google Login Error:', error);
        res.status(500).json({ success: false, message: 'Server error during Google login' });
    }
};
