# E-com-Croma--Node-JS

This workspace now contains a starter monorepo for an e-commerce platform inspired by the documentation you shared.

## Structure

```text
.
├── admin/
│   ├── src/
│   │   ├── app/        # Admin application and screens
│   │   ├── styles/     # Admin stylesheets
│   │   └── main.jsx    # Browser entry point
│   └── vite.config.js
├── client/
│   ├── src/
│   │   ├── app/        # Storefront application and screens
│   │   ├── styles/     # Storefront stylesheets
│   │   └── main.jsx    # Browser entry point
│   └── vite.config.js
├── server/
│   ├── src/app.js      # Express API bootstrap and routes
│   ├── test/           # API tests
│   └── data/           # Local runtime customer data
├── package.json        # Workspace scripts and shared tooling
└── README.md
```

The root npm workspace coordinates the three packages. Each app keeps its own dependencies and configuration inside its package directory.

## Run locally

1. Install Node.js and npm.
2. From the workspace root, run:
   - npm install
   - npm run dev

## OTP email setup

To send verification codes to users, copy `server/.env.example` to `server/.env` and enter the SMTP credentials for the email account that will send the messages. Gmail requires an App Password (with two-step verification enabled), not your normal account password.

## Razorpay setup

Copy the Razorpay Test Mode key ID and key secret from your Razorpay Dashboard into `server/.env` as `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`. The storefront creates an order on the server and verifies Razorpay's signature before confirming the order. Keep the secret on the server; use Test Mode while developing.

## What is included

- Backend API on port 5000
- Customer-facing React app on port 3000
- Admin React app on port 3001
- Basic product list UI and admin dashboard shell

## Admin access

There is one login page: the customer app at `http://localhost:3000/auth`. Sign in there with the credentials in `server/.env` (`admin@croma.local` / `Admin@123` by default) and you will be redirected to the admin panel. Opening the admin app while signed out redirects to the same customer login page.

For non-local deployments, set `VITE_ADMIN_APP_URL` in the client and `VITE_STOREFRONT_URL` in the admin app to their respective public URLs.

## Next steps

- Add MongoDB/PostgreSQL integration
- Implement authentication and protected routes
- Build catalog, cart, checkout, and payment flows
- Connect admin CRUD screens and dashboards
