process.env.NODE_ENV ??= 'production';
process.env.SERVE_STATIC ??= 'true';
await import('./index.ts');
