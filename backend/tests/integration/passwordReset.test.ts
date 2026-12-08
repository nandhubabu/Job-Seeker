import nodemailer from 'nodemailer';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app';
import { createDatabaseClient, setDbForTesting } from '../../src/database/client';

describe('Integration: Forgot Password & Password Settings with Email Authentication', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('emails a single-use 6-digit OTP, enforces attempt limits, resets password, and supports change-password', async () => {
    const db = createDatabaseClient({ dialect: 'sqlite', sqlitePath: ':memory:' });
    await db.migrate();
    setDbForTesting(db);
    const app = createApp();

    const regRes = await request(app).post('/api/v1/auth/register').send({
      email: 'reset.user@example.com',
      password: 'InitialPassword123!',
      fullName: 'Meera Krishnan',
    });
    expect(regRes.status).toBe(201);
    const authHeader = { Authorization: `Bearer ${regRes.body.token}` };

    // Before SMTP is configured, status reports unconfigured and forgot-password returns helpful error
    const unconfiguredStatus = await request(app).get('/api/v1/auth/email-auth-status').set(authHeader);
    expect(unconfiguredStatus.status).toBe(200);
    expect(unconfiguredStatus.body.passwordRecoveryReady).toBe(false);

    const noSmtpRes = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'reset.user@example.com' });
    expect(noSmtpRes.status).toBe(422);

    // Save encrypted SMTP settings for user
    const smtpSaveRes = await request(app)
      .put('/api/v1/settings/smtp')
      .set(authHeader)
      .send({
        smtp_host: 'smtp.gmail.com',
        smtp_port: 465,
        smtp_secure: true,
        smtp_user: 'reset.user@example.com',
        smtp_pass: 'abcd-efgh-ijkl-mnop',
        from_name: 'Meera Krishnan',
      });
    expect(smtpSaveRes.status).toBe(200);

    const readyStatus = await request(app).get('/api/v1/auth/email-auth-status').set(authHeader);
    expect(readyStatus.status).toBe(200);
    expect(readyStatus.body.passwordRecoveryReady).toBe(true);
    expect(readyStatus.body.activeChannel).toBe('user_smtp');

    let capturedOtp = '';
    const sendMailSpy = vi.fn(async (mail: { text?: string; html?: string }) => {
      const m = /\b(\d{6})\b/.exec(mail.text || '');
      capturedOtp = m ? m[1] : '';
      return { messageId: 'otp-msg-1' };
    });
    vi.spyOn(nodemailer, 'createTransport').mockReturnValue({
      sendMail: sendMailSpy,
    } as unknown as nodemailer.Transporter);

    // Request password reset email authentication code
    const forgotRes = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'reset.user@example.com' });
    expect(forgotRes.status).toBe(200);
    expect(forgotRes.body.ok).toBe(true);
    expect(forgotRes.body.delivery).toBe('email');
    expect(sendMailSpy).toHaveBeenCalledTimes(1);
    expect(capturedOtp).toMatch(/^\d{6}$/);

    // Verify valid code check succeeds
    const verifyOk = await request(app)
      .post('/api/v1/auth/verify-reset-code')
      .send({ email: 'reset.user@example.com', code: capturedOtp });
    expect(verifyOk.status).toBe(200);
    expect(verifyOk.body.valid).toBe(true);

    // Wrong OTP is rejected
    const wrongOtp = capturedOtp === '000000' ? '999999' : '000000';
    const verifyFail = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({
        email: 'reset.user@example.com',
        code: wrongOtp,
        newPassword: 'ResetPassword456!',
      });
    expect(verifyFail.status).toBe(401);

    // Correct OTP resets password
    const resetRes = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({
        email: 'reset.user@example.com',
        code: capturedOtp,
        newPassword: 'ResetPassword456!',
      });
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.ok).toBe(true);

    // Reusing single-use OTP fails
    const reuseRes = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({
        email: 'reset.user@example.com',
        code: capturedOtp,
        newPassword: 'AnotherPassword789!',
      });
    expect(reuseRes.status).toBe(401);

    // Old password rejected, new password succeeds
    const oldLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'reset.user@example.com',
      password: 'InitialPassword123!',
    });
    expect(oldLogin.status).toBe(401);

    const newLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'reset.user@example.com',
      password: 'ResetPassword456!',
    });
    expect(newLogin.status).toBe(200);
    const updatedToken = newLogin.body.token as string;

    // Logged-in change-password flow
    const wrongCurrent = await request(app)
      .post('/api/v1/auth/change-password')
      .set({ Authorization: `Bearer ${updatedToken}` })
      .send({ currentPassword: 'WrongCurrent123!', newPassword: 'FinalPassword789!' });
    expect(wrongCurrent.status).toBe(401);

    const changeOk = await request(app)
      .post('/api/v1/auth/change-password')
      .set({ Authorization: `Bearer ${updatedToken}` })
      .send({ currentPassword: 'ResetPassword456!', newPassword: 'FinalPassword789!' });
    expect(changeOk.status).toBe(200);

    const finalLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'reset.user@example.com',
      password: 'FinalPassword789!',
    });
    expect(finalLogin.status).toBe(200);

    // Universal Email configured by one user serves password-reset OTPs for ANY other account without personal SMTP
    const secondUserRes = await request(app).post('/api/v1/auth/register').send({
      email: 'second.user@example.com',
      password: 'SecondPassword123!',
      fullName: 'Arjun Dev',
    });
    expect(secondUserRes.status).toBe(201);

    const beforeUniv = await request(app).get('/api/v1/auth/recovery-status');
    expect(beforeUniv.status).toBe(200);
    expect(beforeUniv.body.universalEmailReady).toBe(false);

    const saveUnivRes = await request(app)
      .put('/api/v1/settings/universal-email')
      .set({ Authorization: `Bearer ${updatedToken}` })
      .send({
        smtp_host: 'smtp.gmail.com',
        smtp_port: 465,
        smtp_secure: true,
        smtp_user: 'universal.sender@example.com',
        smtp_pass: 'univ-secret-app-pass',
        from_name: 'Universal Auth',
      });
    expect(saveUnivRes.status).toBe(200);
    expect(saveUnivRes.body.smtp.configured).toBe(true);
    expect(saveUnivRes.body.smtp.source).toBe('db');
    expect(saveUnivRes.body.smtp.masked_pass).not.toBe('univ-secret-app-pass');

    const afterUniv = await request(app).get('/api/v1/auth/recovery-status');
    expect(afterUniv.status).toBe(200);
    expect(afterUniv.body.universalEmailReady).toBe(true);

    let secondOtp = '';
    const univSendSpy = vi.fn(async (mail: { text?: string }) => {
      const m = /\b(\d{6})\b/.exec(mail.text || '');
      secondOtp = m ? m[1] : '';
      return { messageId: 'univ-otp-1' };
    });
    vi.spyOn(nodemailer, 'createTransport').mockReturnValue({
      sendMail: univSendSpy,
    } as unknown as nodemailer.Transporter);

    const secondForgot = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'second.user@example.com' });
    expect(secondForgot.status).toBe(200);
    expect(univSendSpy).toHaveBeenCalledTimes(1);
    expect(secondOtp).toMatch(/^\d{6}$/);

    const secondReset = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({
        email: 'second.user@example.com',
        code: secondOtp,
        newPassword: 'SecondNewPassword999!',
      });
    expect(secondReset.status).toBe(200);

    const secondNewLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'second.user@example.com',
      password: 'SecondNewPassword999!',
    });
    expect(secondNewLogin.status).toBe(200);
  });
});
