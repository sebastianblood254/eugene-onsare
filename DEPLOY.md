# Deployment guide for VISION.COM

## Local development with Git

1. **Install Git** from https://git-scm.com/download/win if not already installed.

2. **Navigate to the project**:
   ```powershell
   cd c:\Users\Admin\Documents\GitHub\eugene-onsare
   ```

3. **Configure git user (first time only)**:
   ```powershell
   git config --global user.email "your-email@example.com"
   git config --global user.name "Your Name"
   ```

4. **Stage and commit changes**:
   ```powershell
   git add -A
   git commit -m "Add login, signup, broker integration and deployment setup"
   ```

5. **Push to GitHub**:
   ```powershell
   git branch -M main
   git push -u origin main
   ```

## What's in this commit

- `/login.html` — Legacy URL redirects directly to Deriv OAuth
- `/signup.html` — Legacy URL redirects directly to Deriv OAuth registration
- `broker.html` — Sample broker API integration page
- `server.js` — Node/Express backend with:
  - Signup endpoint
  - Login endpoint
  - Broker account data endpoint
  - Broker quote endpoint
- `package.json` — Node project dependencies
- `README.md` — Local dev and deployment instructions
- `assets/sections.js` — Workspace navigation, theme, and Deriv authorization controls
- `.gitignore` — Exclude node_modules and OS files

## Deploy to production

### Option A: GitHub Pages (static only)

1. Push to GitHub
2. In repository settings, enable GitHub Pages
3. Set source to main branch
4. Your site will be available at `https://username.github.io/eugene-onsare`

### Option B: Vercel (with Node backend)

1. Install Vercel CLI: `npm i -g vercel`
2. Deploy: `vercel`
3. Follow prompts to connect your GitHub repo
4. Vercel will automatically detect `server.js` and deploy

### Option C: Render (with Node backend)

1. Push to GitHub
2. Go to render.com and create new Web Service
3. Connect your GitHub repo
4. Set Build Command: `npm install && npm run bot-builder:install && npm run bot-builder:build` (use Node 22.x or 24.x for the Bot Builder build)
5. Set Start Command: `npm start`

### Option D: Deploy to custom domain `vision.com`

1. Register domain on Namecheap, GoDaddy, etc.
2. Deploy app to Vercel/Render
3. Add CNAME record pointing to your host provider
4. Update domain in hosting dashboard

## Install dependencies locally

```powershell
npm install
npm run bot-builder:install
npm run bot-builder:build
npm start
# Open http://localhost:3000
```

Register only the VISION server callback, `https://<your-domain>/api/deriv/oauth/callback`, with Deriv. The embedded Bot Builder shares that server-side session and does not use a separate OAuth callback. Build the React app with `npm run bot-builder:build`; live-account bots can place real-money trades, so test with a demo account first.
