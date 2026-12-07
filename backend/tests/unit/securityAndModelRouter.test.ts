import { describe, expect, it } from 'vitest';
import { runRoutedTask } from '../../src/ai/modelRouter';
import { safeJoinPath, validatePublicHttpUrl, validateResumeFile } from '../../src/core/security';
import { createDatabaseClient, setDbForTesting } from '../../src/database/client';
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
});
