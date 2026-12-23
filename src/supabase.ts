import { createClient } from '@supabase/supabase-js'

// Clé « publishable » : publique par conception, protégée par les règles RLS.
export const supabase = createClient(
  'https://btvkbocjadgkweisxdjg.supabase.co',
  'sb_publishable_o-qW9yF_LxT1hApCEXa6zQ_jzP7_w9U'
)

// Clé « anon » : publique, requise par la fonction d'inscription
export const FUNCTIONS_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJ0dmtib2NqYWRna3dlaXN4ZGpnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc5OTEyMDAsImV4cCI6MjExMzU2NzIwMH0.nczWHecwUMiE-cwffC3kciIwxzfhjPtPB-EnlV_mr5I'
