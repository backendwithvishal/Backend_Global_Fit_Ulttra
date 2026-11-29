import { jest } from '@jest/globals';
import { UserService } from '../../src/services/UserService.js';
import { AuthController } from '../../src/controllers/AuthController.js';

describe('Auth Email Notifications (Register, Login, Logout)', () => {
    let mockUserRepository;
    let mockEmailService;
    let userService;
    let authController;

    const mockUser = {
        _id: 'user_id_123',
        id: 'user_id_123',
        email: 'investor@example.com',
        firstName: 'Alex',
        lastName: 'Morgan',
        role: 'Member',
        subscriptionTier: 'Free',
        isActive: true,
        isTwoFactorEnabled: false,
        twoFactorBackupCodes: [],
        refreshTokens: [],
        activeSessions: [],
        loginHistory: [],
        comparePassword: jest.fn().mockResolvedValue(true),
        save: jest.fn().mockResolvedValue(true),
        toObject: function () {
            return {
                _id: this._id,
                email: this.email,
                firstName: this.firstName,
                lastName: this.lastName,
                role: this.role,
                subscriptionTier: this.subscriptionTier,
                isActive: this.isActive,
            };
        },
    };

    beforeEach(() => {
        mockUserRepository = {
            emailExists: jest.fn().mockResolvedValue(false),
            create: jest.fn().mockImplementation((data) => Promise.resolve({
                ...mockUser,
                ...data,
                _id: 'user_id_123',
                save: jest.fn().mockResolvedValue(true),
                toObject: () => ({ ...mockUser, ...data }),
            })),
            findById: jest.fn().mockResolvedValue(mockUser),
            findByEmail: jest.fn().mockResolvedValue(mockUser),
            findByEmailWithPassword: jest.fn().mockResolvedValue(mockUser),
            findByMagicToken: jest.fn().mockResolvedValue({
                ...mockUser,
                magicLoginExpires: new Date(Date.now() + 600000),
            }),
        };

        mockEmailService = {
            sendVerificationEmail: jest.fn().mockResolvedValue({ success: true }),
            sendRegistrationNotification: jest.fn().mockResolvedValue({ success: true, mode: 'resend' }),
            sendLoginNotification: jest.fn().mockResolvedValue({ success: true, mode: 'resend' }),
            sendLogoutNotification: jest.fn().mockResolvedValue({ success: true, mode: 'resend' }),
        };

        userService = new UserService({
            userRepository: mockUserRepository,
            emailService: mockEmailService,
        });

        authController = new AuthController({
            userService,
        });
    });

    afterEach(() => {
        jest.clearAllMocks();
    });

    test('Registration dispatches sendRegistrationNotification without login tokens', async () => {
        const result = await userService.createUser({
            email: 'newuser@example.com',
            firstName: 'Sarah',
            lastName: 'Connor',
            password: 'SecurePassword123!',
        });

        expect(result).toBeDefined();
        expect(mockEmailService.sendRegistrationNotification).toHaveBeenCalledTimes(1);

        const [email, details] = mockEmailService.sendRegistrationNotification.mock.calls[0];
        expect(email).toBe('newuser@example.com');
        expect(details.name).toBe('Sarah Connor');
        expect(details.firstName).toBe('Sarah');
        expect(details.time).toBeInstanceOf(Date);

        // Verify NO token was passed in details
        expect(details.token).toBeUndefined();
        expect(details.accessToken).toBeUndefined();
        expect(details.refreshToken).toBeUndefined();
    });

    test('Registration succeeds even if emailService.sendRegistrationNotification fails', async () => {
        mockEmailService.sendRegistrationNotification.mockRejectedValueOnce(new Error('Resend network outage'));

        const result = await userService.createUser({
            email: 'resilient@example.com',
            firstName: 'John',
            password: 'Password123!',
        });

        expect(result).toBeDefined();
        expect(result.user.email).toBe('resilient@example.com');
    });

    test('Login dispatches sendLoginNotification with client details and NO login tokens', async () => {
        const result = await userService.loginUser(
            'investor@example.com',
            'Password123!',
            null,
            '203.0.113.195',
            'Chrome/120.0 (Windows)'
        );

        expect(result).toBeDefined();
        expect(result.accessToken).toBeDefined();
        expect(mockEmailService.sendLoginNotification).toHaveBeenCalledTimes(1);

        const [email, details] = mockEmailService.sendLoginNotification.mock.calls[0];
        expect(email).toBe('investor@example.com');
        expect(details.name).toBe('Alex Morgan');
        expect(details.firstName).toBe('Alex');
        expect(details.ipAddress).toBe('203.0.113.195');
        expect(details.device).toBe('Chrome/120.0 (Windows)');
        expect(details.time).toBeInstanceOf(Date);

        // Verify NO login token was passed in details to email
        expect(details.token).toBeUndefined();
        expect(details.accessToken).toBeUndefined();
        expect(details.refreshToken).toBeUndefined();
    });

    test('Login does NOT send notification when MFA code is required and pending', async () => {
        const mfaUser = {
            ...mockUser,
            isTwoFactorEnabled: true,
            twoFactorSecret: 'JBSWY3DPEHPK3PXP',
        };
        mockUserRepository.findByEmailWithPassword.mockResolvedValueOnce(mfaUser);

        const result = await userService.loginUser('investor@example.com', 'Password123!', null);

        expect(result.mfaRequired).toBe(true);
        expect(mockEmailService.sendLoginNotification).not.toHaveBeenCalled();
    });

    test('Login succeeds even if emailService.sendLoginNotification fails', async () => {
        mockEmailService.sendLoginNotification.mockRejectedValueOnce(new Error('Resend rate limit'));

        const result = await userService.loginUser(
            'investor@example.com',
            'Password123!',
            null,
            '192.168.1.50',
            'Firefox'
        );

        expect(result).toBeDefined();
        expect(result.accessToken).toBeDefined();
    });

    test('Magic link login dispatches sendLoginNotification without tokens in details', async () => {
        const result = await userService.loginWithMagicLink(
            'valid_magic_token',
            '198.51.100.1',
            'Safari (Mac OS)'
        );

        expect(result).toBeDefined();
        expect(mockEmailService.sendLoginNotification).toHaveBeenCalledTimes(1);

        const [email, details] = mockEmailService.sendLoginNotification.mock.calls[0];
        expect(email).toBe('investor@example.com');
        expect(details.ipAddress).toBe('198.51.100.1');
        expect(details.device).toBe('Safari (Mac OS)');
        expect(details.token).toBeUndefined();
    });

    test('logoutUser dispatches sendLogoutNotification with details and NO login tokens', async () => {
        const success = await userService.logoutUser('user_id_123', 'mock_refresh_token', {
            clientIp: '198.51.100.22',
            device: 'Edge (Windows)',
        });

        expect(success).toBe(true);
        expect(mockEmailService.sendLogoutNotification).toHaveBeenCalledTimes(1);

        const [email, details] = mockEmailService.sendLogoutNotification.mock.calls[0];
        expect(email).toBe('investor@example.com');
        expect(details.name).toBe('Alex Morgan');
        expect(details.ipAddress).toBe('198.51.100.22');
        expect(details.device).toBe('Edge (Windows)');

        // Verify NO token was sent in details
        expect(details.token).toBeUndefined();
        expect(details.refreshToken).toBeUndefined();
    });

    test('AuthController.logout coordinates logoutUser and sends email', async () => {
        const req = {
            requestId: 'req-logout-01',
            user: { userId: 'user_id_123' },
            body: { refreshToken: 'sample_refresh_token' },
            headers: { 'user-agent': 'Mobile Safari' },
            ip: '10.0.0.1',
        };

        const res = {
            clearCookie: jest.fn(),
            json: jest.fn(),
        };
        const next = jest.fn();

        await authController.logout(req, res, next);

        expect(res.clearCookie).toHaveBeenCalled();
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
            message: 'Logged out successfully',
        }));
        expect(mockEmailService.sendLogoutNotification).toHaveBeenCalledTimes(1);
    });
});
