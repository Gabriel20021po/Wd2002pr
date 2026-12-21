import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

// Shared server-side Gemini client for text/multimodal chat
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Dedicated v1beta client for Gemini TTS
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ALLOWED_VOICES = new Set(['Aoede', 'Kore', 'Leda', 'Zephyr', 'Puck']);

function formatUpstreamError(err: unknown): { status: number; message: string } {
  const e = err as { status?: number; statusCode?: number; message?: string };
  const rawStatus = typeof e?.status === 'number' ? e.status : typeof e?.statusCode === 'number' ? e.statusCode : 500;
  const status = rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;
  const message = e?.message || 'Falha ao conectar com a API.';
  return { status, message };
}

async function startServer() {
  const app = express();

  app.use(express.json({ limit: '25mb' }));

  app.post('/api/gemini/chat', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({ error: 'GEMINI_API_KEY não configurada no servidor.' });
        return;
      }

      const { history, systemInstruction, stream: wantStream } = req.body ?? {};
      if (!Array.isArray(history) || history.length === 0) {
        res.status(400).json({ error: 'Histórico de mensagens inválido.' });
        return;
      }

      const trimmedHistory = history.slice(-14);
      const lastUserIndex = (() => {
        for (let i = trimmedHistory.length - 1; i >= 0; i--) {
          if (trimmedHistory[i]?.role === 'user') return i;
        }
        return -1;
      })();

      const inputSteps: Array<Record<string, unknown>> = [];

      for (let i = 0; i < trimmedHistory.length; i++) {
        const item = trimmedHistory[i];
        if (!item || (item.role !== 'user' && item.role !== 'model') || !Array.isArray(item.parts)) {
          continue;
        }

        const isLatestUserTurn = i === lastUserIndex;
        const contentBlocks: Array<Record<string, unknown>> = [];
        for (const part of item.parts) {
          if (!part || typeof part !== 'object') continue;
          if (typeof part.text === 'string' && part.text.length > 0) {
            contentBlocks.push({ type: 'text', text: part.text });
          } else if (
            part.inlineData &&
            typeof part.inlineData.mimeType === 'string' &&
            typeof part.inlineData.data === 'string'
          ) {
            const mime = part.inlineData.mimeType;
            const blockType = mime.startsWith('video/') ? 'video' : 'image';
            if (isLatestUserTurn) {
              contentBlocks.push({
                type: blockType,
                mime_type: mime,
                data: part.inlineData.data,
              });
            } else {
              contentBlocks.push({
                type: 'text',
                text: blockType === 'video' ? '[Vídeo enviado anteriormente]' : '[Imagem enviada anteriormente]',
              });
            }
          }
        }

        if (contentBlocks.length === 0) continue;

        if (item.role === 'user') {
          inputSteps.push({
            type: 'user_input',
            content: contentBlocks,
          });
        } else {
          inputSteps.push({
            type: 'model_output',
            content: contentBlocks,
          });
        }
      }

      if (inputSteps.length === 0) {
        res.status(400).json({ error: 'Mensagem vazia.' });
        return;
      }

      const sysInstruction =
        typeof systemInstruction === 'string' && systemInstruction.trim() ? systemInstruction : undefined;

      if (wantStream === true) {
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders?.();

        let clientClosed = false;
        req.on('close', () => {
          clientClosed = true;
        });

        try {
          const stream = await ai.interactions.create({
            model: 'gemini-3.5-flash-lite',
            input: inputSteps as unknown as Parameters<typeof ai.interactions.create>[0]['input'],
            system_instruction: sysInstruction,
            stream: true,
            store: false,
          });

          let fullText = '';
          for await (const ev of stream) {
            if (clientClosed) break;
            if (ev.event_type === 'step.delta' && ev.delta?.type === 'text' && ev.delta.text) {
              fullText += ev.delta.text;
              res.write(`data: ${JSON.stringify({ delta: ev.delta.text })}\n\n`);
            }
          }

          if (!clientClosed) {
            if (!fullText) {
              res.write(`data: ${JSON.stringify({ error: 'Resposta vazia da API do Gemini.' })}\n\n`);
            } else {
              res.write(`data: ${JSON.stringify({ done: true, text: fullText })}\n\n`);
            }
            res.end();
          }
        } catch (streamErr) {
          if (!clientClosed) {
            const { message } = formatUpstreamError(streamErr);
            res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
            res.end();
          }
        }
        return;
      }

      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: inputSteps as unknown as Parameters<typeof ai.interactions.create>[0]['input'],
        system_instruction: sysInstruction,
        store: false,
      });

      const text = interaction.output_text;
      if (!text) {
        res.status(502).json({ error: 'Resposta vazia da API do Gemini.' });
        return;
      }

      res.json({ text });
    } catch (err) {
      const { status, message } = formatUpstreamError(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/gemini/tts', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({ error: 'GEMINI_API_KEY não configurada no servidor.' });
        return;
      }

      const { text, voiceName } = req.body ?? {};
      if (typeof text !== 'string' || !text.trim()) {
        res.status(400).json({ error: 'Texto ausente para síntese de voz.' });
        return;
      }

      const safeVoice = typeof voiceName === 'string' && ALLOWED_VOICES.has(voiceName) ? voiceName : 'Aoede';

      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text: text.trim(),
            annotations: [
              {
                type: 'speech_metadata',
                style: 'Natural, expressiva em português do Brasil',
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [
            {
              language: 'pt-BR',
              voice: safeVoice,
            },
          ],
        },
        store: false,
      });

      const audio = interaction.output_audio;
      if (!audio?.data) {
        res.status(502).json({ error: 'Áudio ausente na resposta do TTS.' });
        return;
      }

      res.json({
        audioData: audio.data,
        mimeType: audio.mime_type || 'audio/wav',
      });
    } catch (err) {
      const { status, message } = formatUpstreamError(err);
      res.status(status).json({ error: message });
    }
  });

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VibeAI server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
