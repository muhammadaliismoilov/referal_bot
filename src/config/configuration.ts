export default () => ({
  nodeEnv: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '3000', 10),
  tz: process.env.TZ || 'Asia/Tashkent',
  bot: {
    token: process.env.BOT_TOKEN || '',
    webhookUrl: process.env.WEBHOOK_URL || '',
    webhookPath: process.env.WEBHOOK_PATH || '/telegram/webhook',
    webhookSecret: process.env.WEBHOOK_SECRET || '',
  },
  superAdminIds: (process.env.SUPER_ADMIN_IDS || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean),
  database: {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432', 10),
    username: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASS || 'postgres',
    database: process.env.DB_NAME || 'referral_bot',
  },
  redis: {
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT || '6379', 10),
    password: process.env.REDIS_PASSWORD || undefined,
  },
  antiCheat: {
    surgeThreshold: parseInt(process.env.SURGE_THRESHOLD || '15', 10),
    surgeWindowMinutes: parseInt(process.env.SURGE_WINDOW_MINUTES || '60', 10),
  },
});
