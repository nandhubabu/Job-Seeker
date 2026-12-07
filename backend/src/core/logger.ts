type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_ORDER: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const minLevel: LogLevel =
  process.env.NODE_ENV === 'test' ? 'error' : process.env.NODE_ENV === 'production' ? 'info' : 'debug';

function writeLog(level: LogLevel, moduleName: string, message: string, data?: Record<string, unknown>): void {
  if (LEVEL_ORDER[level] < LEVEL_ORDER[minLevel]) return;
  const entry = {
    timestamp: new Date().toISOString(),
    level: level.toUpperCase(),
    module: moduleName,
    message,
    ...(data ? { data } : {}),
  };
  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else {
    console.log(line);
  }
}

export function createLogger(moduleName: string) {
  return {
    debug: (message: string, data?: Record<string, unknown>) => writeLog('debug', moduleName, message, data),
    info: (message: string, data?: Record<string, unknown>) => writeLog('info', moduleName, message, data),
    warn: (message: string, data?: Record<string, unknown>) => writeLog('warn', moduleName, message, data),
    error: (message: string, data?: Record<string, unknown>) => writeLog('error', moduleName, message, data),
  };
}
