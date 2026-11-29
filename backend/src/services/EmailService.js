import { Resend } from 'resend';
import { logger } from '../config/logger.js';
import { config } from '../config/environment.js';

const escapeHtml = (str) => {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
};

export class EmailService {
    constructor(emailConfig = {}) {
        this.apiKey = typeof emailConfig.apiKey === 'string' ? emailConfig.apiKey.trim() : (process.env.RESEND_API_KEY || '').trim();
        this.from = (emailConfig.from || process.env.EMAIL_FROM || 'Global Fit Ulttra <onboarding@resend.dev>').trim();
        this.frontendUrl = (emailConfig.frontendUrl || process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/$/, '');

        // Build the backend base URL from KEEP_ALIVE_URL origin, falling back to localhost
        const keepAliveUrl = process.env.KEEP_ALIVE_URL || '';
        try {
            this.apiBaseUrl = keepAliveUrl ? new URL(keepAliveUrl).origin + '/api/v1' : 'http://localhost:4000/api/v1';
        } catch {
            this.apiBaseUrl = 'http://localhost:4000/api/v1';
        }

        // Warn at startup if no key is set or using placeholder
        const isPlaceholder = !this.apiKey || this.apiKey.includes('your_api_key') || this.apiKey === 're_your_api_key_here';
        if (isPlaceholder) {
            logger.warn('⚠️  RESEND_API_KEY is not set or using placeholder — emails will be logged to console only (dev fallback). Replace RESEND_API_KEY in .env with your real Resend API key to deliver live emails.');
            this.resend = null;
        } else {
            this.resend = new Resend(this.apiKey);
            logger.info('✅ Resend email client initialized', { from: this.from });
        }
    }

    /**
     * Resolves the effective 'from' address.
     * If using an unverified dummy domain like 'yourdomain.com' or 'globalfit.com' without custom DNS,
     * defaults to Resend's verified testing address 'onboarding@resend.dev'.
     */
    _resolveFrom() {
        const from = (this.from || process.env.EMAIL_FROM || config.email?.from || '').trim();
        if (!from || from.includes('yourdomain.com') || from.includes('globalfit.com')) {
            return 'Global Fit Ulttra <onboarding@resend.dev>';
        }
        return from;
    }

    /**
     * Core send method.
     * - If RESEND_API_KEY is set  → attempts real dispatch via Resend; in dev, logs errors but doesn't throw.
     * - If RESEND_API_KEY is missing → logs to console and returns { success: true, mode: 'console' }.
     */
    async sendMail({ to, subject, text, html, cc, bcc, replyTo, reply_to, attachments, headers, tags }) {
        const isDev = config.server?.isDev || config.server?.isTest || process.env.NODE_ENV !== 'production';

        const isPlaceholder = !this.apiKey || this.apiKey.includes('your_api_key') || this.apiKey === 're_your_api_key_here';

        if (!this.resend && this.apiKey && !isPlaceholder) {
            this.resend = new Resend(this.apiKey);
        }

        // No API key → dev console fallback
        if (!this.resend) {
            const preview = typeof html === 'string' ? html.replace(/<[^>]+>/g, '') : (text || '');
            logger.info('📧 [DEV EMAIL — not sent] Check your server console for the link', {
                to,
                subject,
                body: preview.substring(0, 500),
            });
            return { success: true, mode: 'console', to, subject };
        }

        const effectiveFrom = this._resolveFrom();
        const payload = {
            from: effectiveFrom,
            to: Array.isArray(to) ? to : [to],
            subject,
        };

        if (html) payload.html = html;
        if (text) payload.text = text;
        if (cc) payload.cc = Array.isArray(cc) ? cc : [cc];
        if (bcc) payload.bcc = Array.isArray(bcc) ? bcc : [bcc];
        if (replyTo || reply_to) payload.replyTo = replyTo || reply_to;
        if (headers) payload.headers = headers;
        if (tags) payload.tags = tags;

        if (attachments && Array.isArray(attachments)) {
            payload.attachments = attachments.map((att) => {
                const item = { filename: att.filename || att.name };
                if (att.content) item.content = att.content;
                if (att.path) item.path = att.path;
                return item;
            });
        }

        try {
            const { data, error } = await this.resend.emails.send(payload);

            if (error) {
                logger.error('❌ Resend API rejected the email', {
                    to: payload.to,
                    subject,
                    from: effectiveFrom,
                    errorCode: error.name,
                    errorMessage: error.message,
                    errorFull: JSON.stringify(error),
                });

                if (!isDev) {
                    throw new Error(`Resend error: ${error.message || JSON.stringify(error)}`);
                }
                return { success: false, mode: 'resend-failed', error: error.message || error };
            }

            logger.info('✅ Email sent via Resend', { to: payload.to, subject, messageId: data?.id });
            return { success: true, mode: 'resend', id: data?.id };

        } catch (err) {
            logger.error('❌ Resend email dispatch threw an exception', {
                to,
                subject,
                from: effectiveFrom,
                error: err.message,
            });
            if (!isDev) {
                throw err;
            }
            return { success: false, mode: 'resend-error', error: err.message };
        }
    }

    // Alias
    async sendEmail(options) {
        return this.sendMail(options);
    }

    async sendVerificationEmail(email, token) {
        const verificationUrl = `${this.apiBaseUrl}/auth/verify-email?token=${encodeURIComponent(token)}`;
        const subject = 'Verify your Global Fit Ulttra email address';
        const text = [
            'Welcome to Global Fit Ulttra!',
            '',
            'Please verify your email address by clicking the link below:',
            verificationUrl,
            '',
            'This link will expire in 24 hours.',
            'If you did not create an account, you can safely ignore this email.',
        ].join('\n');
        const html = `
<div style="font-family:sans-serif;max-width:600px;margin:0 auto">
  <h2>Welcome to Global Fit Ulttra!</h2>
  <p>Please verify your email address by clicking the button below:</p>
  <p><a href="${verificationUrl}" style="background:#2563eb;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;display:inline-block">Verify Email</a></p>
  <p style="color:#666;font-size:13px">Or copy this link: <a href="${verificationUrl}">${verificationUrl}</a></p>
  <p style="color:#666;font-size:13px">This link expires in 24 hours.</p>
</div>`;

        return this.sendMail({ to: email, subject, text, html });
    }

    async sendMagicLink(email, token) {
        const magicLinkUrl = `${this.apiBaseUrl}/auth/magic-link/callback?token=${encodeURIComponent(token)}`;
        const subject = 'Your Global Fit Ulttra magic login link';
        const text = [
            'Hello,',
            '',
            'You requested a passwordless login link for Global Fit Ulttra.',
            '',
            'Click the link below to sign in:',
            magicLinkUrl,
            '',
            'This link is valid for 15 minutes and can only be used once.',
            'If you did not request this, you can safely ignore this email.',
        ].join('\n');
        const html = `
<div style="font-family:sans-serif;max-width:600px;margin:0 auto">
  <h2>Your magic login link</h2>
  <p>Click the button below to sign into your Global Fit Ulttra account:</p>
  <p><a href="${magicLinkUrl}" style="background:#2563eb;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;display:inline-block">Sign In</a></p>
  <p style="color:#666;font-size:13px">Or copy this link: <a href="${magicLinkUrl}">${magicLinkUrl}</a></p>
  <p style="color:#666;font-size:13px">This link is valid for 15 minutes and can only be used once.</p>
</div>`;

        return this.sendMail({ to: email, subject, text, html });
    }

    async sendPasswordReset(emailOrOptions, maybeToken, maybeOptions = {}) {
        let email = emailOrOptions;
        let token = maybeToken;
        let options = maybeOptions;
        if (typeof emailOrOptions === 'object' && emailOrOptions !== null) {
            email = emailOrOptions.email || emailOrOptions.to;
            token = emailOrOptions.token || maybeToken;
            options = emailOrOptions;
        }
        token = token || '';

        const name = options?.name || options?.firstName || '';
        const greeting = name ? `Hello ${escapeHtml(name)},` : 'Hello,';
        const plainGreeting = name ? `Hello ${name},` : 'Hello,';

        const resetUrl = `${this.frontendUrl}/reset-password?token=${encodeURIComponent(token)}`;
        const subject = 'Reset your Global Fit Ulttra password';
        const text = [
            plainGreeting,
            '',
            'We received a request to reset your password for your Global Fit Ulttra account.',
            '',
            'Click the link below to set a new password:',
            resetUrl,
            '',
            'This link is valid for 1 hour.',
            'If you did not request this, please ignore this email — your password will not be changed.',
        ].join('\n');
        const html = `
<div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:8px">
  <h2 style="color:#1e293b;margin-top:0;margin-bottom:16px">Reset your password</h2>
  <p style="color:#334155;font-size:15px;line-height:1.5">${greeting}</p>
  <p style="color:#334155;font-size:15px;line-height:1.5">We received a request to reset your password for your Global Fit Ulttra account. Click the button below to set a new password:</p>
  <div style="margin:20px 0">
    <a href="${resetUrl}" style="background:#dc2626;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;display:inline-block;font-weight:600">Reset Password</a>
  </div>
  <p style="color:#666;font-size:13px;line-height:1.5">Or copy this link: <a href="${resetUrl}" style="color:#2563eb;word-break:break-all">${resetUrl}</a></p>
  <p style="color:#666;font-size:13px;line-height:1.5">This link is valid for 1 hour. If you did not request this, ignore this email.</p>
  <hr style="margin:24px 0;border:none;border-top:1px solid #e2e8f0">
  <p style="color:#94a3b8;font-size:12px;margin:0">Global Fit Ulttra Security Team</p>
</div>`;

        return this.sendMail({ to: email, subject, text, html });
    }

    /**
     * Send password changed confirmation security alert (no login token)
     */
    async sendPasswordChangedNotification(email, details = {}) {
        const name = details.name || details.firstName || 'there';
        const time = details.time ? new Date(details.time).toUTCString() : new Date().toUTCString();
        const ip = details.ipAddress || details.clientIp || 'Unknown IP';
        const device = details.device || details.userAgent || 'Unknown device';

        const safeName = escapeHtml(name);
        const safeTime = escapeHtml(time);
        const safeIp = escapeHtml(ip);
        const safeDevice = escapeHtml(device);

        const subject = 'Security Alert: Your Global Fit Ulttra Password Was Changed';
        const text = [
            `Hello ${name},`,
            '',
            'Your Global Fit Ulttra account password was successfully changed.',
            '',
            `Date & Time: ${time}`,
            `Device / Browser: ${device}`,
            `IP Address: ${ip}`,
            '',
            'If you made this change, no further action is required.',
            'If you did not change your password, please contact our security team immediately to protect your account.',
            '',
            'Best regards,',
            'The Global Fit Ulttra Security Team',
        ].join('\n');

        const html = `
<div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:8px">
  <h2 style="color:#1e293b;margin-top:0;margin-bottom:16px">Password Changed Successfully</h2>
  <p style="color:#334155;font-size:15px;line-height:1.5">Hello <strong>${safeName}</strong>,</p>
  <p style="color:#334155;font-size:15px;line-height:1.5">Your Global Fit Ulttra account password was successfully changed. If you made this change, no further action is required.</p>
  <div style="background:#f8fafc;padding:16px;border-radius:6px;margin:20px 0;border-left:4px solid #10b981">
    <p style="margin:4px 0;color:#475569;font-size:14px"><strong>Date &amp; Time:</strong> ${safeTime}</p>
    <p style="margin:4px 0;color:#475569;font-size:14px"><strong>Device / Browser:</strong> ${safeDevice}</p>
    <p style="margin:4px 0;color:#475569;font-size:14px"><strong>IP Address:</strong> ${safeIp}</p>
  </div>
  <p style="color:#dc2626;font-size:13px;line-height:1.5"><strong>Notice:</strong> If you did NOT initiate this password reset, please contact support immediately.</p>
  <hr style="margin:24px 0;border:none;border-top:1px solid #e2e8f0">
  <p style="color:#94a3b8;font-size:12px;margin:0">Global Fit Ulttra Security Team</p>
</div>`;

        return this.sendMail({ to: email, subject, text, html });
    }

    /**
     * Send email verified confirmation (no login token)
     */
    async sendEmailVerifiedNotification(email, details = {}) {
        const name = details.name || details.firstName || 'there';
        const safeName = escapeHtml(name);
        const subject = 'Your Global Fit Ulttra Email Address Is Verified';
        const text = [
            `Hello ${name},`,
            '',
            'Your email address has been successfully verified on Global Fit Ulttra.',
            '',
            'You now have full access to your account and platform features.',
            '',
            'Best regards,',
            'The Global Fit Ulttra Team',
        ].join('\n');

        const html = `
<div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:8px">
  <h2 style="color:#1e293b;margin-top:0;margin-bottom:16px">Email Verified Successfully</h2>
  <p style="color:#334155;font-size:15px;line-height:1.5">Hello <strong>${safeName}</strong>,</p>
  <p style="color:#334155;font-size:15px;line-height:1.5">Your email address has been successfully verified on Global Fit Ulttra.</p>
  <div style="background:#f8fafc;padding:16px;border-radius:6px;margin:20px 0;border-left:4px solid #10b981">
    <p style="margin:4px 0;color:#475569;font-size:14px"><strong>Account Email:</strong> ${escapeHtml(email)}</p>
    <p style="margin:4px 0;color:#475569;font-size:14px"><strong>Status:</strong> Verified</p>
  </div>
  <hr style="margin:24px 0;border:none;border-top:1px solid #e2e8f0">
  <p style="color:#94a3b8;font-size:12px;margin:0">The Global Fit Ulttra Team</p>
</div>`;

        return this.sendMail({ to: email, subject, text, html });
    }

    async sendInvitationEmail(email, orgName, token) {
        const inviteUrl = `${this.frontendUrl}/invite/accept?token=${encodeURIComponent(token)}`;
        const subject = `You've been invited to join ${orgName} on Global Fit Ulttra`;
        const text = [
            'Hello,',
            '',
            `You have been invited to join the organization "${orgName}" on Global Fit Ulttra.`,
            '',
            'Accept your invitation here:',
            inviteUrl,
            '',
            'This invitation expires in 7 days.',
            'If you were not expecting this invitation, you can safely ignore this email.',
        ].join('\n');
        const html = `
<div style="font-family:sans-serif;max-width:600px;margin:0 auto">
  <h2>You're invited!</h2>
  <p>You have been invited to join <strong>${orgName}</strong> on Global Fit Ulttra.</p>
  <p><a href="${inviteUrl}" style="background:#2563eb;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;display:inline-block">Accept Invitation</a></p>
  <p style="color:#666;font-size:13px">Or copy this link: <a href="${inviteUrl}">${inviteUrl}</a></p>
  <p style="color:#666;font-size:13px">This invitation expires in 7 days. If you were not expecting this, ignore this email.</p>
  <hr style="margin:24px 0;border:none;border-top:1px solid #eee">
  <p style="color:#999;font-size:12px">Invitation token (for API use): <code>${token}</code></p>
</div>`;

        return this.sendMail({ to: email, subject, text, html });
    }

    /**
     * Send login notification email (security notice without login tokens)
     */
    async sendLoginNotification(email, details = {}) {
        const name = details.name || details.firstName || 'there';
        const time = details.time ? new Date(details.time).toUTCString() : new Date().toUTCString();
        const ip = details.ipAddress || details.clientIp || 'Unknown IP';
        const device = details.device || details.userAgent || 'Unknown device';

        const safeName = escapeHtml(name);
        const safeTime = escapeHtml(time);
        const safeIp = escapeHtml(ip);
        const safeDevice = escapeHtml(device);

        const subject = 'Security Alert: New Login to Global Fit Ulttra';
        const text = [
            `Hello ${name},`,
            '',
            'We detected a new login to your Global Fit Ulttra account.',
            '',
            `Date & Time: ${time}`,
            `Device / Browser: ${device}`,
            `IP Address: ${ip}`,
            '',
            'If this was you, you can safely ignore this email.',
            'If you did not initiate this login, please reset your password immediately or contact our support team.',
            '',
            'Best regards,',
            'The Global Fit Ulttra Team',
        ].join('\n');

        const html = `
<div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:8px">
  <h2 style="color:#1e293b;margin-top:0;margin-bottom:16px">New Login Detected</h2>
  <p style="color:#334155;font-size:15px;line-height:1.5">Hello <strong>${safeName}</strong>,</p>
  <p style="color:#334155;font-size:15px;line-height:1.5">We detected a new login to your Global Fit Ulttra account. If this was you, no action is needed.</p>
  <div style="background:#f8fafc;padding:16px;border-radius:6px;margin:20px 0;border-left:4px solid #2563eb">
    <p style="margin:4px 0;color:#475569;font-size:14px"><strong>Date &amp; Time:</strong> ${safeTime}</p>
    <p style="margin:4px 0;color:#475569;font-size:14px"><strong>Device / Browser:</strong> ${safeDevice}</p>
    <p style="margin:4px 0;color:#475569;font-size:14px"><strong>IP Address:</strong> ${safeIp}</p>
  </div>
  <p style="color:#64748b;font-size:13px;line-height:1.5">If you did not authorize this login, please change your password immediately or contact our security team.</p>
  <hr style="margin:24px 0;border:none;border-top:1px solid #e2e8f0">
  <p style="color:#94a3b8;font-size:12px;margin:0">Global Fit Ulttra Security Team</p>
</div>`;

        return this.sendMail({ to: email, subject, text, html });
    }

    /**
     * Send registration notification email (welcome notice without login tokens)
     */
    async sendRegistrationNotification(email, details = {}) {
        const name = details.name || details.firstName || 'there';
        const time = details.time ? new Date(details.time).toUTCString() : new Date().toUTCString();

        const safeName = escapeHtml(name);
        const safeTime = escapeHtml(time);
        const safeEmail = escapeHtml(email);

        const subject = 'Welcome to Global Fit Ulttra - Account Registered';
        const text = [
            `Hello ${name},`,
            '',
            'Welcome to Global Fit Ulttra! Your account has been successfully created.',
            '',
            `Account Email: ${email}`,
            `Registration Date: ${time}`,
            '',
            'Thank you for joining Global Fit Ulttra. You can now access your financial dashboard and market tools.',
            '',
            'Best regards,',
            'The Global Fit Ulttra Team',
        ].join('\n');

        const html = `
<div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:8px">
  <h2 style="color:#1e293b;margin-top:0;margin-bottom:16px">Welcome to Global Fit Ulttra!</h2>
  <p style="color:#334155;font-size:15px;line-height:1.5">Hello <strong>${safeName}</strong>,</p>
  <p style="color:#334155;font-size:15px;line-height:1.5">Thank you for joining Global Fit Ulttra! Your account has been registered successfully.</p>
  <div style="background:#f8fafc;padding:16px;border-radius:6px;margin:20px 0;border-left:4px solid #10b981">
    <p style="margin:4px 0;color:#475569;font-size:14px"><strong>Account Email:</strong> ${safeEmail}</p>
    <p style="margin:4px 0;color:#475569;font-size:14px"><strong>Registration Date:</strong> ${safeTime}</p>
  </div>
  <p style="color:#64748b;font-size:13px;line-height:1.5">You can now explore real-time financial orchestration, build custom watchlists, and manage alerts.</p>
  <hr style="margin:24px 0;border:none;border-top:1px solid #e2e8f0">
  <p style="color:#94a3b8;font-size:12px;margin:0">The Global Fit Ulttra Team</p>
</div>`;

        return this.sendMail({ to: email, subject, text, html });
    }

    // Alias for registration notification
    async sendRegistrationEmail(email, details = {}) {
        return this.sendRegistrationNotification(email, details);
    }

    /**
     * Send logout notification email (session termination alert without login tokens)
     */
    async sendLogoutNotification(email, details = {}) {
        const name = details.name || details.firstName || 'there';
        const time = details.time ? new Date(details.time).toUTCString() : new Date().toUTCString();
        const ip = details.ipAddress || details.clientIp || 'Unknown IP';
        const device = details.device || details.userAgent || 'Unknown device';

        const safeName = escapeHtml(name);
        const safeTime = escapeHtml(time);
        const safeIp = escapeHtml(ip);
        const safeDevice = escapeHtml(device);

        const subject = 'Logout Notification - Global Fit Ulttra';
        const text = [
            `Hello ${name},`,
            '',
            'You have successfully logged out of your Global Fit Ulttra account.',
            '',
            `Date & Time: ${time}`,
            `Device / Browser: ${device}`,
            `IP Address: ${ip}`,
            '',
            'If you initiated this logout, no action is required.',
            'If you did not log out, please sign in and check your active sessions immediately.',
            '',
            'Best regards,',
            'The Global Fit Ulttra Team',
        ].join('\n');

        const html = `
<div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:8px">
  <h2 style="color:#1e293b;margin-top:0;margin-bottom:16px">Account Logged Out</h2>
  <p style="color:#334155;font-size:15px;line-height:1.5">Hello <strong>${safeName}</strong>,</p>
  <p style="color:#334155;font-size:15px;line-height:1.5">You have successfully logged out of your Global Fit Ulttra account.</p>
  <div style="background:#f8fafc;padding:16px;border-radius:6px;margin:20px 0;border-left:4px solid #64748b">
    <p style="margin:4px 0;color:#475569;font-size:14px"><strong>Date &amp; Time:</strong> ${safeTime}</p>
    <p style="margin:4px 0;color:#475569;font-size:14px"><strong>Device / Browser:</strong> ${safeDevice}</p>
    <p style="margin:4px 0;color:#475569;font-size:14px"><strong>IP Address:</strong> ${safeIp}</p>
  </div>
  <p style="color:#64748b;font-size:13px;line-height:1.5">If you initiated this logout, no further action is needed. If you did not log out, please log back in and review your account security.</p>
  <hr style="margin:24px 0;border:none;border-top:1px solid #e2e8f0">
  <p style="color:#94a3b8;font-size:12px;margin:0">Global Fit Ulttra Security Team</p>
</div>`;

        return this.sendMail({ to: email, subject, text, html });
    }

    /**
     * Unified reusable auth notification helper
     */
    async sendAuthNotification(email, options = {}) {
        const { eventType = 'login', ...details } = options;
        if (eventType === 'register') {
            return this.sendRegistrationNotification(email, details);
        }
        if (eventType === 'logout') {
            return this.sendLogoutNotification(email, details);
        }
        return this.sendLoginNotification(email, details);
    }

    async sendSecurityNotification(email, options = {}) {
        return this.sendAuthNotification(email, options);
    }
}

export const emailService = new EmailService();
export default EmailService;
