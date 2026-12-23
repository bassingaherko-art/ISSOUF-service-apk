import { createClient } from '@supabase/supabase-js'

// Clé « publishable » : publique par conception, protégée par les règles RLS.
export const supabase = createClient(
  'https://btvkbocjadgkweisxdjg.supabase.co',
  'sb_publishable_o-qW9yF_LxT1hApCEXa6zQ_jzP7_w9U'
)
