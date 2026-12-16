import { describe, it, expect } from 'vitest';
import {
  CODE_INVALID_TEXT, friendlyAuthError, isCompleteCode, isEmailNotConfirmed, isExistingUserSignup, normalizeCode, retryAfterSeconds, shouldAutoSubmit,
} from '../src/lib/authCode';

describe('normalizeCode', () => {
  it('keeps digits only and caps at 6', () => {
    expect(normalizeCode('123456')).toBe('123456');
    expect(normalizeCode(' 123 456 ')).toBe('123456');
    expect(normalizeCode('Code: 123-456')).toBe('123456');
    expect(normalizeCode('12345678')).toBe('12345678');
    expect(normalizeCode('6556 1747')).toBe('65561747');
    expect(normalizeCode('12345678901')).toBe('1234567890');
    expect(normalizeCode('abc')).toBe('');
    expect(normalizeCode('１２３')).toBe(''); // full-width digits are not ASCII \d
  });
  it('isCompleteCode accepts 6 to 10 digits', () => {
    expect(isCompleteCode('123456')).toBe(true);
    expect(isCompleteCode('12345')).toBe(false);
    expect(isCompleteCode('1234567')).toBe(true);
    expect(isCompleteCode('12345678')).toBe(true);
    expect(isCompleteCode('1234567890')).toBe(true);
    expect(isCompleteCode('12345678901')).toBe(false);
    expect(isCompleteCode('12345a')).toBe(false);
  });
  it('auto-submits only at 8 digits', () => {
    expect(shouldAutoSubmit('123456')).toBe(false);
    expect(shouldAutoSubmit('1234567')).toBe(false);
    expect(shouldAutoSubmit('12345678')).toBe(true);
    expect(shouldAutoSubmit('123456789')).toBe(false);
  });
});

describe('friendlyAuthError', () => {
  it('maps wrong/expired codes', () => {
    expect(friendlyAuthError('Token has expired or is invalid')).toBe(CODE_INVALID_TEXT);
    expect(friendlyAuthError('Invalid OTP')).toBe(CODE_INVALID_TEXT);
    expect(friendlyAuthError('otp_expired')).toBe(CODE_INVALID_TEXT);
  });
  it('maps rate limits', () => {
    expect(friendlyAuthError('For security purposes, you can only request this after 42 seconds.')).toBe('Please wait 42 seconds before asking for another code.');
    expect(friendlyAuthError('Email rate limit exceeded')).toMatch(/Too many emails/);
  });
  it('maps sign-in problems', () => {
    expect(friendlyAuthError('Invalid login credentials')).toMatch(/Wrong email or password/);
    expect(friendlyAuthError('Email not confirmed')).toMatch(/code we emailed/);
    expect(friendlyAuthError('User already registered')).toMatch(/Sign in/);
    expect(friendlyAuthError('Signups not allowed for otp')).toMatch(/Create account/);
    expect(friendlyAuthError('Failed to fetch')).toMatch(/connection/);
  });
  it('passes other messages through, with a fallback for empty ones', () => {
    expect(friendlyAuthError('Password should be at least 6 characters')).toBe('Password should be at least 6 characters.');
    expect(friendlyAuthError('Something odd')).toBe('Something odd');
    expect(friendlyAuthError('')).toMatch(/try again/);
  });
});

describe('helpers', () => {
  it('retryAfterSeconds', () => {
    expect(retryAfterSeconds('you can only request this after 7 seconds.')).toBe(7);
    expect(retryAfterSeconds('nope')).toBeNull();
  });
  it('isExistingUserSignup detects the obfuscated user Supabase returns', () => {
    expect(isExistingUserSignup({ identities: [] })).toBe(true);
    expect(isExistingUserSignup({ identities: [{}] })).toBe(false);
    expect(isExistingUserSignup({})).toBe(false);
    expect(isExistingUserSignup(null)).toBe(false);
  });
  it('isEmailNotConfirmed', () => {
    expect(isEmailNotConfirmed('Email not confirmed')).toBe(true);
    expect(isEmailNotConfirmed('Invalid login credentials')).toBe(false);
  });
});
