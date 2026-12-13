const express = require('express');
const router = express.Router();
const publicTestController = require('../controllers/publicTestController');

// No login needed: these are read-only views of public tests (see the controller for the rules).
router.get('/', publicTestController.listPublicTests);
router.get('/:id', publicTestController.getPublicTest);

module.exports = router;
