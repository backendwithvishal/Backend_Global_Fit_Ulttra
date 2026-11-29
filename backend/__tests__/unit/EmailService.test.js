import { jest } from '@jest/globals';
import { EmailService } from '../../src/services/EmailService.js';

describe('EmailService (Resend)', () => {
    let emailService;
    let mockSend;

    beforeEach(() => {
        mockSend = jest.fn();
        emailService = new EmailService({
            apiKey: 'mock-key', // gitleaks:allow
            from: 'Test App <test@example.com>',
            frontendUrl: 'http://localhost:5173',
        });
        emailService.resend = {
            emails: {
                send: mockSend,
            },
        };
    });

    afterEach(() => {
        jest.clearAllMocks();
    });

    test('initializes with provided configuration', () => {
        expect(emailService.apiKey).toBe('mock-key');
        expect(emailService.from).toBe('Test App <test@example.com>');
        expect(emailService.frontendUrl).toBe('http://localhost:5173');
    });

    test('sendMail sends email successfully via Resend', async () => {
        mockSend.mockResolvedValueOnce({
            data: { id: 'msg_resend_123' },
            error: null,
        });

        const result = await emailService.sendMail({
            to: 'user@example.com',
            subject: 'Hello from Resend',
            html: '<p>Hello</p>',
            text: 'Hello',
        });

        expect(mockSend).toHaveBeenCalledWith({
            from: 'Test App <test@example.com>',
            to: ['user@example.com'],
            subject: 'Hello from Resend',
            html: '<p>Hello</p>',
            text: 'Hello',
        });
        expect(result).toEqual({ success: true, mode: 'resend', id: 'msg_resend_123' });
    });

    test('sendMail maps attachments, cc, bcc, and replyTo correctly', async () => {
        mockSend.mockResolvedValueOnce({
            data: { id: 'msg_resend_456' },
            error: null,
        });

        await emailService.sendMail({
            to: ['user1@example.com', 'user2@example.com'],
            subject: 'Monthly Report',
            html: '<p>Report attached</p>',
            cc: 'manager@example.com',
            bcc: ['audit@example.com'],
            replyTo: 'support@example.com',
            attachments: [
                { filename: 'report.pdf', content: Buffer.from('dummy-pdf') },
            ],
        });

        expect(mockSend).toHaveBeenCalledWith(expect.objectContaining({
            from: 'Test App <test@example.com>',
            to: ['user1@example.com', 'user2@example.com'],
            cc: ['manager@example.com'],
            bcc: ['audit@example.com'],
            replyTo: 'support@example.com',
            attachments: [{ filename: 'report.pdf', content: expect.any(Buffer) }],
        }));
    });

    test('sendMail handles Resend API errors gracefully in dev mode', async () => {
        mockSend.mockResolvedValueOnce({
            data: null,
            error: { message: 'Domain not verified' },
        });

        const result = await emailService.sendMail({
            to: 'user@example.com',
            subject: 'Test Error',
            html: '<p>Test</p>',
        });

        expect(result).toEqual({
            success: false,
            mode: 'resend-failed',
            error: 'Domain not verified',
        });
    });

    test('sendVerificationEmail constructs proper verification URL and sends email', async () => {
        mockSend.mockResolvedValueOnce({
            data: { id: 'msg_verify_1' },
            error: null,
        });

        const result = await emailService.sendVerificationEmail('newuser@example.com', 'test_token_abc');

        expect(mockSend).toHaveBeenCalledWith(expect.objectContaining({
            to: ['newuser@example.com'],
            subject: 'Verify your Global Fit Ulttra email address',
            html: expect.stringContaining('auth/verify-email?token=test_token_abc'),
        }));
        expect(result.success).toBe(true);
    });

    test('sendMagicLink constructs single-use login link and sends email', async () => {
        mockSend.mockResolvedValueOnce({
            data: { id: 'msg_magic_1' },
            error: null,
        });

        const result = await emailService.sendMagicLink('magic@example.com', 'magic_token_xyz');

        expect(mockSend).toHaveBeenCalledWith(expect.objectContaining({
            to: ['magic@example.com'],
            subject: 'Your Global Fit Ulttra magic login link',
            html: expect.stringContaining('auth/magic-link/callback?token=magic_token_xyz'),
        }));
        expect(result.success).toBe(true);
    });

    test('sendPasswordReset constructs reset URL and sends email', async () => {
        mockSend.mockResolvedValueOnce({
            data: { id: 'msg_reset_1' },
            error: null,
        });

        const result = await emailService.sendPasswordReset('user@example.com', 'reset_token_789');

        expect(mockSend).toHaveBeenCalledWith(expect.objectContaining({
            to: ['user@example.com'],
            subject: 'Reset your Global Fit Ulttra password',
            html: expect.stringContaining('reset-password?token=reset_token_789'),
        }));
        expect(result.success).toBe(true);
    });

    test('sendInvitationEmail constructs invitation URL and sends email', async () => {
        mockSend.mockResolvedValueOnce({
            data: { id: 'msg_invite_1' },
            error: null,
        });

        const result = await emailService.sendInvitationEmail('teammate@example.com', 'Acme Corp', 'invite_token_111');

        expect(mockSend).toHaveBeenCalledWith(expect.objectContaining({
            to: ['teammate@example.com'],
            subject: 'You\'ve been invited to join Acme Corp on Global Fit Ulttra',
            html: expect.stringContaining('invite/accept?token=invite_token_111'),
        }));
        expect(result.success).toBe(true);
    });

    test('sendMail falls back to dev console when no resend client configured', async () => {
        const unconfiguredService = new EmailService({ apiKey: '' });
        const result = await unconfiguredService.sendMail({
            to: 'local@example.com',
            subject: 'Dev Log Only',
            text: 'Hello console',
        });

        // mode should be 'console', success true, subject/to passed through
        expect(result.success).toBe(true);
        expect(result.mode).toBe('console');
    });

    test('sendLoginNotification sends login security alert without login tokens', async () => {
        mockSend.mockResolvedValueOnce({
            data: { id: 'msg_login_1' },
            error: null,
        });

        const result = await emailService.sendLoginNotification('user@example.com', {
            name: 'Alice Smith',
            ipAddress: '192.168.1.100',
            device: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
            time: new Date('2026-11-29T10:00:00Z'),
        });

        expect(mockSend).toHaveBeenCalledWith(expect.objectContaining({
            to: ['user@example.com'],
            subject: 'Security Alert: New Login to Global Fit Ulttra',
            html: expect.stringContaining('Alice Smith'),
            text: expect.stringContaining('192.168.1.100'),
        }));
        // Verify absolutely NO token is sent
        const sentPayload = mockSend.mock.calls[0][0];
        expect(sentPayload.html).not.toMatch(/token/i);
        expect(sentPayload.text).not.toMatch(/token/i);
        expect(result.success).toBe(true);
    });

    test('sendRegistrationNotification sends welcome notification without login tokens', async () => {
        mockSend.mockResolvedValueOnce({
            data: { id: 'msg_reg_1' },
            error: null,
        });

        const result = await emailService.sendRegistrationNotification('newbie@example.com', {
            name: 'Bob Johnson',
            time: new Date('2026-11-29T10:00:00Z'),
        });

        expect(mockSend).toHaveBeenCalledWith(expect.objectContaining({
            to: ['newbie@example.com'],
            subject: 'Welcome to Global Fit Ulttra - Account Registered',
            html: expect.stringContaining('Bob Johnson'),
            text: expect.stringContaining('newbie@example.com'),
        }));
        // Verify absolutely NO login token is sent
        const sentPayload = mockSend.mock.calls[0][0];
        expect(sentPayload.html).not.toMatch(/token/i);
        expect(sentPayload.text).not.toMatch(/token/i);
        expect(result.success).toBe(true);
    });

    test('sendRegistrationEmail alias works identically to sendRegistrationNotification', async () => {
        mockSend.mockResolvedValueOnce({
            data: { id: 'msg_reg_2' },
            error: null,
        });

        const result = await emailService.sendRegistrationEmail('alias@example.com', {
            name: 'Alias User',
        });

        expect(mockSend).toHaveBeenCalledWith(expect.objectContaining({
            to: ['alias@example.com'],
            subject: 'Welcome to Global Fit Ulttra - Account Registered',
        }));
        expect(result.success).toBe(true);
    });

    test('sendLogoutNotification sends logout alert without login tokens', async () => {
        mockSend.mockResolvedValueOnce({
            data: { id: 'msg_logout_1' },
            error: null,
        });

        const result = await emailService.sendLogoutNotification('user@example.com', {
            name: 'Alice Smith',
            ipAddress: '192.168.1.100',
            device: 'Chrome / Windows',
        });

        expect(mockSend).toHaveBeenCalledWith(expect.objectContaining({
            to: ['user@example.com'],
            subject: 'Logout Notification - Global Fit Ulttra',
            html: expect.stringContaining('Alice Smith'),
            text: expect.stringContaining('Chrome / Windows'),
        }));
        // Verify absolutely NO token is sent
        const sentPayload = mockSend.mock.calls[0][0];
        expect(sentPayload.html).not.toMatch(/token/i);
        expect(sentPayload.text).not.toMatch(/token/i);
        expect(result.success).toBe(true);
    });

    test('login, registration, and logout notifications handle empty details gracefully', async () => {
        mockSend.mockResolvedValue({
            data: { id: 'msg_fallback_1' },
            error: null,
        });

        await emailService.sendLoginNotification('test@example.com');
        await emailService.sendRegistrationNotification('test@example.com');
        await emailService.sendLogoutNotification('test@example.com');

        expect(mockSend).toHaveBeenCalledTimes(3);
    });

    test('escapes user-provided values in HTML to prevent HTML injection', async () => {
        mockSend.mockResolvedValueOnce({
            data: { id: 'msg_escape_1' },
            error: null,
        });

        await emailService.sendLoginNotification('victim@example.com', {
            name: '<script>alert("xss")</script>',
            device: 'Mozilla/5.0 <img src=x onerror=alert(1)>',
            ipAddress: '<b>127.0.0.1</b>',
        });

        const sentPayload = mockSend.mock.calls[0][0];
        expect(sentPayload.html).not.toContain('<script>');
        expect(sentPayload.html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
        expect(sentPayload.html).not.toContain('<img src=x');
        expect(sentPayload.html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    });

    test('sendSecurityNotification dispatches register, login, and logout correctly', async () => {
        mockSend.mockResolvedValue({
            data: { id: 'msg_sec_1' },
            error: null,
        });

        await emailService.sendSecurityNotification('user@example.com', { eventType: 'register', name: 'Sam' });
        await emailService.sendSecurityNotification('user@example.com', { eventType: 'login', name: 'Sam' });
        await emailService.sendSecurityNotification('user@example.com', { eventType: 'logout', name: 'Sam' });

        expect(mockSend).toHaveBeenCalledTimes(3);
        expect(mockSend.mock.calls[0][0].subject).toContain('Welcome');
        expect(mockSend.mock.calls[1][0].subject).toContain('New Login');
        expect(mockSend.mock.calls[2][0].subject).toContain('Logout');
    });
});
