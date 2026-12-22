# Restaurant Order Manager (React + Supabase)

Real multi-device restaurant ordering system with:

- **Customer public ordering page** (`/order`)
- **Staff login** with roles: admin, manager, waiter, kitchen
- **Realtime sync** – orders appear instantly on all devices
- Dashboard, Menu management, Take Order, Active Orders, History

---

## 1. Create a Supabase project

1. Go to [Supabase](https://supabase.com) and create a project.
2. Wait until the project is ready.

## 2. Database setup — required before deployment

The repository currently does **not** contain the `supabase/schema.sql` file referenced by older setup instructions. Do not run guessed SQL or deploy this app against an empty or unverified database.

Before using the app with a new Supabase project, obtain and review the matching database schema and Row Level Security policies for the current application version. Confirm the required tables, columns, triggers, storage buckets, and policies before applying any SQL.

## 3. Configure the React app

Copy the example environment file:

```bash
cp .env.example .env
```

Replace both placeholders in `.env` with the Project URL and anon/public key from **Supabase → Project Settings → API**:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
```

Never put a Supabase service-role key in a `VITE_*` variable or commit real credentials to the repository.

## 4. Install and run

```bash
npm install
npm run dev
```

Open the URL shown by Vite (usually http://localhost:5173).

- Customer page: http://localhost:5173/order
- Staff login: http://localhost:5173/login

## 5. Deployment

The frontend can be deployed to Vercel, Netlify, or Cloudflare Pages. Configure the two frontend environment variables in the hosting provider's project settings.

**Pre-deployment checklist:** verify the database schema and RLS policies, staff profile provisioning, storage privacy, and order/stock transaction behavior in a non-production environment first.
