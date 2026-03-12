const nodemailer = require('nodemailer');

const createTransporter = () => {
  return nodemailer.createTransport({
    service: process.env.EMAIL_SERVICE,
    auth: {
      user: process.env.EMAIL_USERNAME,
      pass: process.env.EMAIL_PASSWORD
    }
  });
};

exports.sendEmail = async (options) => {
  const transporter = createTransporter();
  const html = getEmailTemplate(options.template, options.data);

  const message = {
    from: `"${process.env.EMAIL_FROM_NAME || 'Learnove'}" <${process.env.EMAIL_FROM}>`,
    to: options.email,
    subject: options.subject,
    html,
    text: html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
  };

  const info = await transporter.sendMail(message);
  console.log(`✅ Email sent to ${options.email}: ${info.messageId}`);
  return info;
};

// ─── Base styles ────────────────────────────────────────────────────────────
const BASE_STYLES = `
<style>
  @import url('https://fonts.googleapis.com/css2?family=Nunito:wght@400;600;700&display=swap');
  * { margin:0; padding:0; box-sizing:border-box; }
  body { font-family:'Nunito',Arial,sans-serif; background:#f0e8f8; color:#321d47; }
  .wrap { max-width:600px; margin:0 auto; padding:32px 16px; }
  .card { background:#fff; border-radius:24px; overflow:hidden; box-shadow:0 8px 32px rgba(100,50,150,0.15); }
  .header { background:linear-gradient(135deg,#b06fd0,#8090e0,#80b8f0); padding:36px 32px; text-align:center; }
  .header-logo { font-family:Arial,sans-serif; font-size:28px; font-weight:900; color:white; letter-spacing:4px; margin-bottom:4px; }
  .header-sub { color:rgba(255,255,255,0.8); font-size:13px; letter-spacing:2px; }
  .body { padding:36px 32px; }
  .greeting { font-size:20px; font-weight:700; color:#321d47; margin-bottom:16px; }
  .text { font-size:15px; color:#5a4a6a; line-height:1.7; margin-bottom:16px; }
  .btn-wrap { text-align:center; margin:28px 0; }
  .btn { display:inline-block; padding:14px 40px; background:linear-gradient(135deg,#b06fd0,#80b8f0); color:white; text-decoration:none; border-radius:30px; font-weight:700; font-size:15px; letter-spacing:0.5px; }
  .fallback-url { background:#f8f4ff; border-radius:10px; padding:12px 16px; font-size:12px; color:#7a5a9a; word-break:break-all; margin:16px 0; }
  .divider { height:1px; background:linear-gradient(90deg,transparent,rgba(176,111,208,0.3),transparent); margin:24px 0; }
  .footer { padding:24px 32px; text-align:center; background:#faf8ff; }
  .footer-text { font-size:12px; color:#9a8aaa; line-height:1.6; }
  .footer-text a { color:#b06fd0; text-decoration:none; }
  .warning-box { background:#fff3cd; border:1px solid #ffc107; border-radius:10px; padding:12px 16px; font-size:13px; color:#856404; margin:16px 0; }
  .success-box { background:#e8f5e9; border:1px solid #a5d6a7; border-radius:10px; padding:12px 16px; font-size:13px; color:#1b5e20; margin:16px 0; }
  @media (max-width:480px) { .body,.footer { padding:24px 20px; } }
</style>`;

// ─── Templates ────────────────────────────────────────────────────────────────
const getEmailTemplate = (template, data) => {
  const year = data.year || new Date().getFullYear();

  switch (template) {
    // ── Email Verification ──────────────────────────────────────────────────
    case 'emailVerification':
      return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">${BASE_STYLES}</head><body>
        <div class="wrap"><div class="card">
          <div class="header">
            <div class="header-logo">LEARNOVE</div>
            <div class="header-sub">online &amp; physical · unified university</div>
          </div>
          <div class="body">
            <div class="greeting">Welcome, ${data.name}! 🎉</div>
            <p class="text">You're almost there! Please verify your email address to activate your Learnove account and start your learning journey.</p>
            <div class="btn-wrap"><a href="${data.verificationUrl}" class="btn">✅ Verify My Email</a></div>
            <p class="text" style="text-align:center;font-size:13px">Or copy and paste this link into your browser:</p>
            <div class="fallback-url">${data.verificationUrl}</div>
            <div class="warning-box">⏰ This verification link expires in <strong>24 hours</strong>. If it expires, you can request a new one from the sign-in page.</div>
            <div class="divider"></div>
            <p class="text" style="font-size:13px;color:#9a8aaa">If you didn't create a Learnove account, you can safely ignore this email.</p>
          </div>
          <div class="footer">
            <p class="footer-text">© ${year} Learnove · <a href="${process.env.FRONTEND_URL}/pages/privacy.html">Privacy Policy</a> · <a href="${process.env.FRONTEND_URL}/pages/terms.html">Terms of Service</a><br>This is an automated message, please do not reply directly.</p>
          </div>
        </div></div>
      </body></html>`;

    // ── Password Reset ──────────────────────────────────────────────────────
    case 'passwordReset':
      return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">${BASE_STYLES}</head><body>
        <div class="wrap"><div class="card">
          <div class="header">
            <div class="header-logo">LEARNOVE</div>
            <div class="header-sub">Password Reset Request</div>
          </div>
          <div class="body">
            <div class="greeting">Hi ${data.name},</div>
            <p class="text">We received a request to reset the password for your Learnove account. Click the button below to choose a new password.</p>
            <div class="btn-wrap"><a href="${data.resetUrl}" class="btn">🔐 Reset My Password</a></div>
            <p class="text" style="text-align:center;font-size:13px">Or copy this link:</p>
            <div class="fallback-url">${data.resetUrl}</div>
            <div class="warning-box">⏰ This link expires in <strong>10 minutes</strong> for security reasons.</div>
            <div class="divider"></div>
            <p class="text" style="font-size:13px;color:#9a8aaa">If you didn't request a password reset, please ignore this email — your password remains unchanged. If you're concerned, contact our support team.</p>
          </div>
          <div class="footer">
            <p class="footer-text">© ${year} Learnove · <a href="#">Support</a> · <a href="${process.env.FRONTEND_URL}/pages/privacy.html">Privacy Policy</a><br>This is an automated security email.</p>
          </div>
        </div></div>
      </body></html>`;

    // ── Welcome (after email verified) ─────────────────────────────────────
    case 'welcome':
      return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">${BASE_STYLES}</head><body>
        <div class="wrap"><div class="card">
          <div class="header">
            <div class="header-logo">LEARNOVE</div>
            <div class="header-sub">Your journey begins now 🚀</div>
          </div>
          <div class="body">
            <div class="greeting">You're in, ${data.name}! 🎓</div>
            <p class="text">Your email has been verified and your Learnove account is fully active. Welcome to a community where physical and online learning unite.</p>
            <div class="success-box">✅ Your account is now verified and ready to use!</div>
            <div class="btn-wrap"><a href="${data.dashboardUrl || process.env.FRONTEND_URL + '/pages/dashboard.html'}" class="btn">🎯 Go to My Dashboard</a></div>
            <div class="divider"></div>
            <p class="text" style="font-size:13px;text-align:center">Questions? We're here at <a href="mailto:support@learnove.com" style="color:#b06fd0;font-weight:700;">support@learnove.com</a></p>
          </div>
          <div class="footer"><p class="footer-text">© ${year} Learnove. All rights reserved.</p></div>
        </div></div>
      </body></html>`;

    default:
      return `<p>${data.message || 'A message from Learnove'}</p>`;
  }
};