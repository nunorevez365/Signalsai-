import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '256kb' }));

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    aiAvailable: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
  });
});

app.post('/api/explain-signal', async (req, res) => {
  try {
    if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error: 'Chave Gemini indisponível no servidor. Configura GEMINI_API_KEY no painel Settings > Secrets.',
      });
      return;
    }

    const { signal } = req.body ?? {};
    if (!signal || typeof signal !== 'object' || typeof signal.symbol !== 'string') {
      res.status(400).json({ error: 'Dados do sinal inválidos ou incompletos.' });
      return;
    }

    // Sanitize and pass only deterministic technical metrics
    const deterministicPayload = {
      symbol: String(signal.symbol).slice(0, 20),
      direction: signal.direction === 'BUY' ? 'COMPRA' : 'VENDA',
      confluenceScore: Number(signal.confluenceScore) || 0,
      entryPrice: Number(signal.entryPrice) || 0,
      stopLoss: Number(signal.stopLoss) || 0,
      takeProfit1: Number(signal.takeProfit1) || 0,
      takeProfit2: Number(signal.takeProfit2) || 0,
      riskRewardRatio: Number(signal.riskRewardRatio) || 0,
      stopLossPips: Number(signal.stopLossPips) || 0,
      spreadPips: Number(signal.spreadPips) || 0,
      spreadToSlPct: Number(signal.spreadToSlPct) || 0,
      suggestedLot: Number(signal.suggestedLot) || 0.01,
      estimatedRiskEur: Number(signal.estimatedRiskEur) || 0,
      accountBalanceEur: Number(signal.accountBalanceEur) || 10,
      sessionName: String(signal.sessionName || ''),
      h1Summary: signal.h1Analysis || null,
      m15Summary: signal.m15Analysis || null,
      m5Summary: signal.m5Analysis || null,
      blockedReasons: Array.isArray(signal.blockedReasons) ? signal.blockedReasons.slice(0, 6) : [],
    };

    const systemInstruction = [
      'És um analista quantitativo sénior que escreve em Português de Portugal (PT-PT).',
      'Recebes um JSON já calculado de forma determinística pelo motor técnico SignalsAI.',
      'REGRAS OBRIGATÓRIAS:',
      '1. NUNCA inventes, alteres ou recalculas preços de entrada, Stop Loss, Take Profit ou tamanhos de lote.',
      '2. NUNCA prometas lucros garantidos nem retornos certos.',
      '3. Explica de forma clara e direta o contexto técnico multi-timeframe (H1 tendência macro, M15 zona institucional OB/FVG/liquidez, M5 gatilho e momentum).',
      '4. Avalia qualitativamente a qualidade do setup e destaca o ponto principal de cautela para execução manual na cTrader (especialmente para micro-conta em EUR).',
      '5. Responde estritamente em JSON válido seguindo o esquema definido.',
    ].join('\n');

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: systemInstruction,
      input: `Analisa este sinal técnico determinístico e redige o resumo em PT-PT:\n${JSON.stringify(deterministicPayload)}`,
      generation_config: {
        thinking_level: 'low',
      },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            qualityRating: {
              type: 'string',
              description: 'Classificação qualitativa curta (ex.: Forte, Moderada, Exige Cautela).',
            },
            technicalSummary: {
              type: 'string',
              description: 'Explicação clara em PT-PT do alinhamento H1, zona M15 e confirmação M5 (2 a 3 frases).',
            },
            riskChecklist: {
              type: 'string',
              description: 'Nota prática e realista de gestão de risco antes de copiar manualmente para a cTrader (1 a 2 frases).',
            },
          },
          required: ['qualityRating', 'technicalSummary', 'riskChecklist'],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({ error: 'O modelo Gemini não devolveu texto.' });
      return;
    }

    const parsed = JSON.parse(rawText);
    res.json({
      qualityRating: String(parsed.qualityRating || 'Moderada'),
      technicalSummary: String(parsed.technicalSummary || ''),
      riskChecklist: String(parsed.riskChecklist || ''),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro interno ao consultar o serviço Gemini.';
    res.status(500).json({ error: message });
  }
});

// Optional server-side proxy for cTrader OAuth token refresh (avoids browser CORS in preview)
app.post('/api/ctrader/refresh-token', async (req, res) => {
  try {
    const { clientId, clientSecret, refreshToken } = req.body ?? {};
    if (
      typeof clientId !== 'string' ||
      typeof clientSecret !== 'string' ||
      typeof refreshToken !== 'string' ||
      !clientId.trim() ||
      !clientSecret.trim() ||
      !refreshToken.trim()
    ) {
      res.status(400).json({ error: 'clientId, clientSecret e refreshToken são obrigatórios.' });
      return;
    }

    // Strict hardcoded Spotware Open API token endpoint (no user-supplied URL)
    const tokenUrl = new URL('https://openapi.ctrader.com/apps/token');
    tokenUrl.searchParams.set('grant_type', 'refresh_token');
    tokenUrl.searchParams.set('refresh_token', refreshToken.trim());
    tokenUrl.searchParams.set('client_id', clientId.trim());
    tokenUrl.searchParams.set('client_secret', clientSecret.trim());

    const upstream = await fetch(tokenUrl.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    const data = (await upstream.json().catch(() => ({}))) as Record<string, unknown>;
    if (!upstream.ok || data.errorCode) {
      res.status(upstream.ok ? 400 : upstream.status).json({
        error: String(data.description || data.errorCode || 'Falha ao renovar o Access Token na cTrader.'),
      });
      return;
    }

    res.json({
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
      expiresIn: data.expiresIn,
      tokenType: data.tokenType,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro de rede ao contactar openapi.ctrader.com.';
    res.status(502).json({ error: message });
  }
});

// Server-side proxy to exchange cTrader OAuth authorization_code for Access + Refresh Token (avoids browser CORS)
app.post('/api/ctrader/exchange-code', async (req, res) => {
  try {
    const { clientId, clientSecret, code, redirectUri } = req.body ?? {};
    if (
      typeof clientId !== 'string' ||
      typeof clientSecret !== 'string' ||
      typeof code !== 'string' ||
      !clientId.trim() ||
      !clientSecret.trim() ||
      !code.trim()
    ) {
      res.status(400).json({ error: 'clientId, clientSecret e código OAuth são obrigatórios.' });
      return;
    }

    const safeRedirect =
      typeof redirectUri === 'string' && redirectUri.trim()
        ? redirectUri.trim()
        : 'https://openapi.ctrader.com/apps/auth';

    const tokenUrl = new URL('https://openapi.ctrader.com/apps/token');
    tokenUrl.searchParams.set('grant_type', 'authorization_code');
    tokenUrl.searchParams.set('code', code.trim());
    tokenUrl.searchParams.set('redirect_uri', safeRedirect);
    tokenUrl.searchParams.set('client_id', clientId.trim());
    tokenUrl.searchParams.set('client_secret', clientSecret.trim());

    const upstream = await fetch(tokenUrl.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    const data = (await upstream.json().catch(() => ({}))) as Record<string, unknown>;
    if (!upstream.ok || data.errorCode || !data.accessToken) {
      res.status(upstream.ok ? 400 : upstream.status).json({
        error: String(
          data.description ||
            data.errorCode ||
            'Falha ao trocar código OAuth pelo Access Token na cTrader.',
        ),
      });
      return;
    }

    res.json({
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
      expiresIn: data.expiresIn,
      tokenType: data.tokenType,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Erro de rede ao contactar openapi.ctrader.com.';
    res.status(502).json({ error: message });
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    // Serve a zero-WebSocket /@vite/client shim because HMR is disabled in preview iframes
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`SignalsAI server running on http://0.0.0.0:${port}`);
  });
}

startServer();
