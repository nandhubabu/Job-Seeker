import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { runRoutedTask } from '../../src/ai/modelRouter';
import { safeJoinPath, validatePublicHttpUrl, validateResumeFile } from '../../src/core/security';
import { createDatabaseClient, setDbForTesting } from '../../src/database/client';
import { getUserProviderCredentials, redactProviderSecrets } from '../../src/services/aiProviderService';
import { deleteUserAccount, exportAllUserData, registerUser } from '../../src/services/authService';

describe('Unit: Security Guards, Model Router Fallback & Privacy Controls', () => {
  it('blocks path traversal, invalid file extensions, and private/SSRF URLs', () => {
    expect(() => safeJoinPath('/tmp/uploads', '../../etc/passwd')).toThrow(/path traversal/i);
    expect(() => validateResumeFile('malware.exe', 1024)).toThrow(/Unsupported file type/);
    expect(() => validateResumeFile('empty.pdf', 0)).toThrow(/empty/i);
    expect(() => validatePublicHttpUrl('http://127.0.0.1:8080/admin')).toThrow(/not permitted/i);
    expect(() => validatePublicHttpUrl('http://169.254.169.254/latest/meta-data')).toThrow(/not permitted/i);
    expect(() => validatePublicHttpUrl('file:///etc/passwd')).toThrow(/http and https/i);
    expect(validatePublicHttpUrl('https://boards.greenhouse.io/example')).toBe('https://boards.greenhouse.io/example');
  });

  it('logs model execution and falls back cleanly when an unconfigured cloud provider is selected', async () => {
    const db = createDatabaseClient({ dialect: 'sqlite', sqlitePath: ':memory:' });
    await db.migrate();
    setDbForTesting(db);

    const { user } = await registerUser({
      email: 'router.test@example.com',
      password: 'StrongPassword123!',
      fullName: 'Router Test',
    });

    await db.execute(
      `UPDATE model_configurations SET provider = $1, model_name = $2 WHERE user_id = $3 AND task_name = $4`,
      ['openai', 'gpt-4o-mini', user.id, 'match_explainer']
    );

    const res = await runRoutedTask({
      userId: user.id,
      taskName: 'match_explainer',
      prompt: { systemPrompt: 'test', userPrompt: 'test', expectJson: true },
      heuristicFallback: () => ({ explanation: 'Deterministic fallback explanation' }),
    });

    expect(res.usedFallback).toBe(true);
    expect(res.provider).toBe('heuristic');
    expect(res.data.explanation).toBe('Deterministic fallback explanation');

    const logs = await db.query<Record<string, unknown>>(
      `SELECT * FROM model_execution_logs WHERE user_id = $1`,
      [user.id]
    );
    expect(logs.length).toBe(1);
    expect(logs[0].status).toBe('fallback');

    const exported = await exportAllUserData(user.id);
    expect(exported.user).toBeTruthy();

    await deleteUserAccount(user.id);
    const remaining = await db.query(`SELECT * FROM users WHERE id = $1`, [user.id]);
    expect(remaining.length).toBe(0);

    await db.close();
  });

  it('encrypts AI provider API URLs/keys as write-only in Settings and redacts them on reads & updates', async () => {
    const db = createDatabaseClient({ dialect: 'sqlite', sqlitePath: ':memory:' });
    await db.migrate();
    setDbForTesting(db);
    const app = createApp();

    const regRes = await request(app).post('/api/v1/auth/register').send({
      email: 'writeonly.api@example.com',
      password: 'StrongPassword123!',
      fullName: 'WriteOnly Tester',
    });
    expect(regRes.status).toBe(201);
    const authHeader = { Authorization: `Bearer ${regRes.body.token}` };
    const userId = regRes.body.user.id as string;

    const secretUrl = 'https://private-gateway.secret-host.example/v1';
    const secretKey = 'sk-super-secret-token-12345';

    const saveRes = await request(app)
      .put('/api/v1/settings/ai-providers')
      .set(authHeader)
      .send({ provider: 'openai', base_url: secretUrl, api_key: secretKey, is_enabled: true });
    expect(saveRes.status).toBe(200);
    expect(JSON.stringify(saveRes.body)).not.toContain(secretUrl);
    expect(JSON.stringify(saveRes.body)).not.toContain(secretKey);
    expect(saveRes.body.status.hasBaseUrl).toBe(true);
    expect(saveRes.body.status.hasApiKey).toBe(true);

    // Raw DB column must be encrypted and never store plaintext URL
    const rawRow = await db.queryOne<{ base_url: string; encrypted_api_key: string }>(
      `SELECT base_url, encrypted_api_key FROM user_ai_providers WHERE user_id = $1 AND provider = $2`,
      [userId, 'openai']
    );
    expect(rawRow?.base_url.startsWith('enc:v1:')).toBe(true);
    expect(rawRow?.base_url).not.toContain('private-gateway');

    // Read endpoints must NEVER return saved URL or key
    const settingsReadRes = await request(app).get('/api/v1/settings/ai-providers').set(authHeader);
    expect(settingsReadRes.status).toBe(200);
    expect(JSON.stringify(settingsReadRes.body)).not.toContain(secretUrl);
    expect(JSON.stringify(settingsReadRes.body)).not.toContain(secretKey);

    const aiStatusRes = await request(app).get('/api/v1/ai/providers-status').set(authHeader);
    expect(aiStatusRes.status).toBe(200);
    expect(JSON.stringify(aiStatusRes.body)).not.toContain(secretUrl);
    expect(JSON.stringify(aiStatusRes.body)).not.toContain(secretKey);

    // Update ONLY URL without re-entering key -> key remains intact, URL updates cleanly
    const updatedUrl = 'https://rotated-gateway.secret-host.example/v1';
    const updateRes = await request(app)
      .put('/api/v1/settings/ai-providers')
      .set(authHeader)
      .send({ provider: 'openai', base_url: updatedUrl });
    expect(updateRes.status).toBe(200);
    const decrypted = await getUserProviderCredentials(userId, 'openai');
    expect(decrypted?.baseUrl).toBe(updatedUrl);
    expect(decrypted?.apiKey).toBe(secretKey);

    // Error redaction removes secret URL/key
    const redacted = redactProviderSecrets(`connect ECONNREFUSED ${updatedUrl} with ${secretKey}`, decrypted);
    expect(redacted).not.toContain(updatedUrl);
    expect(redacted).not.toContain(secretKey);

    // Upload .env config file -> encrypted write-only without echoing contents
    const envPayload = Buffer.from(
      'GEMINI_BASE_URL=https://gemini-proxy.secret-host.example\nGEMINI_API_KEY=gm-secret-999\n',
      'utf-8'
    );
    const uploadRes = await request(app)
      .post('/api/v1/settings/ai-providers/upload')
      .set(authHeader)
      .attach('file', envPayload, 'ai.env');
    expect(uploadRes.status).toBe(200);
    expect(uploadRes.body.savedProviders).toContain('gemini');
    expect(JSON.stringify(uploadRes.body)).not.toContain('gemini-proxy.secret-host.example');
    expect(JSON.stringify(uploadRes.body)).not.toContain('gm-secret-999');

    // Clear provider removes saved values
    const delRes = await request(app).delete('/api/v1/settings/ai-providers/openai').set(authHeader);
    expect(delRes.status).toBe(200);
    expect(await getUserProviderCredentials(userId, 'openai')).toBeNull();

    await db.close();
  });
});
