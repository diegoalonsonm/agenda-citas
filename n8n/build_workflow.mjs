// build_workflow.mjs
// Genera n8n/w1_workflow.json (importable) embebiendo el código de n8n/w1_handler.js
// dentro del campo `jsCode` del node Code.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const codePath = join(here, 'w1_handler.js');
const outPath  = join(here, 'w1_workflow.json');

const jsCode = readFileSync(codePath, 'utf8');

// Plantilla del workflow. NOTA: las credenciales Telegram se referencian
// por nombre/id de credencial existente en n8n. Al importar, n8n las enlaza
// a la credencial que ya tengas configurada con el mismo nombre.
const workflow = {
  name: 'W1 — Bot Citas (Telegram)',
  active: false,
  settings: { executionOrder: 'v1' },
  nodes: [
    {
      parameters: {
        updates: ['message', 'callback_query'],
      },
      id: '11111111-1111-1111-1111-111111111111',
      name: 'Telegram Trigger',
      type: 'n8n-nodes-base.telegramTrigger',
      typeVersion: 1.2,
      position: [240, 300],
      credentials: {
        telegramApi: { id: 'REEMPLAZAR_CRED_ID', name: 'Telegram account' },
      },
    },
    {
      parameters: {
        jsCode,
      },
      id: '22222222-2222-2222-2222-222222222222',
      name: 'Handler',
      type: 'n8n-nodes-base.code',
      typeVersion: 2,
      position: [460, 300],
    },
  ],
  connections: {
    'Telegram Trigger': {
      main: [[{ node: 'Handler', type: 'main', index: 0 }]],
    },
  },
};

writeFileSync(outPath, JSON.stringify(workflow, null, 2), 'utf8');
console.log(`OK: ${outPath}`);