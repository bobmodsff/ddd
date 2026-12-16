const GEMINI_MODEL = 'gemini-3.5-flash-lite';
const MAX_REQUEST_SIZE = 4_000_000;

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Vary', 'Origin');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: { message: 'Método não permitido.' } });
  }

  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const forwardedProtocol = req.headers['x-forwarded-proto']?.split(',')[0].trim();
  const isLocalHost = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host || '');
  const protocol = forwardedProtocol || (isLocalHost ? 'http' : 'https');
  const origin = req.headers.origin;
  if (!host || !origin || origin !== `${protocol}://${host}`) {
    return res.status(403).json({ error: { message: 'Origem da solicitação não autorizada.' } });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      error: { message: 'O servidor ainda não foi configurado com GEMINI_API_KEY.' }
    });
  }

  let payload = req.body;
  if (typeof payload === 'string') {
    try {
      payload = JSON.parse(payload);
    } catch {
      return res.status(400).json({ error: { message: 'Corpo JSON inválido.' } });
    }
  }

  if (!payload || !Array.isArray(payload.contents) || payload.contents.length === 0) {
    return res.status(400).json({ error: { message: 'A solicitação não contém mensagens válidas.' } });
  }

  const body = JSON.stringify(payload);
  if (Buffer.byteLength(body, 'utf8') > MAX_REQUEST_SIZE) {
    return res.status(413).json({
      error: { message: 'A conversa excedeu o limite de envio. Limpe a conversa e tente novamente.' }
    });
  }

  try {
    const resposta = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body
      }
    );

    const respostaTexto = await resposta.text();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.status(resposta.status).send(respostaTexto);
  } catch (erro) {
    console.error('Falha ao consultar o Gemini:', erro);
    return res.status(502).json({
      error: { message: 'Não foi possível conectar ao serviço Gemini. Tente novamente.' }
    });
  }
};
