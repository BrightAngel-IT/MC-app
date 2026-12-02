const express = require("express");
const { register, login, logOut, googleLogin, updatePushToken, getMe } = require('../controllers/authController');
const { protect } = require('../middleware/authMiddleware');

const router = express.Router();

router.post("/register", register);
router.post("/login", login);
router.post("/google", googleLogin);
router.post("/logout", logOut);

router.put("/push-token", protect, updatePushToken);
router.get("/me", protect, getMe);

module.exports = router;