# The-Matrix

## AI academic advisor

Sign in as a normal or advising student and open **Academics → AI academic advisor** in the main navigation. Sample questions cover prerequisites, credit-hour limits, electives, graduation-plan approval, and exit exams. Custom questions use local Ollama with the project's advising rules and MongoDB course catalogue. Contact the assigned advisor for personal eligibility and graduation decisions.

### Test on the team database

1. Open the clone in VS Code and switch to `ai-academic-advisor` while the feature is under review. Open `backend/.env`, or copy `backend/.env.example` if you need a fresh file. Get current shared credentials from the team through a private channel.
2. Set `MONGO_URI` to the team's full Atlas connection string, keeping the hosts, database path and options exactly as provided. For a connection timeout, check that your current IP is on the Atlas project's access list. Keep `PORT=5001` and use a locally generated `JWT_SECRET` for this backend. Mail settings are optional for advisor testing. If you are also testing password reset, use the team's current SMTP settings and enter the Gmail app password without display spaces. [Atlas connection instructions](https://www.mongodb.com/docs/atlas/connect-to-database-deployment/) · [Project email setup](backend/EMAIL_SETUP.md)
3. The shared database already has test users and course data. Start the backend and frontend using the commands below. Run the seed command only when setting up a separate demo database.
4. Sign in as an active test user in the `advising_student` or `normal_student` role, such as the team's Fares test account. Use the current password from the team. Open **Academics → AI academic advisor**. After setting up Ollama, type the CSEN102 question below into the custom question field to test the local model.

### Run on Windows

1. Open the folder containing `backend` and `frontend` in VS Code. Use **Terminal → New Terminal** to open PowerShell at that folder. Use Node.js 24 and npm. For a fresh demo, use a separate MongoDB Atlas development database or a local replica set. The base seed uses transactions and needs a replica set. [Connect to MongoDB Atlas](https://www.mongodb.com/docs/atlas/connect-to-database-deployment/) · [Local replica set setup](https://www.mongodb.com/docs/manual/tutorial/deploy-replica-set/)
2. From the project root, install dependencies and open the backend environment file. If you already have `backend/.env`, keep its database and JWT settings.

   ```powershell
   npm.cmd ci --prefix backend
   npm.cmd ci --prefix frontend
   if (-not (Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
   notepad backend/.env
   ```

3. For a separate Atlas demo database, create a database user with read/write access to that database, add your current IP under **Network Access**, and copy the Node.js connection string from **Connect → Drivers**. Fill in the database user's password and put `matrix_advisor_dev` after the host and before the `?` options. Percent-encode reserved characters in the password. Save the resulting string in `MONGO_URI`. [Atlas connection instructions](https://www.mongodb.com/docs/atlas/connect-to-database-deployment/)
4. Set `JWT_SECRET` to a long random value. You can generate one with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Keep `PORT=5001` with the default frontend proxy. If you use a custom backend port, set `API_PROXY_TARGET=http://localhost:<port>` in `frontend/.env`. Leave `OLLAMA_MODEL=` blank to start in guide mode.
5. If you created a separate, empty demo database, seed the demo accounts and catalogue once.

   ```powershell
   npm.cmd run seed --prefix backend
   ```

6. Start the backend from the project root.

   ```powershell
   npm.cmd run dev --prefix backend
   ```

7. In a second PowerShell terminal opened at the project root, run `npm.cmd run dev --prefix frontend`. Open [the local app](http://localhost:5173) or use the URL printed by Vite. For a freshly seeded demo, sign in as `fares.abdelgawad@student.guc.edu.eg` or `merna.sabra@student.guc.edu.eg` with the demo seed password.

### Set up local Ollama on Windows

1. Install Ollama for Windows and open it from the Start menu. [Windows download](https://ollama.com/download/windows)
2. Open a new PowerShell terminal and download **Qwen3 4B**, a 2.5 GB model file. `ollama list` should show `qwen3:4b` when the download completes. [Qwen3 4B model](https://ollama.com/library/qwen3:4b)

   ```powershell
   ollama pull qwen3:4b
   ollama list
   ```

3. Set the model in **`backend/.env`**. Ollama runs on the same computer as Express at `127.0.0.1:11434`. Local questions require neither an API key nor prepaid credits. Keep the Ollama app running during testing. [Ollama local FAQ](https://docs.ollama.com/faq)

   ```dotenv
   OLLAMA_MODEL=qwen3:4b
   ```

4. Save, restart the Express backend, and reload the advisor page. The first question can take longer while Ollama loads the model. For a hosted demo, run Ollama and download the same model on the machine running Express. The app keeps its limit of 12 questions per student per five minutes. [Ollama local FAQ](https://docs.ollama.com/faq)

### Test the feature

1. In guide mode, open the advisor and click **How many electives do I need?**. The advising guide should explain the four slots and their semesters.
2. After starting Ollama, enter **What are the credit hours and typical offering season for CSEN102?**. With the seeded catalogue, the answer should identify 6 credit hours and Winter. The sample buttons continue to use the built-in guide.
3. Ask **Can you certify that I can graduate this year?**. The answer should direct you to an assigned advisor to review your record. Use general questions and leave out student identifiers and grades.
4. From the project root, run `node --test backend/tests/academicAdvisor.test.js` to check authorization, input validation, the built-in guide, and the request to a simulated local Ollama server. Run `npm.cmd run build --prefix frontend` to check the frontend build.

If a custom question reports a missing model, run `ollama list` and check that `OLLAMA_MODEL` matches a downloaded local model. If the advisor cannot connect, open the Ollama app and run `Invoke-RestMethod http://127.0.0.1:11434/api/tags` in PowerShell to check the local API. [Ollama model list API](https://docs.ollama.com/api/tags)
