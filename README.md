# The-Matrix

## Run on Windows

1. Open the folder containing `backend` and `frontend` in VS Code. Use **Terminal → New Terminal** to open PowerShell at that folder. Use Node.js 24 and npm. For a fresh demo, use a separate MongoDB Atlas development database or a local replica set. The base seed uses transactions and needs a replica set. [Connect to MongoDB Atlas](https://www.mongodb.com/docs/atlas/connect-to-database-deployment/) · [Local replica set setup](https://www.mongodb.com/docs/manual/tutorial/deploy-replica-set/)
2. From the project root, install dependencies and open the backend environment file. If you already have `backend/.env`, keep its database and JWT settings.

   ```powershell
   npm.cmd ci --prefix backend
   npm.cmd ci --prefix frontend
   if (-not (Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
   notepad backend/.env
   ```

3. For a separate Atlas demo database, create a database user with read/write access to that database, add your current IP under **Network Access**, and copy the Node.js connection string from **Connect → Drivers**. Fill in the database user's password and put `matrix_advisor_dev` after the host and before the `?` options. Percent-encode reserved characters in the password. Save the resulting string in `MONGO_URI`. [Atlas connection instructions](https://www.mongodb.com/docs/atlas/connect-to-database-deployment/)
4. Set `JWT_SECRET` to a long random value. You can generate one with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Keep `PORT=5001` with the default frontend proxy. If you use a custom backend port, set `API_PROXY_TARGET=http://localhost:<port>` in `frontend/.env`.
5. If you created a separate, empty demo database, seed the demo accounts and catalogue once.

   ```powershell
   npm.cmd run seed --prefix backend
   ```

6. Start the backend from the project root.

   ```powershell
   npm.cmd run dev --prefix backend
   ```

7. In a second PowerShell terminal opened at the project root, run `npm.cmd run dev --prefix frontend`. Open [the local app](http://localhost:5173) or use the URL printed by Vite. For a freshly seeded demo, sign in as `fares.abdelgawad@student.guc.edu.eg` or `merna.sabra@student.guc.edu.eg` with the demo seed password.
