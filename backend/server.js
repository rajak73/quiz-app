require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const cookieParser = require('cookie-parser');
const { rateLimit } = require('express-rate-limit');

// Import configurations
const connectDB = require('./config/db');
const { getAllowedOrigins } = require('./config/allowedOrigins');
const originGuard = require('./middleware/originGuard');
const { parseQuery, sanitizeRequest } = require('./middleware/mongoSanitize');
const authRoutes = require('./routes/auth');
const testRoutes = require('./routes/test'); 
const questionBankRoutes = require('./routes/questionBank'); 
const publicTestRoutes = require('./routes/publicTests');

// ============================================
// ENVIRONMENT VARIABLES VALIDATION
// ============================================
const requiredEnvVars = ['MONGODB_URI', 'JWT_SECRET', 'FRONTEND_URL'];
const missingEnvVars = requiredEnvVars.filter(varName => !process.env[varName]);

if (missingEnvVars.length > 0) {
    console.error('❌ Missing required environment variables:', missingEnvVars);
    process.exit(1);
}

const app = express();

// Render (and most PaaS hosts) put one reverse proxy in front of the app. Without this,
// req.ip is the proxy's address, so every user shares the same rate-limit bucket.
// TRUST_PROXY can override it (a hop count such as 2, or "false" when not behind a proxy).
const parseTrustProxy = (value) => {
    if (value === undefined || value === '') return 1;
    if (value === 'true') return true;
    if (value === 'false') return false;
    const hops = Number(value);
    return Number.isInteger(hops) && hops >= 0 ? hops : value;
};
app.set('trust proxy', parseTrustProxy(process.env.TRUST_PROXY));

// ============================================
// MIDDLEWARE
// ============================================

// 1. Basic Security Headers (Helmet)
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'", "'unsafe-inline'", "https://cdnjs.cloudflare.com", "https://cdn.jsdelivr.net"],
            styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
            fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
            imgSrc: ["'self'", "data:", "blob:", "https://cdnjs.cloudflare.com"],
            connectSrc: ["'self'", "http://localhost:5001", "https://quiz-app-backend.onrender.com", process.env.FRONTEND_URL].filter(Boolean)
        }
    },
    crossOriginEmbedderPolicy: false
}));

// 2. CORS (Allows your Frontend to talk to Backend)
const corsOrigins = getAllowedOrigins();

app.use(cors({
    origin: corsOrigins,
    credentials: true, // Allows Cookies
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));

// 2.5 CSRF: refuse state-changing requests coming from origins that aren't allowed
app.use(originGuard(corsOrigins));

// 3. Parsers
app.use(express.json({ limit: '1mb' })); // Reduced from 10mb for DoS protection
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(cookieParser());

// 3.5 NoSQL Injection Protection
app.set('query parser', parseQuery);
app.use(sanitizeRequest);

// 4. Static files disabled - Frontend hosted on Netlify 

if (process.env.NODE_ENV === 'development') {
    app.use(morgan('dev'));
}

// 5. API Rate Limiter
const globalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
    // The integration suite makes well over 100 requests from one IP; the stricter
    // per-route limiters (login, OTP, reset) still apply under test.
    skip: () => process.env.NODE_ENV === 'test',
    message: { success: false, message: 'Too many requests. Try again later.' }
});
app.use('/api/', globalLimiter);

// ============================================
// ROUTES
// ============================================
// 7. API Routes
app.use('/api/auth', authRoutes);
app.use('/api/public/tests', publicTestRoutes); // no login: read-only public test pages
app.use('/api/tests', testRoutes);
app.use('/api/question-bank', questionBankRoutes);

// ✅ Home Route - API Health Check
app.get('/', (req, res) => {
    res.json({ success: true, message: 'Quiz App API is running!', timestamp: new Date().toISOString() });
});

// ✅ DB Health Check
app.get('/api/health', async (req, res) => {
    try {
        const mongoose = require('mongoose');
        const state = mongoose.connection.readyState;
        const states = ['disconnected', 'connected', 'connecting', 'disconnecting'];
        res.json({ 
            success: true, 
            dbStatus: states[state] || 'unknown',
            timestamp: new Date().toISOString() 
        });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Health check failed' });
    }
});

// ============================================
// GLOBAL ERROR HANDLER
// ============================================
app.use((err, req, res, next) => {
    console.error('❌ Error Trace:', err.stack);
    const status = err.statusCode || err.status || 500;
    // Only client errors flagged as safe to show (e.g. malformed JSON) keep their message;
    // internal errors never leak details to the client.
    const message = status < 500 && err.expose ? err.message : (status < 500 ? 'Bad request' : 'Internal server error');
    res.status(status).json({
        success: false,
        message
    });
});

// ============================================
// START SERVER
// ============================================
const PORT = process.env.PORT || 5001;

if (require.main === module) {
    connectDB().then(() => {
        app.listen(PORT, () => {
            console.log(`\n🚀 Server Running at: http://localhost:${PORT}`);
            console.log(`📡 API Base: http://localhost:${PORT}/api/auth\n`);
        });
    }).catch(err => {
        console.error('❌ Database connection failed:', err.message);
        process.exit(1);
    });
}

module.exports = app;