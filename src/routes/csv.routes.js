const express = require('express');
const router = express.Router();
const csvController = require('../controllers/csv.controller');

router.post(
  '/users',
  csvController.uploadCsvMiddleware,
  csvController.uploadCsv,
  csvController.handleCsvError
);

module.exports = router;
