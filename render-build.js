/* Build-time config for the Render static site. Supports both the project's
   variable names and the NEXT_PUBLIC_* names shown by Supabase's dashboard. */
const fs = require('node:fs');

function readValue(names) {
  for (const name of names) {
    let value = process.env[name]?.trim();
    if (!value) continue;

    // Accept either a raw value or a copied dotenv assignment such as
    // NEXT_PUBLIC_SUPABASE_URL=https://example.supabase.co.
    const assignment = value.match(/^[A-Z][A-Z0-9_]*\s*=\s*([\s\S]*)$/);
    if (assignment) value = assignment[1].trim();
    value = value.replace(/^(['"])([\s\S]*)\1$/, '$2').trim();
    if (value) return value;
  }
  return '';
}

const supabaseUrl = readValue(['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL']);
const supabaseAnonKey = readValue([
  'SUPABASE_ANON_KEY',
  'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
]);

if (!/^https:\/\/.+\.supabase\.co\/?$/.test(supabaseUrl)) {
  throw new Error('Missing or invalid Supabase URL. Set SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL in Render.');
}
if (!supabaseAnonKey || !/^(sb_publishable_|eyJ)/.test(supabaseAnonKey)) {
  throw new Error('Missing or invalid Supabase publishable/anon key. Set SUPABASE_ANON_KEY or its NEXT_PUBLIC_* equivalent in Render.');
}

fs.writeFileSync('config.js', `window.NXGEN_CONFIG = ${JSON.stringify({ supabaseUrl, supabaseAnonKey })};\n`);
console.log('Created config.js with valid Supabase configuration.');
