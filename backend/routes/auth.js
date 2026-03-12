const express = require('express');
const router = express.Router();
const { body, validationResult } = require('express-validator');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { protect, authLimiter } = require('../middleware/auth');
const { sendEmail } = require('../utils/emailService');
const crypto = require('crypto');

// ─── Helper: Send JWT token in cookie + response ────────────────────────────
const sendTokenResponse = (user, statusCode, res, rememberMe = false) => {
  const token = jwt.sign(
    { id: user._id, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: rememberMe ? '30d' : process.env.JWT_EXPIRE }
  );

  const cookieDays = rememberMe ? 30 : parseInt(process.env.JWT_COOKIE_EXPIRE || 7);
  const options = {
    expires: new Date(Date.now() + cookieDays * 24 * 60 * 60 * 1000),
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'strict' : 'lax'
  };

  res.status(statusCode).cookie('token', token, options).json({
    success: true,
    token,
    user: {
      id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      accountType: user.accountType,
      isEmailVerified: user.isEmailVerified,
      profile: user.profile,
      createdAt: user.createdAt
    }
  });
};

// ─── POST /api/auth/register ─────────────────────────────────────────────────
router.post('/register', [
  body('name').notEmpty().withMessage('Name is required').trim().escape(),
  body('email').isEmail().withMessage('Please include a valid email').normalizeEmail(),
  body('password')
    .isLength({ min: 8 }).withMessage('Password must be at least 8 characters')
    .matches(/^(?=.*\d)(?=.*[a-z])(?=.*[A-Z])(?=.*[^a-zA-Z0-9]).{8,}$/)
    .withMessage('Password must contain uppercase, lowercase, number and special character'),
  body('confirmPassword').custom((value, { req }) => {
    if (value !== req.body.password) throw new Error('Passwords do not match');
    return true;
  }),
  body('accountType').isIn(['individual', 'student']).withMessage('Invalid account type')
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, errors: errors.array() });
  }

  const { name, email, password, accountType, educationLevel, interests, institution, major, graduationYear, avatar } = req.body;

  try {
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(400).json({ success: false, error: 'An account with this email already exists' });
    }

    const profile = { interests: interests || [] };
    if (avatar) profile.avatar = avatar;

    if (accountType === 'student') {
      if (educationLevel) profile.educationLevel = educationLevel;
      if (institution) profile.institution = institution;
      if (major) profile.major = major;
      if (graduationYear) profile.graduationYear = parseInt(graduationYear);
    }

    const user = await User.create({
      name,
      email,
      password,
      accountType,
      role: accountType === 'student' ? 'student' : 'user',
      profile
    });

    // Send verification email
    const verificationToken = user.getEmailVerificationToken();
    await user.save({ validateBeforeSave: false });

    const verificationUrl = `${process.env.FRONTEND_URL}/pages/verify-email.html?token=${verificationToken}`;
    try {
      await sendEmail({
        email: user.email,
        subject: 'Verify your Learnove account ✉️',
        template: 'emailVerification',
        data: { name: user.name, verificationUrl, year: new Date().getFullYear() }
      });
    } catch (emailErr) {
      console.error('Verification email failed to send:', emailErr.message);
      // Don't fail registration if email fails; user can resend
    }

    sendTokenResponse(user, 201, res);
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ success: false, error: 'Server error during registration' });
  }
});

// ─── POST /api/auth/login ─────────────────────────────────────────────────────
router.post('/login', authLimiter, [
  body('email').isEmail().withMessage('Valid email required').normalizeEmail(),
  body('password').notEmpty().withMessage('Password is required')
], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({ success: false, errors: errors.array() });
  }

  const { email, password, rememberMe } = req.body;

  try {
    const user = await User.findOne({ email }).select('+password +loginAttempts +lockUntil');
    if (!user) {
      return res.status(401).json({ success: false, error: 'Invalid email or password' });
    }

    if (!user.isActive) {
      return res.status(403).json({ success: false, error: 'Your account has been deactivated. Contact support.' });
    }

    if (user.isLocked()) {
      const mins = Math.ceil((user.lockUntil - Date.now()) / 60000);
      return res.status(423).json({ success: false, error: `Account locked. Try again in ${mins} minute${mins !== 1 ? 's' : ''}` });
    }

    const isMatch = await user.matchPassword(password);
    if (!isMatch) {
      user.loginAttempts = (user.loginAttempts || 0) + 1;
      if (user.loginAttempts >= 5) {
        user.lockUntil = Date.now() + 30 * 60 * 1000;
        user.loginAttempts = 0;
      }
      await user.save({ validateBeforeSave: false });
      const remaining = Math.max(0, 5 - (user.loginAttempts || 0));
      return res.status(401).json({
        success: false,
        error: remaining > 0
          ? `Invalid email or password. ${remaining} attempt${remaining !== 1 ? 's' : ''} remaining`
          : 'Account locked for 30 minutes due to too many failed attempts'
      });
    }

    // Reset login attempts on success
    user.loginAttempts = 0;
    user.lockUntil = undefined;
    user.lastLogin = Date.now();
    await user.save({ validateBeforeSave: false });

    sendTokenResponse(user, 200, res, rememberMe === true);
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ success: false, error: 'Server error during login' });
  }
});

// ─── GET /api/auth/logout ─────────────────────────────────────────────────────
router.get('/logout', (req, res) => {
  res.cookie('token', 'none', {
    expires: new Date(Date.now() + 10 * 1000),
    httpOnly: true
  });
  res.status(200).json({ success: true, message: 'Logged out successfully' });
});

// ─── GET /api/auth/me ─────────────────────────────────────────────────────────
router.get('/me', protect, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });
    res.status(200).json({ success: true, data: user });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Server error' });
  }
});

// ─── PUT /api/auth/updatedetails ──────────────────────────────────────────────
router.put('/updatedetails', protect, async (req, res) => {
  try {
    const allowed = ['name', 'email', 'profile'];
    const updates = {};
    allowed.forEach(key => { if (req.body[key] !== undefined) updates[key] = req.body[key]; });
    const user = await User.findByIdAndUpdate(req.user.id, updates, { new: true, runValidators: true });
    res.status(200).json({ success: true, data: user });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Server error' });
  }
});

// ─── PUT /api/auth/updatepassword ─────────────────────────────────────────────
router.put('/updatepassword', protect, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('+password');
    if (!(await user.matchPassword(req.body.currentPassword))) {
      return res.status(401).json({ success: false, error: 'Current password is incorrect' });
    }
    user.password = req.body.newPassword;
    await user.save();
    sendTokenResponse(user, 200, res);
  } catch (err) {
    res.status(500).json({ success: false, error: 'Server error' });
  }
});

// ─── POST /api/auth/forgotpassword ────────────────────────────────────────────
router.post('/forgotpassword', authLimiter, [
  body('email').isEmail().withMessage('Valid email required')
], async (req, res) => {
  try {
    const user = await User.findOne({ email: req.body.email });
    // Always return success to prevent email enumeration
    if (!user) {
      return res.status(200).json({ success: true, message: 'If that email exists, a reset link was sent' });
    }

    const resetToken = user.getResetPasswordToken();
    await user.save({ validateBeforeSave: false });

    const resetUrl = `${process.env.FRONTEND_URL}/pages/reset-password.html?token=${resetToken}`;
    try {
      await sendEmail({
        email: user.email,
        subject: 'Learnove Password Reset Request 🔐',
        template: 'passwordReset',
        data: { name: user.name, resetUrl, year: new Date().getFullYear() }
      });
      res.status(200).json({ success: true, message: 'If that email exists, a reset link was sent' });
    } catch (emailErr) {
      console.error('Reset email failed:', emailErr.message);
      user.passwordResetToken = undefined;
      user.passwordResetExpire = undefined;
      await user.save({ validateBeforeSave: false });
      res.status(500).json({ success: false, error: 'Email could not be sent. Please try again.' });
    }
  } catch (err) {
    console.error('Forgot password error:', err);
    res.status(500).json({ success: false, error: 'Server error' });
  }
});

// ─── PUT /api/auth/resetpassword/:token ───────────────────────────────────────
router.put('/resetpassword/:resettoken', [
  body('password')
    .isLength({ min: 8 }).withMessage('Password must be at least 8 characters')
    .matches(/^(?=.*\d)(?=.*[a-z])(?=.*[A-Z])(?=.*[^a-zA-Z0-9]).{8,}$/)
    .withMessage('Password must contain uppercase, lowercase, number and special character')
], async (req, res) => {
  try {
    const resetPasswordToken = crypto.createHash('sha256').update(req.params.resettoken).digest('hex');
    const user = await User.findOne({
      passwordResetToken: resetPasswordToken,
      passwordResetExpire: { $gt: Date.now() }
    });
    if (!user) {
      return res.status(400).json({ success: false, error: 'This reset link has expired or is invalid. Please request a new one.' });
    }
    user.password = req.body.password;
    user.passwordResetToken = undefined;
    user.passwordResetExpire = undefined;
    user.loginAttempts = 0;
    user.lockUntil = undefined;
    await user.save();
    sendTokenResponse(user, 200, res);
  } catch (err) {
    console.error('Reset password error:', err);
    res.status(500).json({ success: false, error: 'Server error' });
  }
});

// ─── GET /api/auth/verifyemail/:token ─────────────────────────────────────────
router.get('/verifyemail/:verificationtoken', async (req, res) => {
  try {
    const emailVerificationToken = crypto.createHash('sha256').update(req.params.verificationtoken).digest('hex');
    const user = await User.findOne({
      emailVerificationToken,
      emailVerificationExpire: { $gt: Date.now() }
    });
    if (!user) {
      return res.status(400).json({ success: false, error: 'This verification link is invalid or has expired. Please request a new one.' });
    }
    user.isEmailVerified = true;
    user.emailVerificationToken = undefined;
    user.emailVerificationExpire = undefined;
    await user.save();

    // Send welcome email
    try {
      await sendEmail({
        email: user.email,
        subject: 'Welcome to Learnove! 🚀',
        template: 'welcome',
        data: { name: user.name, dashboardUrl: `${process.env.FRONTEND_URL}/pages/dashboard.html`, year: new Date().getFullYear() }
      });
    } catch (e) { console.error('Welcome email failed:', e.message); }

    res.status(200).json({ success: true, message: 'Email verified successfully! You can now log in.' });
  } catch (err) {
    console.error('Email verify error:', err);
    res.status(500).json({ success: false, error: 'Server error' });
  }
});

// ─── POST /api/auth/resend-verification (requires auth) ───────────────────────
router.post('/resend-verification', protect, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });
    if (user.isEmailVerified) {
      return res.status(400).json({ success: false, error: 'Email is already verified' });
    }
    const verificationToken = user.getEmailVerificationToken();
    await user.save({ validateBeforeSave: false });
    const verificationUrl = `${process.env.FRONTEND_URL}/pages/verify-email.html?token=${verificationToken}`;
    await sendEmail({
      email: user.email,
      subject: 'Verify your Learnove account ✉️',
      template: 'emailVerification',
      data: { name: user.name, verificationUrl, year: new Date().getFullYear() }
    });
    res.status(200).json({ success: true, message: 'Verification email sent' });
  } catch (err) {
    console.error('Resend verify error:', err);
    res.status(500).json({ success: false, error: 'Could not send email. Please try again.' });
  }
});

// ─── POST /api/auth/resend-verification-by-email (no auth needed) ─────────────
// Used when user can't login because they're not verified
router.post('/resend-verification-by-email', authLimiter, [
  body('email').isEmail().withMessage('Valid email required').normalizeEmail()
], async (req, res) => {
  try {
    const user = await User.findOne({ email: req.body.email });
    // Always return success to prevent enumeration
    if (!user || user.isEmailVerified) {
      return res.status(200).json({ success: true, message: 'If that email exists and is unverified, a link has been sent.' });
    }
    const verificationToken = user.getEmailVerificationToken();
    await user.save({ validateBeforeSave: false });
    const verificationUrl = `${process.env.FRONTEND_URL}/pages/verify-email.html?token=${verificationToken}`;
    await sendEmail({
      email: user.email,
      subject: 'Verify your Learnove account ✉️',
      template: 'emailVerification',
      data: { name: user.name, verificationUrl, year: new Date().getFullYear() }
    });
    res.status(200).json({ success: true, message: 'Verification email sent' });
  } catch (err) {
    console.error('Resend verify (by email) error:', err);
    res.status(500).json({ success: false, error: 'Could not send email. Please try again.' });
  }
});

module.exports = router;