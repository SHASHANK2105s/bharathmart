<<<<<<< HEAD
# BharathMart — Combined Project

# BharathMart

BharathMart is a full-stack business marketplace platform with a web application, backend API, and React Native mobile application.

## Project Structure

```text
bharathmart/
├── backend/    Node.js / Express / TypeScript / Prisma / PostgreSQL API
├── frontend/   React / Vite / TypeScript web application
├── mobile/     React Native / Expo mobile application
└── docker-compose.yml
```

The project combines the functionality developed across the previous phases into one unified system. The web frontend and mobile application communicate with the same backend.

### Backend

* Node.js
* Express
* TypeScript
* Prisma ORM
* PostgreSQL
* Redis
* Socket.IO
* Authentication and authorization
* Products
* Cart
* Orders
* Chat
* Bulk upload
* Subscriptions
* Recommendations
* Reviews
* Analytics
* Wishlist
* Compare
* Image upload
* Seller management
* Admin management
* Agent functionality

Default API port:

```text
4000
```

### Frontend

* React
* Vite
* TypeScript
* Tailwind CSS

Development port:

```text
5173
```

Docker-served port:

```text
8080
```

### Mobile

* React Native
* Expo

The mobile application is configured to communicate with the same backend used by the web application.

---

## Option 1 — Docker

Docker is the easiest way to run the complete application.

### Prerequisites

Install and start Docker Desktop.

Then, from the project root:

```powershell
docker compose up --build
```

This starts:

* PostgreSQL
* Redis
* Backend
* Frontend

Once the containers are running:

Frontend:

```text
http://localhost:8080
```

Backend:

```text
http://localhost:4000
```

### Development note

Docker is convenient for running the complete stack, but manual development is generally better when actively modifying the frontend or backend because it provides hot reload.

### Known limitation

The Docker configuration has not been fully verified in every environment. If Docker reports a build or runtime error, inspect the exact error output and correct the relevant configuration.

---

# Option 2 — Manual Development

This option is recommended for active development.

## Prerequisites

Install:

* Node.js LTS
* PostgreSQL
* VS Code
* Expo Go for mobile development

Redis is also required by the backend.

You can use Docker to run only PostgreSQL and Redis:

```powershell
docker compose up postgres redis
```

---

# 1. Backend

Open a terminal at the project root.

```powershell
cd backend
npm install
```

Create the environment file:

```powershell
Copy-Item .env.example .env
```

Open `.env` and configure the required environment variables, especially:

```text
DATABASE_URL
```

If PostgreSQL is running through the provided Docker Compose configuration, use the database connection details specified by `.env.example`.

Generate Prisma Client:

```powershell
npx prisma generate
```

Run the database migrations:

```powershell
npx prisma migrate dev
```

Start the development server:

```powershell
npm run dev
```

The backend should be available at:

```text
http://localhost:4000
```

---

# 2. Frontend

Open a new terminal.

From the project root:

```powershell
cd frontend
npm install
npm run dev
```

Vite will normally provide:

```text
http://localhost:5173
```

Open that address in your browser.

The frontend is configured to communicate with the backend through the Vite API proxy.

---

# 3. Mobile

Open another terminal.

```powershell
cd mobile
npm install
npx expo start
```

Use the QR code with Expo Go on your phone.

For an Android emulator, press:

```text
a
```

For an iOS simulator:

```text
i
```

provided the appropriate simulator environment is installed.

---

## Mobile Network Configuration

The mobile API client currently uses:

```text
http://localhost:4000
```

`localhost` refers to the device itself.

Therefore, when using a **physical phone**, the phone cannot normally access the backend through `localhost`.

Find the computer's LAN IP address on Windows:

```powershell
ipconfig
```

For example:

```text
192.168.1.5
```

Then configure the mobile API base URL as:

```text
http://192.168.1.5:4000
```

The phone and computer must be connected to the same local network.

Also ensure that Windows Firewall allows connections to the backend port.

---

# Application Features

The unified application includes:

* User authentication
* Buyer accounts
* Seller accounts
* Agent accounts
* Admin panel
* Product management
* Categories
* Product search
* Product recommendations
* Shopping cart
* Checkout
* Orders
* Wishlist
* Product comparison
* Reviews and ratings
* Buyer inquiries
* Real-time chat
* Seller storefronts
* Seller analytics
* Bulk product upload
* Subscription plans
* Address management
* Image uploads
* Reports
* Administrative analytics
* User management
* Seller management
* Agent management

---

# Repository Structure

```text
bharathmart/
│
├── backend/
│   ├── prisma/
│   │   ├── migrations/
│   │   └── schema.prisma
│   │
│   ├── src/
│   │   ├── middleware/
│   │   ├── routes/
│   │   ├── lib/
│   │   └── utils/
│   │
│   ├── Dockerfile
│   ├── package.json
│   └── tsconfig.json
│
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── pages/
│   │   ├── store/
│   │   └── api/
│   │
│   ├── Dockerfile
│   ├── package.json
│   └── vite.config.ts
│
├── mobile/
│   ├── src/
│   │   ├── api/
│   │   ├── context/
│   │   ├── navigation/
│   │   └── screens/
│   │
│   ├── App.js
│   └── package.json
│
├── docker-compose.yml
├── README.md
└── RELEASE-PREP-NOTES.md
```

---

## Important

The `backend`, `frontend`, and `mobile` directories are part of the same BharathMart project.

The older standalone Phase 1, Phase 2, and Phase 3 backends are not included because their functionality has been consolidated into the current backend.

The current architecture is:

```text
                    ┌─────────────────┐
                    │    BharathMart  │
                    └────────┬────────┘
                             │
              ┌──────────────┴──────────────┐
              │                             │
       ┌──────▼──────┐               ┌──────▼──────┐
       │   Frontend  │               │    Mobile   │
       │ React/Vite  │               │ React/Expo  │
       └──────┬──────┘               └──────┬──────┘
              │                             │
              └──────────────┬──────────────┘
                             │
                     ┌───────▼────────┐
                     │ Backend API    │
                     │ Node/Express   │
                     │ TypeScript     │
                     └───────┬────────┘
                             │
                   ┌─────────┴─────────┐
                   │                   │
            ┌──────▼──────┐     ┌──────▼──────┐
            │ PostgreSQL  │     │    Redis    │
            └─────────────┘     └─────────────┘
```
