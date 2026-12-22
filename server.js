const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.REPHRASE_PORT || 8000);
const HOST = process.env.REPHRASE_HOST || '0.0.0.0';
const LOCAL_URL = (process.env.REPHRASE_LOCAL_URL || 'http://127.0.0.1:11434/v1').replace(/\/+$/, '');
const DEFAULTS = {
  anthropic: 'claude-sonnet-4-6',
  openai: 'gpt-4o-mini',
  gemini: 'gemini-3.5-flash',
  local: 'llama3'
};
const PROVIDERS = new Set(Object.keys(DEFAULTS));
const configuredProvider = process.env.REPHRASE_PROVIDER || 'anthropic';
const DEFAULT_PROVIDER = PROVIDERS.has(configuredProvider) ? configuredProvider : 'anthropic';
const DEFAULT_MODEL = process.env.REPHRASE_MODEL || DEFAULTS[DEFAULT_PROVIDER];
const API_KEY = process.env.REPHRASE_API_KEY || '';
const HTML_PATH = path.join(__dirname, 'index.html');
const MAX_BODY_BYTES = 1024 * 1024;

function sendJson(response, status, data){
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  });
  response.end(JSON.stringify(data));
}

function readJson(request){
  return new Promise((resolve, reject) => {
    let body = '';
    request.setEncoding('utf8');
    request.on('data', chunk => {
      body += chunk;
      if (Buffer.byteLength(body) > MAX_BODY_BYTES){
        reject(new Error('Request body is too large.'));
        request.destroy();
      }
    });
    request.on('end', () => {
      try { resolve(JSON.parse(body)); }
      catch (error) { reject(new Error('Request must contain valid JSON.')); }
    });
    request.on('error', reject);
  });
}

async function fetchProvider(url, options, provider){
  let response;
  try {
    response = await fetch(url, { ...options, signal: AbortSignal.timeout(120000) });
  } catch (error){
    throw new Error(provider + ' request failed: ' + error.message);
  }

  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; }
  catch (error) { /* Preserve the upstream status when its response is not JSON. */ }
  if (!response.ok){
    throw new Error(provider + ' API error ' + response.status + ': ' + text.slice(0, 300));
  }
  return data;
}

async function callProvider({ provider, apiKey, model, systemPrompt, userPrompt }){
  const key = apiKey || API_KEY;
  if (provider !== 'local' && !key){
    throw new Error('Set REPHRASE_API_KEY on the host before using a cloud provider.');
  }

  if (provider === 'anthropic'){
    const data = await fetchProvider('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model,
        max_tokens: 1500,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }]
      })
    }, 'Anthropic');
    return (data.content || []).map(block => block.text || '').join('').trim();
  }

  if (provider === 'gemini'){
    const url = 'https://generativelanguage.googleapis.com/v1beta/models/' +
      encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key);
    const data = await fetchProvider(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }]
      })
    }, 'Gemini');
    const parts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
    return parts.map(part => part.text || '').join('').trim();
  }

  const isLocal = provider === 'local';
  const url = (isLocal ? LOCAL_URL : 'https://api.openai.com/v1') + '/chat/completions';
  const headers = { 'content-type': 'application/json' };
  if (isLocal && key) headers.authorization = 'Bearer ' + key;
  if (!isLocal) headers.authorization = 'Bearer ' + key;
  const data = await fetchProvider(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      temperature: 0.7,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ]
    })
  }, isLocal ? 'Local server' : 'OpenAI');
  return ((data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '').trim();
}

const server = http.createServer(async (request, response) => {
  const pathname = new URL(request.url, 'http://localhost').pathname;

  if (request.method === 'GET' && pathname === '/api/config'){
    return sendJson(response, 200, { provider: DEFAULT_PROVIDER, model: DEFAULT_MODEL });
  }

  if (request.method === 'POST' && pathname === '/api/llm'){
    try {
      const body = await readJson(request);
      const provider = PROVIDERS.has(body.provider) ? body.provider : DEFAULT_PROVIDER;
      const model = typeof body.model === 'string' && body.model.trim() ? body.model.trim() : DEFAULT_MODEL;
      const apiKey = typeof body.apiKey === 'string' ? body.apiKey : '';
      const systemPrompt = typeof body.systemPrompt === 'string' ? body.systemPrompt : '';
      const userPrompt = typeof body.userPrompt === 'string' ? body.userPrompt : '';
      if (!systemPrompt || !userPrompt) return sendJson(response, 400, { error: 'Both prompts are required.' });
      const text = await callProvider({ provider, apiKey, model, systemPrompt, userPrompt });
      return sendJson(response, 200, { text });
    } catch (error){
      return sendJson(response, 502, { error: error.message || 'Provider request failed.' });
    }
  }

  if (request.method === 'GET' && (pathname === '/' || pathname === '/rephrase.html')){
    response.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff'
    });
    return fs.createReadStream(HTML_PATH).pipe(response);
  }

  sendJson(response, 404, { error: 'Not found.' });
});

server.listen(PORT, HOST, () => {
  console.log('Rephrase listening on http://' + HOST + ':' + server.address().port);
  console.log('Default provider: ' + DEFAULT_PROVIDER + ' (' + DEFAULT_MODEL + ')');
});