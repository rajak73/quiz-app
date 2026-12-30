const { MongoMemoryServer } = require('mongodb-memory-server');

async function startServer() {
    let mongoServer;

    try {
        // Start a temporary MongoDB instance.
        mongoServer = await MongoMemoryServer.create();

        // Set the database URI before loading the backend.
        process.env.MONGODB_URI = mongoServer.getUri();

        // Import the existing Express application.
        const app = require('./server');

        // Connect to the temporary database.
        const connectDB = require('./config/db');
        await connectDB();

        const PORT = process.env.PORT || 5001;

        const server = app.listen(PORT, () => {
            console.log(`E2E backend running at http://localhost:${PORT}`);
        });

        // Clean up when Playwright stops this process.
        const shutdown = async () => {
            server.close();
            const mongoose = require('mongoose');
            await mongoose.disconnect();
            await mongoServer.stop();
            process.exit(0);
        };

        process.on('SIGINT', shutdown);
        process.on('SIGTERM', shutdown);

    } catch (error) {
        console.error('E2E server failed to start:', error);
        if (mongoServer) await mongoServer.stop();
        process.exit(1);
    }
}

startServer();
