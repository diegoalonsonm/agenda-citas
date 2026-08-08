// ============================================================================
// w1_handler.js
// Code node de n8n para el Bot Citas en Telegram.
// Contiene TODA la lógica del bot (pacientes) Y de la doctora (relay).
// Reemplaza los placeholders del bloque CONFIG antes de activar el workflow.
// ============================================================================

// ===== CONFIG ===== (REEMPLAZAR antes de deploy)
const SUPABASE_URL = 'https://pygaukpeqlistxuiqctq.supabase.co';
const SUPABASE_KEY = 'REEMPLAZAR_CON_SUPABASE_SERVICE_ROLE_KEY';
const TELEGRAM_BOT_TOKEN = 'REEMPLAZAR_CON_TELEGRAM_BOT_TOKEN';
const DOCTORA_TELEGRAM_CHAT_ID = 'REEMPLAZAR_CON_CHAT_ID_NUMERICODE_LA_DOCTORA';
const OLLAMA_URL = 'http://localhost:11434/v1/chat/completions';
const OLLAMA_MODEL = 'llama3.2:latest';

const CLINICA_NOMBRE = 'Clínica de Fisioterapia';

// ===== Helpers =====
const http = this.helpers.httpRequest.bind(this);

async function sbGet(path) {
  return await http({
    url: `${SUPABASE_URL}/rest/v1/${path}`,
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
    json: true,
  });
}
async function sbPost(table, body) {
  return await http({
    url: `${SUPABASE_URL}/rest/v1/${table}`,
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    method: 'POST',
    body: JSON.stringify(body),
    json: true,
  });
}
async function sbPatch(table, query, body) {
  return await http({
    url: `${SUPABASE_URL}/rest/v1/${table}?${query}`,
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    method: 'PATCH',
    body: JSON.stringify(body),
    json: true,
  });
}
async function sbRpc(fn, params) {
  return await http({
    url: `${SUPABASE_URL}/rest/v1/rpc/${fn}`,
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json',
    },
    method: 'POST',
    body: JSON.stringify(params),
    json: true,
  });
}
async function tg(method, body) {
  return await http({
    url: `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/${method}`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    json: true,
  });
}
async function tgSend(chat_id, text, inline_keyboard) {
  const payload = { chat_id, text, parse_mode: 'HTML' };
  if (inline_keyboard) payload.reply_markup = { inline_keyboard };
  return await tg('sendMessage', payload);
}

async function ollamaParseDate(userText, todayISO) {
  const sys =
    `Hoy es ${todayISO}. Devuelve EXCLUSIVAMENTE un JSON {"fecha": "YYYY-MM-DD"}. ` +
    `Interpreta expresiones naturales en español ("mañana", "pasado mañana", "martes", ` +
    `"próximo viernes", "en 3 días", "20/05"). Si no puedes interpretar, devuelve {"fecha": null}. ` +
    `No agregues texto adicional ni markdown.`;
  try {
    const r = await http({
      url: OLLAMA_URL,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        messages: [
          { role: 'system', content: sys },
          { role: 'user', content: userText },
        ],
        temperature: 0.0,
      }),
      json: true,
    });
    const content = r?.choices?.[0]?.message?.content || '';
    const m = content.match(/\{[\s\S]*\}/);
    if (!m) return null;
    const parsed = JSON.parse(m[0]);
    return parsed?.fecha || null;
  } catch (e) {
    return null;
  }
}

function fmtHoraCR(hhmm) {
  const [h, m] = hhmm.split(':');
  let hh = parseInt(h, 10);
  const suf = hh >= 12 ? 'PM' : 'AM';
  hh = hh % 12;
  if (hh === 0) hh = 12;
  return `${hh}:${m} ${suf}`;
}
function prettyFechaCR(iso) {
  const months = [
    'enero','febrero','marzo','abril','mayo','junio',
    'julio','agosto','septiembre','octubre','noviembre','diciembre',
  ];
  const dow = ['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
  const d = new Date(iso + 'T12:00:00Z');
  return `${dow[d.getUTCDay()]} ${d.getUTCDate()} de ${months[d.getUTCMonth()]}`;
}
function todayISO_CR() {
  // Usa la zona horaria de Costa Rica sin depender del tz del host.
  const now = new Date();
  const crStr = now.toLocaleString('en-US', { timeZone: 'America/Costa_Rica' });
  const cr = new Date(crStr);
  return `${cr.getFullYear()}-${String(cr.getMonth()+1).padStart(2,'0')}-${String(cr.getDate()).padStart(2,'0')}`;
}

// ===== Parse del update =====
const items = $input.all();
if (!items.length) return items;
const update = items[0].json;

const cb = update.callback_query;
const msg = update.message || cb?.message;
const chatId = msg?.chat?.id;
const text = (update.message?.text || update.message?.caption || cb?.data || '').toString();
const callbackData = cb?.data;
const messageId = msg?.message_id;

if (cb) {
  await tg('answerCallbackQuery', { callback_query_id: cb.id });
}

// ===== Doctora? → relay handler =====
if (String(chatId) === String(DOCTORA_TELEGRAM_CHAT_ID)) {
  return await doctoraHandler(text);
}

// ===== Paciente handler =====
let conv = (await sbGet(`conversaciones?telegram_chat_id=eq.${chatId}&select=*`))[0];

if (!conv) {
  conv = (await sbPost('conversaciones', {
    telegram_chat_id: chatId,
    bot_activo: true,
    estado_flujo: 'onboarding',
  }))[0];
  await sbPost('mensajes', {
    conversacion_id: conv.id,
    emisor: 'paciente',
    texto: text,
    telegram_message_id: messageId,
  });
  await tgSend(chatId, `Bienvenido a ${CLINICA_NOMBRE} 🙌\n\nPara continuar, envíanos tu número de cédula.`);
  return [];
}

await sbPost('mensajes', {
  conversacion_id: conv.id,
  emisor: 'paciente',
  texto: text,
  telegram_message_id: messageId,
});

if (!conv.bot_activo) {
  // Relay hacia la doctora (sin responder al paciente)
  const pil = conv.paciente_id
    ? (await sbGet(`pacientes?id=eq.${conv.paciente_id}&select=nombre,cedula`))[0]
    : null;
  const nombre = pil?.nombre || 'Paciente';
  const sd = $getWorkflowStaticData('global');
  sd.active_conversacion_id = conv.id;
  sd.active_paciente_nombre = nombre;
  await sbPatch('conversaciones', `id=eq.${conv.id}`, { ultimo_mensaje: new Date().toISOString() });
  if (text) {
    await tgSend(
      DOCTORA_TELEGRAM_CHAT_ID,
      `📩 <b>${nombre}</b> (cédula ${pil?.cedula || '?'}):\n\n${text}`
    );
  }
  return [];
}

const estado = conv.estado_flujo || 'idle';
const dt = conv.datos_temporales || {};

switch (estado) {
  case 'onboarding':          return await handleOnboarding();
  case 'registrando_nombre':  return await handleRegistrandoNombre();
  case 'registrando_telefono':return await handleRegistrandoTelefono();
  case 'menu':                return await handleMenu();
  case 'ag_servicio':         return await handleAgServicio();
  case 'ag_fecha':            return await handleAgFecha();
  case 'ag_slot':             return await handleAgSlot();
  case 'ag_confirmacion':     return await handleAgConfirmacion();
  case 'esperando_profesional':return await handleRelayPaciente();
  case 'idle':
  default:                    return await handleIdle();
}

// ============================================================================
// Handlers de estado (paciente)
// ============================================================================

async function goMenu() {
  await sbPatch('conversaciones', `id=eq.${conv.id}`, {
    estado_flujo: 'menu',
    datos_temporales: null,
  });
  await tgSend(
    chatId,
    `¿Qué deseas hacer?`,
    [
      [{ text: 'Agendar cita', callback_data: 'agendar' }],
      [{ text: 'Hablar con un profesional', callback_data: 'profesional' }],
    ]
  );
  return [];
}

async function handleIdle() {
  if (text === '/menu' || text === '/start') return await goMenu();
  await tgSend(chatId, `Usa /menu para ver las opciones disponibles.`);
  return [];
}

async function handleOnboarding() {
  const cedula = text.trim();
  if (!cedula) {
    await tgSend(chatId, `Por favor, envíanos tu número de cédula.`);
    return [];
  }
  const rows = await sbGet(`pacientes?cedula=eq.${encodeURIComponent(cedula)}&select=*`);
  if (rows.length) {
    const pil = rows[0];
    await sbPatch('conversaciones', `id=eq.${conv.id}`, {
      paciente_id: pil.id,
      estado_flujo: 'menu',
    });
    await tgSend(
      chatId,
      `Hola ${pil.nombre.split(' ')[0]} 👋\n\n¿Qué deseas hacer?`,
      [
        [{ text: 'Agendar cita', callback_data: 'agendar' }],
        [{ text: 'Hablar con un profesional', callback_data: 'profesional' }],
      ]
    );
    return [];
  }
  await sbPatch('conversaciones', `id=eq.${conv.id}`, {
    estado_flujo: 'registrando_nombre',
    datos_temporales: { cedula },
  });
  await tgSend(chatId, `No te encontramos en nuestro sistema. Para registrarte, envíanos tu nombre completo.`);
  return [];
}

async function handleRegistrandoNombre() {
  const nombre = text.trim();
  if (!nombre) {
    await tgSend(chatId, `Por favor, envía tu nombre completo.`);
    return [];
  }
  await sbPatch('conversaciones', `id=eq.${conv.id}`, {
    estado_flujo: 'registrando_telefono',
    datos_temporales: { ...dt, nombre },
  });
  await tgSend(
    chatId,
    `Gracias ${nombre.split(' ')[0]}. ¿Cuál es tu número de teléfono? ` +
    `(lo usaremos solo para recordatorios)`
  );
  return [];
}

async function handleRegistrandoTelefono() {
  const telefono = text.trim();
  if (!telefono) {
    await tgSend(chatId, `Por favor, envía tu número de teléfono.`);
    return [];
  }
  const inserted = await sbPost('pacientes', {
    cedula: dt.cedula,
    nombre: dt.nombre,
    telefono,
  });
  const pil = inserted[0];
  await sbPatch('conversaciones', `id=eq.${conv.id}`, {
    paciente_id: pil.id,
    estado_flujo: 'menu',
    datos_temporales: null,
  });
  await tgSend(
    chatId,
    `Registro completo ✅\n\n¿Qué deseas hacer?`,
    [
      [{ text: 'Agendar cita', callback_data: 'agendar' }],
      [{ text: 'Hablar con un profesional', callback_data: 'profesional' }],
    ]
  );
  return [];
}

async function handleMenu() {
  if (callbackData === 'agendar')        return await goAgServicio();
  if (callbackData === 'profesional')    return await goProfesional();
  if (text === '/menu' || text === '/start') return await goMenu();
  await tgSend(chatId, `Usa los botones de abajo o /menu para ver las opciones.`);
  return [];
}

async function goAgServicio() {
  const trats = await sbGet(
    'tratamientos?activo=eq.true&select=id,nombre,duracion_minutos&order=nombre.asc'
  );
  if (!trats.length) {
    await tgSend(chatId, `No hay tratamientos disponibles por ahora.`);
    return [];
  }
  const keyboard = trats.map(t => [
    { text: `${t.nombre} (${t.duracion_minutos} min)`, callback_data: `srv:${t.id}` },
  ]);
  await sbPatch('conversaciones', `id=eq.${conv.id}`, { estado_flujo: 'ag_servicio' });
  await tgSend(chatId, `¿Qué tratamiento deseas agendar?`, keyboard);
  return [];
}

async function handleAgServicio() {
  if (callbackData && callbackData.startsWith('srv:')) {
    const tratamientoId = callbackData.substring(4);
    const trat = (
      await sbGet(`tratamientos?id=eq.${tratamientoId}&select=id,nombre,duracion_minutos`)
    )[0];
    if (!trat) return await goAgServicio();
    await sbPatch('conversaciones', `id=eq.${conv.id}`, {
      estado_flujo: 'ag_fecha',
      datos_temporales: {
        tratamiento_id: trat.id,
        tratamiento_nombre: trat.nombre,
        duracion_minutos: trat.duracion_minutos,
      },
    });
    await tgSend(
      chatId,
      `Elegiste: <b>${trat.nombre}</b>\n\n¿Para qué día? ` +
      `Puedes escribir "mañana", "martes", o una fecha en formato DD/MM.`
    );
    return [];
  }
  await tgSend(chatId, `Toca uno de los botones de tratamiento de arriba 👆`);
  return [];
}

async function handleAgFecha() {
  if (callbackData === 'cancelar') return await goMenu();
  if (!text) {
    await tgSend(chatId, `Escribe una fecha por favor.`);
    return [];
  }

  // 1) Ollama parsea la fecha natural a ISO
  const todayCR = todayISO_CR();
  let fechaISO = await ollamaParseDate(text, todayCR);

  // 2) Fallback regex DD/MM o DD/MM/YYYY
  if (!fechaISO) {
    const m = text.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
    if (m) {
      const dd = m[1].padStart(2, '0');
      const mm = m[2].padStart(2, '0');
      let yy = m[3] || String(new Date().getFullYear());
      if (yy.length === 2) yy = '20' + yy;
      fechaISO = `${yy}-${mm}-${dd}`;
    }
  }

  if (!fechaISO) {
    await tgSend(chatId, `No entendí la fecha 🤔. Prueba con "mañana", "martes", o "DD/MM".`);
    return [];
  }

  // 3) Consulta slots a la BD
  const slots = await sbRpc('slots_disponibles', {
    p_tratamiento_id: dt.tratamiento_id,
    p_fecha: fechaISO,
  });
  if (!slots || !slots.length) {
    await tgSend(
      chatId,
      `La clínica no atiende ese día, o todos los slots están bloqueados. Prueba con otro día.`
    );
    return [];
  }

  const disp = slots.filter(s => s.disponible);
  if (!disp.length) {
    await tgSend(chatId, `No hay slots disponibles ese día. Prueba con otro.`);
    return [];
  }

  // 4) Teclado con slots disponibles (4 por fila) + Cancelar
  const buttons = disp.map(s => ({
    text: fmtHoraCR(s.slot_hora.slice(0, 5)),
    callback_data: `slot:${s.slot_hora.slice(0, 5)}|${s.periodo}`,
  }));
  const kb = [];
  for (let i = 0; i < buttons.length; i += 4) kb.push(buttons.slice(i, i + 4));
  kb.push([{ text: '❌ Cancelar', callback_data: 'cancelar' }]);

  await sbPatch('conversaciones', `id=eq.${conv.id}`, {
    estado_flujo: 'ag_slot',
    datos_temporales: { ...dt, fecha: fechaISO },
  });
  await tgSend(
    chatId,
    `Horarios disponibles para <b>${prettyFechaCR(fechaISO)}</b>:\n\nElige una hora 👇`,
    kb
  );
  return [];
}

async function handleAgSlot() {
  if (callbackData === 'cancelar') return await goMenu();
  if (!callbackData || !callbackData.startsWith('slot:')) {
    await tgSend(chatId, `Toca uno de los botones de horario de arriba 👆 o /menu para cancelar.`);
    return [];
  }

  const payload = callbackData.substring(5); // "HH:MM|periodo"
  const [hhmm, periodo] = payload.split('|');

  // Re-verifica disponibilidad (slot tomado mientras el paciente decidía)
  const slots = await sbRpc('slots_disponibles', {
    p_tratamiento_id: dt.tratamiento_id,
    p_fecha: dt.fecha,
  });
  const slot = slots?.find(s => s.slot_hora.slice(0, 5) === hhmm);
  if (!slot || !slot.disponible) {
    await tgSend(chatId, `Ese horario ya no está disponible. Elige otro 👇`);
    const disp = slots?.filter(s => s.disponible) || [];
    if (disp.length) {
      const buttons = disp.map(s => ({
        text: fmtHoraCR(s.slot_hora.slice(0, 5)),
        callback_data: `slot:${s.slot_hora.slice(0, 5)}|${s.periodo}`,
      }));
      const kb = [];
      for (let i = 0; i < buttons.length; i += 4) kb.push(buttons.slice(i, i + 4));
      kb.push([{ text: '❌ Cancelar', callback_data: 'cancelar' }]);
      await tgSend(chatId, `Horarios disponibles:`, kb);
    } else {
      await goMenu();
    }
    return [];
  }

  const horaPretty = fmtHoraCR(hhmm);
  const fechaPretty = prettyFechaCR(dt.fecha);
  const pil = (await sbGet(`pacientes?id=eq.${conv.paciente_id}&select=nombre,cedula`))[0];

  await sbPatch('conversaciones', `id=eq.${conv.id}`, {
    estado_flujo: 'ag_confirmacion',
    datos_temporales: { ...dt, slot_hora: hhmm, slot_periodo: periodo },
  });

  await tgSend(
    chatId,
    `Confirma los datos:\n\n` +
    `Nombre: <b>${pil?.nombre || '?'}</b>\n` +
    `Cédula: ${pil?.cedula || '?'}\n` +
    `Tratamiento: <b>${dt.tratamiento_nombre}</b>\n` +
    `Fecha: <b>${fechaPretty} a las ${horaPretty}</b>`,
    [
      [{ text: '✅ Confirmar', callback_data: 'confirmar' }],
      [{ text: '❌ Cancelar',  callback_data: 'cancelar' }],
    ]
  );
  return [];
}

async function handleAgConfirmacion() {
  if (callbackData === 'cancelar') return await goMenu();
  if (callbackData !== 'confirmar') {
    await tgSend(chatId, `Toca "Confirmar" o "Cancelar" 👆`);
    return [];
  }

  // Re-verifica disponibilidad justo antes de persistir (sin reservas temporales
  // en el MVP; segunda validación para evitar carrera).
  const slots = await sbRpc('slots_disponibles', {
    p_tratamiento_id: dt.tratamiento_id,
    p_fecha: dt.fecha,
  });
  const slot = slots?.find(s => s.slot_hora.slice(0, 5) === dt.slot_hora);
  if (!slot || !slot.disponible) {
    await tgSend(chatId, `Lo sentimos, el slot acaba de ocuparse 😕. Elige otro horario.`);
    const disp = slots?.filter(s => s.disponible) || [];
    const buttons = disp.map(s => ({
      text: fmtHoraCR(s.slot_hora.slice(0, 5)),
      callback_data: `slot:${s.slot_hora.slice(0, 5)}|${s.periodo}`,
    }));
    const kb = [];
    for (let i = 0; i < buttons.length; i += 4) kb.push(buttons.slice(i, i + 4));
    kb.push([{ text: '❌ Cancelar', callback_data: 'cancelar' }]);
    await sbPatch('conversaciones', `id=eq.${conv.id}`, { estado_flujo: 'ag_slot' });
    await tgSend(chatId, `Horarios disponibles:`, kb);
    return [];
  }

  // Persistencia de la cita.
  // dt.fecha = "YYYY-MM-DD", dt.slot_hora = "HH:MM" (hora local CR, UTC-6).
  const fechaHrCR = `${dt.fecha} ${dt.slot_hora}:00`;  // "YYYY-MM-DD HH:MM:SS"
  const dcr = new Date(`${dt.fecha}T${dt.slot_hora}:00-06:00`);
  const utcISO = dcr.toISOString();

  await sbPost('citas', {
    paciente_id: conv.paciente_id,
    tratamiento_id: dt.tratamiento_id,
    fecha_hora_utc: utcISO,
    fecha_hora_cr: fechaHrCR,
    periodo: dt.slot_periodo,
    estado: 'confirmada',
    bot_origen: true,
  });

  await sbPatch('conversaciones', `id=eq.${conv.id}`, {
    estado_flujo: 'idle',
    datos_temporales: null,
  });

  const fechaPretty = prettyFechaCR(dt.fecha);
  const horaPretty = fmtHoraCR(dt.slot_hora);
  await tgSend(
    chatId,
    `¡Cita confirmada ✅!\n\nTe veremos el <b>${fechaPretty}</b> a las <b>${horaPretty}</b>.\n\n` +
    `Si necesitas cambios, escribe /menu para ver las opciones.`
  );
  return [];
}

async function goProfesional() {
  const pil = conv.paciente_id
    ? (await sbGet(`pacientes?id=eq.${conv.paciente_id}&select=nombre,cedula`))[0]
    : null;
  await sbPatch('conversaciones', `id=eq.${conv.id}`, {
    estado_flujo: 'esperando_profesional',
    bot_activo: false,
  });
  const sd = $getWorkflowStaticData('global');
  sd.active_conversacion_id = conv.id;
  sd.active_paciente_nombre = pil?.nombre || 'Paciente';

  await tgSend(chatId, `Te estoy conectando con un profesional. En breve responderán ⏳`);
  await tgSend(
    DOCTORA_TELEGRAM_CHAT_ID,
    `📞 El paciente <b>${sd.active_paciente_nombre}</b> ` +
    `(cédula ${pil?.cedula || '?'}) solicita hablar con un profesional.\n\n` +
    `Escribe aquí para responderle. Usa /ayuda para ver los comandos.`
  );
  return [];
}

async function handleRelayPaciente() {
  const pil = conv.paciente_id
    ? (await sbGet(`pacientes?id=eq.${conv.paciente_id}&select=nombre,cedula`))[0]
    : null;
  const nombre = pil?.nombre || 'Paciente';
  const sd = $getWorkflowStaticData('global');
  sd.active_conversacion_id = conv.id;
  sd.active_paciente_nombre = nombre;
  await sbPatch('conversaciones', `id=eq.${conv.id}`, {
    ultimo_mensaje: new Date().toISOString(),
  });
  if (text) {
    await tgSend(
      DOCTORA_TELEGRAM_CHAT_ID,
      `📩 <b>${nombre}</b> (cédula ${pil?.cedula || '?'}):\n\n${text}`
    );
  }
  return [];
}

// ============================================================================
// Handler de la doctora (relay + comandos)
// ============================================================================
async function doctoraHandler(text) {
  const sd = $getWorkflowStaticData('global');
  const t = (text || '').trim();
  if (!t) return [];

  if (t === '/ayuda') {
    await tgSend(
      DOCTORA_TELEGRAM_CHAT_ID,
      `Comandos disponibles:\n` +
      `/pacientes — lista conversaciones esperando respuesta\n` +
      `/responder <id> — activa la conversación con ese paciente\n` +
      `/devolver — devuelve el control al bot en la conversación activa\n` +
      `/ayuda — esta ayuda\n\n` +
      `Escribir un mensaje normal lo reenvía al último paciente activo.`
    );
    return [];
  }

  if (t === '/pacientes') {
    const list = await sbGet(
      `conversaciones?bot_activo=eq.false` +
      `&estado_flujo=eq.esperando_profesional` +
      `&select=id,paciente_id,ultimo_mensaje` +
      `&order=ultimo_mensaje.desc.nullslast&limit=10`
    );
    if (!list.length) {
      await tgSend(DOCTORA_TELEGRAM_CHAT_ID, `No hay pacientes esperando. 🙌`);
      return [];
    }
    const ids = list.map(c => c.paciente_id).filter(Boolean);
    let pacientes = {};
    if (ids.length) {
      const rows = await sbGet(`pacientes?id=in.(${ids.join(',')})&select=id,nombre,cedula`);
      rows.forEach(p => (pacientes[p.id] = p));
    }
    let msg = `📞 Pacientes esperando:\n\n`;
    list.forEach((c, i) => {
      const p = pacientes[c.paciente_id] || {};
      msg += `<b>${i + 1}.</b> ${p.nombre || '(sin nombre)'} — ${p.cedula || '?'}\n   <code>/responder ${c.id}</code>\n`;
    });
    await tgSend(DOCTORA_TELEGRAM_CHAT_ID, msg);
    return [];
  }

  if (t.startsWith('/responder')) {
    const m = t.match(/\/responder\s+([0-9a-f-]{36})/i);
    if (!m) {
      await tgSend(
        DOCTORA_TELEGRAM_CHAT_ID,
        `Uso: <code>/responder &lt;id&gt;</code>\nEl id debe ser el UUID de la conversación (ver /pacientes).`
      );
      return [];
    }
    const targetId = m[1];
    const convRow = (
      await sbGet(`conversaciones?id=eq.${targetId}&select=id,paciente_id`)
    )[0];
    if (!convRow) {
      await tgSend(DOCTORA_TELEGRAM_CHAT_ID, `No encontré esa conversación 😕`);
      return [];
    }
    const pil = (await sbGet(`pacientes?id=eq.${convRow.paciente_id}&select=nombre,cedula`))[0];
    sd.active_conversacion_id = convRow.id;
    sd.active_paciente_nombre = pil?.nombre || '(paciente)';
    await tgSend(
      DOCTORA_TELEGRAM_CHAT_ID,
      `✅ Conversación activa con <b>${sd.active_paciente_nombre}</b>. Escribe tu mensaje y se reenviará.`
    );
    return [];
  }

  if (t === '/devolver' || t === '/devolver@') {
    const convId = sd.active_conversacion_id;
    if (!convId) {
      await tgSend(
        DOCTORA_TELEGRAM_CHAT_ID,
        `No hay conversación activa. Usa /pacientes y luego /responder <id>.`
      );
      return [];
    }
    const convRow = (
      await sbGet(`conversaciones?id=eq.${convId}&select=id,paciente_id,telegram_chat_id`)
    )[0];
    if (!convRow) {
      await tgSend(DOCTORA_TELEGRAM_CHAT_ID, `No encontré la conversación activa 😕`);
      sd.active_conversacion_id = null;
      return [];
    }
    const pil = (await sbGet(`pacientes?id=eq.${convRow.paciente_id}&select=nombre`))[0];
    const nombre = pil?.nombre || 'el paciente';
    await sbPatch('conversaciones', `id=eq.${convId}`, {
      bot_activo: true,
      estado_flujo: 'idle',
    });
    if (convRow.telegram_chat_id) {
      await tgSend(
        convRow.telegram_chat_id,
        `El profesional ha terminado. Si necesitas algo más, usa /menu para ver las opciones 🙌`
      );
    }
    await tgSend(
      DOCTORA_TELEGRAM_CHAT_ID,
      `✅ Control devuelto al bot en la conversación de <b>${nombre}</b>.`
    );
    sd.active_conversacion_id = null;
    sd.active_paciente_nombre = null;
    return [];
  }

  // Mensaje normal → reenvía a la conversación activa
  if (!sd.active_conversacion_id) {
    await tgSend(
      DOCTORA_TELEGRAM_CHAT_ID,
      `No hay una conversación activa. Usa /pacientes y luego /responder <id> antes de escribirle a un paciente.`
    );
    return [];
  }
  const convRow = (
    await sbGet(`conversaciones?id=eq.${sd.active_conversacion_id}&select=id,telegram_chat_id,paciente_id`)
  )[0];
  if (!convRow || !convRow.telegram_chat_id) {
    await tgSend(DOCTORA_TELEGRAM_CHAT_ID, `La conversación activa ya no es válida 😕`);
    sd.active_conversacion_id = null;
    return [];
  }
  await sbPost('mensajes', {
    conversacion_id: convRow.id,
    emisor: 'doctora',
    texto: t,
  });
  await tgSend(convRow.telegram_chat_id, t);
  return [];
}

// ============================================================================
// Fin del handler
// ============================================================================