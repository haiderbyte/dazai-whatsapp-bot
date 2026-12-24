module.exports = {
  apps: [
    {
      name: 'dazai-whatsapp-bot',
      script: 'src/index.js',
      cwd: __dirname,
      instances: 1, // مهم: نسخة واحدة فقط لكل رقم (اتصالان يقطع أحدهما الآخر)
      exec_mode: 'fork',
      autorestart: true,
      restart_delay: 3000,
      max_memory_restart: '350M',
      env: {
        NODE_ENV: 'production'
      }
    }
  ]
};
