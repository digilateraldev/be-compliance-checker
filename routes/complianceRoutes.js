const express = require("express");

const { checkCompliance } = require("../controllers/complianceController.js");

const router = express.Router();

router.post("/check", checkCompliance);

module.exports = router;
