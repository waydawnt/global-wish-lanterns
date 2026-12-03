# 🏮 Global Wish Lanterns

A real-time 3D web app: type a wish and watch it float into the night sky as a glowing lantern that everyone online sees instantly. Live at **[globalwishes.in](https://globalwishes.in)**.

| Part | Stack | Hosted on |
|---|---|---|
| `frontend/` | React 19, Vite, Three.js, socket.io-client | GitHub Pages (`gh-pages` branch) |
| `backend/` | Express 5, Socket.IO, Mongoose | Render |
| Database | MongoDB Atlas | — |

## Local development

```bash
# Backend
cd backend
cp .env.example .env      # fill in MONGO_URI, ADMIN_PASSWORD, MONGO_DB_NAME=wishes-dev
npm install
npm start                 # http://localhost:5000
npm test

# Frontend (in another terminal)
cd frontend
npm install
echo VITE_API_URL=http://localhost:5000 > .env.development.local   # dev server uses local backend
npm run dev               # http://localhost:5173
```

## Deploying

The two halves deploy separately.

**Backend (Render).** Push to `main`; Render redeploys automatically (if auto-deploy is on).
Required environment variables on Render: `MONGO_URI`, `ADMIN_PASSWORD`.

**Frontend (GitHub Pages).**

```bash
git push origin main      # save the source code
cd frontend
npm run deploy            # builds to dist/ and pushes dist/ to the gh-pages branch
```

`public/CNAME` keeps the `globalwishes.in` custom domain attached on every deploy.
Never edit the `gh-pages` branch by hand — it is overwritten on each deploy.

## Admin dashboard

Visit `https://globalwishes.in/#/admin` and enter `ADMIN_PASSWORD` to review and bulk-delete wishes.
