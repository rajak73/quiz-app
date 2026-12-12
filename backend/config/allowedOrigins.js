// Single source of truth for which browser origins may call the API.
// Used by both the CORS middleware and the Origin check on state-changing requests.
//
// FRONTEND_URL may hold one origin or a comma-separated list.
const DEPLOYED_FRONTEND = 'https://majestic-praline-3d0121.netlify.app';

const LOCAL_DEV_ORIGINS = [
    'http://127.0.0.1:5500',
    'http://localhost:5500',
    'http://localhost:5000',
    'http://localhost:3000',
    'https://localhost:3000'
];

const normalise = (origin) => origin.trim().replace(/\/+$/, '');

function getAllowedOrigins() {
    const fromEnv = (process.env.FRONTEND_URL || '')
        .split(',')
        .map(normalise)
        .filter(Boolean);

    const origins = [...fromEnv, DEPLOYED_FRONTEND];
    if (process.env.NODE_ENV !== 'production') {
        origins.push(...LOCAL_DEV_ORIGINS);
    }
    return [...new Set(origins)];
}

module.exports = { getAllowedOrigins };
