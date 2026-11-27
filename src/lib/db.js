import { createClient } from '@supabase/supabase-js'
import { createLocalDb } from './localDb'
import { createSupabaseDb } from './supabaseDb'
import { createServerDb } from './serverDb'

// Três formas de funcionar:
//  - 'server':   versão do portátil (executável), com o servidor local
//  - 'supabase': site online (Vercel), com base de dados partilhada
//  - 'local':    só neste navegador (testes / plano B)
const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY
const backend = import.meta.env.VITE_BACKEND === 'server' ? 'server' : url && key ? 'supabase' : 'local'

export const isServerMode = backend === 'server'
export const isLocalMode = backend === 'local'
export const db =
  backend === 'server' ? createServerDb() : backend === 'supabase' ? createSupabaseDb(createClient(url, key)) : createLocalDb()
