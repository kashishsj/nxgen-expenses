# NXGen Expenses

A responsive team expense and earnings tracker built with HTML, CSS, JavaScript, Supabase Auth, and PostgreSQL row level security.

## 1. Create the Supabase project

1. Create a project at [supabase.com](https://supabase.com) and save its database password somewhere safe.
2. In the project dashboard, open **SQL Editor → New query**.
3. Open `schema.sql`, copy all of it into the editor, and click **Run**. This creates the tables, indexes, registration trigger, and RLS policies.
4. Find your project URL and anon/publishable key in **Project Settings → API** (the key is safe for a browser app when RLS is enabled). Never use a `service_role` or secret key in this project.
5. For local development, create a `config.js` file in the project root containing:

```js
window.NXGEN_CONFIG = {
  supabaseUrl: 'https://YOUR_PROJECT_REF.supabase.co',
  supabaseAnonKey: 'YOUR_SUPABASE_ANON_KEY'
};
```

`config.js` is intentionally not committed; the app displays a setup message when it is missing.

## 2. Start the app locally

In Terminal, change to this project folder (quote the space at the end of its parent folder name):

```sh
cd "$HOME/Desktop/NXGen expenses "
python3 -m http.server 8000
```

Open <http://localhost:8000>. You can also open the folder in VS Code and use the Live Server extension. Supabase calls need an internet connection.

## 3. Create the single admin account

1. Use **Create an account** in the app with your own email and password. All public registrations receive the `member` role; the registration form does not offer role selection.
2. If email confirmation is enabled, follow the link in your inbox and then sign in.
3. In Supabase **SQL Editor**, run this command with your exact registered email:

```sql
update public.profiles
set role = 'admin'
where email = 'you@example.com';
```

4. Sign out and back in. Your account will now show the team dashboard.

The database has a unique partial index allowing only one admin. Promoting another account will fail until the existing admin is demoted. Only a project owner/authorized database operator should run role changes in SQL Editor. Do not add a public profile update policy.

## 4. Configure email and deployment

For local email confirmation, add `http://localhost:8000` to **Authentication → URL Configuration → Redirect URLs**. For GitHub Pages, add the deployed HTTPS origin and set it as the site URL. In the GitHub repository, add Actions secrets named `SUPABASE_URL` and `SUPABASE_ANON_KEY` (the project URL and anon/publishable key from Supabase), then run the **Deploy NXGen Expenses** workflow or push to `main`. The workflow writes a deployment-only `config.js` from those secrets before publishing. Confirm the workflow completed successfully and the GitHub Pages environment has the new deployment. Never store a service-role or secret key in GitHub Pages configuration.

For Render Static Site, set the **Build Command** to `node render-build.js` and the **Publish Directory** to `.`. The script accepts either `SUPABASE_URL` / `SUPABASE_ANON_KEY` or Supabase's `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` variable names. It also accepts copied `NAME=value` entries and stops the build with a clear error if a value is missing or invalid. In Supabase Auth URL Configuration, allow the Render HTTPS origin.

## How the app is organized

- `index.html` contains the sign-in/registration screen, member and admin dashboards, transaction list, and entry dialog.
- `styles.css` contains the responsive layout and visual styles.
- `app.js` initializes Supabase, handles sessions, loads data, renders summaries, filters and exports CSV, and writes transactions.
- `schema.sql` defines the database structure, indexes, constraints, trigger, and row level security.

## Data access and security

- New `auth.users` rows trigger creation of a profile whose role is always `member`; user metadata cannot set the role.
- Members can select their own profile and transactions and can insert, edit, or delete only their own transactions.
- The database checks the admin role for team-wide reads. Hiding admin UI is only a usability measure; RLS is the actual access control.
- Profile updates are not granted to logged-in users. Admin promotion is a database owner action.
- Inputs are checked in the browser and again with database constraints. The public anon key is not a secret; the service-role key must never be put in frontend code.

## Notes

This is a static browser app, so currency is set to INR in `app.js`. Change `CURRENCY` there if the team uses a different currency. Supabase Auth settings control password rules and email confirmation. Keep database backups enabled in Supabase before using this for important financial records.
