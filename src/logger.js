import pino from 'pino';

const level = process.env.LOG_LEVEL || 'info';

export const logger = pino({
  level,
  base: undefined,
  redact: {
    paths: [
      'apiKey',
      '*.apiKey',
      '*.token',
      'token',
      'creds',
      '*.creds',
      'keys',
      '*.keys',
      'authorization',
      'headers.authorization',
      'headers.x-api-key'
    ],
    censor: '[محجوب]'
  }
});

export function childLogger(name) {
  return logger.child({ mod: name });
}
