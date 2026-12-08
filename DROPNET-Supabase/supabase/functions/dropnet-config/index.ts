
// Edge Function: endpoint público somente para leitura; escrita exige usuário autenticado
// e e-mail presente em ADMIN_EMAILS. SERVICE_ROLE_KEY fica apenas nos secrets do Supabase.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' },
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const url = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const adminEmails = (Deno.env.get('ADMIN_EMAILS') || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  if (req.method === 'GET') {
    const { data, error } = await admin.from('dropnet_config').select('config,version,updated_at').eq('id', 1).single();
    if (error) return json({ error: error.message }, 500);
    // Retorna o JSON puro para o aplicativo, com metadados no cabeçalho.
    return new Response(JSON.stringify(data.config), {
      headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
        'X-Dropnet-Version': String(data.version), 'X-Dropnet-Updated': String(data.updated_at ?? '') },
    });
  }

  if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405);
  const authHeader = req.headers.get('Authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Login obrigatório.' }, 401);
  const { data: userData, error: userError } = await admin.auth.getUser(token);
  if (userError || !userData.user) return json({ error: 'Sessão inválida.' }, 401);
  const email = (userData.user.email || '').toLowerCase();
  if (!adminEmails.includes(email)) return json({ error: 'Usuário sem permissão de administrador.' }, 403);

  let body: { config?: unknown };
  try { body = await req.json(); } catch { return json({ error: 'JSON de envio inválido.' }, 400); }
  if (!body.config || typeof body.config !== 'object' || Array.isArray(body.config)) {
    return json({ error: 'A propriedade config precisa ser um objeto JSON.' }, 400);
  }
  const { error } = await admin.rpc('dropnet_update_config', { new_config: body.config });
  if (error) return json({ error: error.message }, 500);
  const { data: saved } = await admin.from('dropnet_config').select('version,updated_at').eq('id', 1).single();
  return json({ ok: true, version: saved?.version, updated_at: saved?.updated_at });
});
