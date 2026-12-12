// Model methods only — no database connection is needed to call them.
const User = require('../../models/User');

describe('User OTP helpers', () => {
  it('generates a 6-digit code and stores only its hash', () => {
    const user = new User({ name: 'Otp User', email: 'otp@example.com', password: 'secret1' });
    const otp = user.generateOTP();
    expect(otp).toMatch(/^\d{6}$/);
    expect(user.otp).not.toBe(otp);
    expect(user.otp).toMatch(/^[a-f0-9]{64}$/);
    expect(user.otpAttempts).toBe(0);
  });

  it('accepts the right code and rejects wrong, non-string and expired codes', () => {
    const user = new User({ name: 'Otp User', email: 'otp@example.com', password: 'secret1' });
    const otp = user.generateOTP();
    const wrong = otp === '123456' ? '654321' : '123456';

    expect(user.verifyOTP(otp)).toBe(true);
    expect(user.verifyOTP(wrong)).toBe(false);
    expect(user.verifyOTP(Number(otp))).toBe(false);
    expect(user.verifyOTP(undefined)).toBe(false);

    user.otpExpiry = new Date(Date.now() - 1000);
    expect(user.verifyOTP(otp)).toBe(false);
  });

  it('clearOTP removes the code and resets the attempt counter', () => {
    const user = new User({ name: 'Otp User', email: 'otp@example.com', password: 'secret1' });
    const otp = user.generateOTP();
    user.otpAttempts = 4;
    user.clearOTP();
    expect(user.verifyOTP(otp)).toBe(false);
    expect(user.otpAttempts).toBe(0);
  });

  it('caps guesses per code', () => {
    expect(User.MAX_OTP_ATTEMPTS).toBe(5);
  });
});
