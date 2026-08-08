import { supabase } from '@/lib/supabase';

export const revalidate = 30; // refresh every 30s

const PERIODO_LABEL = {
  manana: 'Mañana',
  tarde: 'Tarde',
  tarde_noche: 'Tarde-noche',
  noche: 'Noche',
};

const ESTADO_LABEL = {
  pendiente_confirmacion: 'Pendiente',
  confirmada: 'Confirmada',
  cancelada: 'Cancelada',
  completada: 'Completada',
  no_asistio: 'No asistió',
};

const ESTADO_STYLE = {
  pendiente_confirmacion: 'bg-amber-100 text-amber-800',
  confirmada: 'bg-emerald-100 text-emerald-800',
  cancelada: 'bg-rose-100 text-rose-800',
  completada: 'bg-slate-100 text-slate-800',
  no_asistio: 'bg-rose-100 text-rose-800',
};

function fmtCR(ts) {
  const d = new Date(ts);
  return new Intl.DateTimeFormat('es-CR', {
    weekday: 'short', day: '2-digit', month: 'short',
    hour: '2-digit', minute: '2-digit',
    timeZone: 'America/Costa_Rica',
  }).format(d);
}

async function getUpcomingCitas() {
  const nowCR = new Date().toISOString();
  const { data, error } = await supabase
    .from('citas')
    .select(`
      id,
      fecha_hora_cr,
      periodo,
      estado,
      bot_origen,
      pacientes ( nombre, cedula ),
      tratamientos ( nombre )
    `)
    .in('estado', ['confirmada', 'pendiente_confirmacion'])
    .gte('fecha_hora_utc', nowCR)
    .order('fecha_hora_utc', { ascending: true })
    .limit(100);

  if (error) throw error;
  return data || [];
}

export default async function Page() {
  let citas = [];
  let err = null;
  try {
    citas = await getUpcomingCitas();
  } catch (e) {
    err = e.message;
  }

  return (
    <main className="max-w-5xl mx-auto px-4 py-10">
      <header className="flex items-baseline justify-between mb-8">
        <div>
          <h1 className="text-2xl font-semibold">Clínica de Fisioterapia</h1>
          <p className="text-slate-500">Próximas citas (vista demo)</p>
        </div>
        <span className="text-xs text-slate-400">
          {citas.length} cita{citas.length === 1 ? '' : 's'} · actualización cada 30s
        </span>
      </header>

      {err && (
        <div className="bg-rose-50 text-rose-700 border border-rose-200 rounded-lg p-4 mb-6">
          Error cargando citas: <code>{err}</code>
        </div>
      )}

      {!err && citas.length === 0 && (
        <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-slate-500">
          No hay próximas citas.
        </div>
      )}

      {citas.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="text-left font-medium py-3 px-4">Paciente</th>
                <th className="text-left font-medium py-3 px-4">Cédula</th>
                <th className="text-left font-medium py-3 px-4">Tratamiento</th>
                <th className="text-left font-medium py-3 px-4">Fecha y hora</th>
                <th className="text-left font-medium py-3 px-4">Periodo</th>
                <th className="text-left font-medium py-3 px-4">Estado</th>
                <th className="text-left font-medium py-3 px-4">Origen</th>
              </tr>
            </thead>
            <tbody>
              {citas.map((c) => (
                <tr key={c.id} className="border-b border-slate-100 last:border-0">
                  <td className="py-3 px-4 font-medium">
                    {c.pacientes?.nombre || '—'}
                  </td>
                  <td className="py-3 px-4 text-slate-600">
                    {c.pacientes?.cedula || '—'}
                  </td>
                  <td className="py-3 px-4">
                    {c.tratamientos?.nombre || '—'}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    {fmtCR(c.fecha_hora_cr)}
                  </td>
                  <td className="py-3 px-4 text-slate-600">
                    {PERIODO_LABEL[c.periodo] || c.periodo}
                  </td>
                  <td className="py-3 px-4">
                    <span className={`inline-flex px-2 py-1 rounded text-xs font-medium ${
                      ESTADO_STYLE[c.estado] || 'bg-slate-100 text-slate-800'
                    }`}>
                      {ESTADO_LABEL[c.estado] || c.estado}
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    {c.bot_origen ? (
                      <span className="text-xs px-2 py-1 rounded bg-indigo-50 text-indigo-700">Bot</span>
                    ) : (
                      <span className="text-xs px-2 py-1 rounded bg-slate-100 text-slate-600">Manual</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <footer className="mt-6 text-center text-xs text-slate-400">
        Bot · Telegram (demo) · Datos en Supabase · <span className="font-mono">n8n</span>
      </footer>
    </main>
  );
}