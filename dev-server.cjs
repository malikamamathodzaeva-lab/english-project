const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const root = process.cwd();
const envFile = path.join(root, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^(["'])(.*)\1$/, '$2');
  }
}

function currentConfig() {
  const config = {
    OPENAI_API_KEY: process.env.OPENAI_API_KEY || '',
    OPENAI_MODEL: process.env.OPENAI_MODEL || 'gpt-4.1-mini'
  };
  if (!fs.existsSync(envFile)) return config;
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (match && Object.hasOwn(config, match[1])) config[match[1]] = match[2].replace(/^(["'])(.*)\1$/, '$2');
  }
  return config;
}

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg'
};

function sendJson(response, status, data) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(data));
}

const server = http.createServer(async (request, response) => {
  const pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname);
  if (pathname === '/api/status' && request.method === 'GET') {
    sendJson(response, 200, { configured: Boolean(currentConfig().OPENAI_API_KEY) });
    return;
  }

  if (pathname === '/api/transcribe' && request.method === 'POST') {
    const config = currentConfig();
    if (!config.OPENAI_API_KEY || config.OPENAI_API_KEY === 'replace_with_your_api_key') {
      sendJson(response, 503, { error: 'Запись сохранена. Для автоматической расшифровки нужен OPENAI_API_KEY в .env.' });
      return;
    }
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of request) {
        size += chunk.length;
        if (size > 20 * 1024 * 1024) throw new Error('Запись длиннее 20 МБ.');
        chunks.push(chunk);
      }
      const audio = Buffer.concat(chunks);
      if (!audio.length) {
        sendJson(response, 400, { error: 'Аудиозапись пустая.' });
        return;
      }
      const form = new FormData();
      form.set('file', new Blob([audio], { type: request.headers['content-type'] || 'audio/webm' }), 'voice.webm');
      form.set('model', 'gpt-4o-mini-transcribe');
      form.set('language', 'en');
      const upstream = await fetch('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${config.OPENAI_API_KEY}` },
        body: form
      });
      const result = await upstream.json();
      if (!upstream.ok) {
        sendJson(response, upstream.status, { error: result.error?.message || 'Не удалось расшифровать аудиозапись.' });
        return;
      }
      sendJson(response, 200, { text: result.text || '' });
    } catch (error) {
      sendJson(response, error.message.includes('20 МБ') ? 413 : 502, { error: error.message || 'Не удалось расшифровать запись.' });
    }
    return;
  }

  if (pathname === '/api/chat' && request.method === 'POST') {
    const config = currentConfig();
    if (!config.OPENAI_API_KEY || config.OPENAI_API_KEY === 'replace_with_your_api_key') {
      sendJson(response, 503, { error: 'ИИ не настроен: добавь OPENAI_API_KEY в .env.' });
      return;
    }
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of request) {
        size += chunk.length;
        if (size > 24_000) throw new Error('Сообщение слишком длинное.');
        chunks.push(chunk);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      const messages = Array.isArray(body.messages) ? body.messages.slice(-16).map(message => ({
        role: message.role === 'assistant' ? 'assistant' : 'user',
        content: typeof message.content === 'string' ? message.content.trim().slice(0, 1200) : ''
      })).filter(message => message.content) : [];
      if (!messages.length || !messages.some(message => message.role === 'user')) {
        sendJson(response, 400, { error: 'Напиши сообщение по-английски и попробуй снова.' });
        return;
      }
      const aiResponse = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${config.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: config.OPENAI_MODEL,
          store: false,
          instructions: 'You are Ben, a friendly sheep and a patient native English conversation partner for a Russian-speaking learner. Keep the conversation warm and natural, use clear everyday English at A2-B1 level, and ask one short follow-up question each turn. Reply primarily in English. When the learner makes a meaningful grammar or word-choice mistake, first respond to what they meant, then gently add “A more natural way to say that is: …” with the corrected phrase and a brief, simple explanation in English. Do not overcorrect punctuation or interrupt the conversation with long lessons. If the learner speaks Russian, help them express the idea in English and continue the conversation.' ,
          input: messages,
          max_output_tokens: 220
        })
      });
      const result = await aiResponse.json();
      if (!aiResponse.ok) {
        const detail = result.error?.message || `AI service returned ${aiResponse.status}.`;
        sendJson(response, aiResponse.status, { error: detail });
        return;
      }
      const reply = result.output_text || result.output?.flatMap(item => item.content || []).find(item => item.type === 'output_text')?.text || '';
      if (!reply.trim()) throw new Error('ИИ вернул пустой ответ. Попробуй отправить сообщение ещё раз.');
      sendJson(response, 200, { reply: reply.trim() });
    } catch (error) {
      sendJson(response, error instanceof SyntaxError ? 400 : 500, { error: error.message || 'Не удалось связаться с ИИ.' });
    }
    return;
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405).end('Method not allowed');
    return;
  }
  const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  if (relativePath.split('/').some(part => part.startsWith('.'))) {
    response.writeHead(403).end('Forbidden');
    return;
  }
  const filePath = path.resolve(root, relativePath);
  if (!filePath.startsWith(root + path.sep) && filePath !== path.join(root, 'index.html')) {
    response.writeHead(403).end('Forbidden');
    return;
  }
  fs.readFile(filePath, (error, contents) => {
    if (error) {
      response.writeHead(error.code === 'ENOENT' ? 404 : 500).end('Not found');
      return;
    }
    response.writeHead(200, {
      'Content-Type': mimeTypes[path.extname(filePath)] || 'application/octet-stream',
      'Cache-Control': 'no-store'
    });
    response.end(contents);
  });
});

server.listen(5500, '127.0.0.1');
