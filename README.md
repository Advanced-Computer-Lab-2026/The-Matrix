# The-Matrix

## AI academic advisor

Sign in as a normal or advising student and open **Academics → AI academic advisor** in the main navigation. Sample questions cover prerequisites, credit-hour limits, electives, graduation-plan approval, and exit exams. Custom questions use the project's advising rules and MongoDB course catalogue. Contact the assigned advisor for personal eligibility and graduation decisions.

### Open and run on Windows

1. Open the folder containing `backend` and `frontend` in VS Code. Use **Terminal → New Terminal** to open PowerShell at that folder. Use Node.js 24 and npm. For a fresh demo, use a separate MongoDB Atlas development database or a local replica set. The base seed uses transactions and needs a replica set. [Connect to MongoDB Atlas](https://www.mongodb.com/docs/atlas/connect-to-database-deployment/) · [Local replica set setup](https://www.mongodb.com/docs/manual/tutorial/deploy-replica-set/)
2. From the project root, install dependencies and open the backend environment file. If you already have `backend/.env`, keep its database and JWT settings.

   ```powershell
   npm.cmd ci --prefix backend
   npm.cmd ci --prefix frontend
   if (-not (Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
   notepad backend/.env
   ```

3. Set `MONGO_URI` to your development database connection string. In Atlas, create a database user with read/write access to your demo database, add your current IP under **Network Access**, and copy the Node.js connection string from **Connect → Drivers**. Fill in the database user's password and put `matrix_advisor_dev` after the host and before the `?` options. Percent-encode reserved characters in the password. [Atlas connection instructions](https://www.mongodb.com/docs/atlas/connect-to-database-deployment/)
4. Set `JWT_SECRET` to a long random value. You can generate one with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Keep `PORT=5001` with the default frontend proxy. If you use a custom backend port, set `API_PROXY_TARGET=http://localhost:<port>` in `frontend/.env`. Use `OPENAI_API_KEY=` to start in guide mode.
5. For a fresh demo database, seed the local demo accounts and catalogue once, then run the backend. For an existing populated development database, start the backend and use an existing student login.

   ```powershell
   npm.cmd run seed --prefix backend
   npm.cmd run dev --prefix backend
   ```

6. In a second PowerShell terminal opened at the project root, run `npm.cmd run dev --prefix frontend`. Open [the local app](http://localhost:5173) or use the URL printed by Vite. For a freshly seeded demo, sign in as `fares.abdelgawad@student.guc.edu.eg` or `merna.sabra@student.guc.edu.eg` with `Password123!`.

### Connect OpenAI

1. Create or select an OpenAI API project, configure API billing, and create a project API key. A ChatGPT subscription and API billing are managed separately. [OpenAI developer quickstart](https://developers.openai.com/api/docs/quickstart) · [API billing](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform)
2. Update these lines in **`backend/.env`**. Paste your actual key locally and keep the file private. `backend/.env.example` is the version to commit.

   ```dotenv
   OPENAI_API_KEY=replace_with_your_project_key
   OPENAI_MODEL=gpt-6.1-terra
   ```

3. Save, stop the backend with `Ctrl+C`, restart it, and reload the advisor page. Express reads `backend/.env` through `dotenv` and uses the key to call the OpenAI Responses API. The React app calls the Express endpoint. GPT-6.1 Terra is the default model. The server-side service supplies the advising instructions and catalogue context in a single request, so this setup needs only the key and model name. [GPT-6.1 Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra) · [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create)
4. For a hosted demo, set `OPENAI_API_KEY` and `OPENAI_MODEL` in the backend host's environment or secret settings. Monitor usage in the OpenAI project. When university policy changes, update the application rules and the guide topics in `backend/services/academicAdvisor.js` together. Course details come from the database catalogue. [OpenAI production guidance](https://developers.openai.com/api/docs/guides/production-best-practices)

### Test the feature

1. In guide mode, open the advisor and click **How many electives do I need?**. The advising guide should explain the four slots and their semesters.
2. After connecting OpenAI, enter **What are the credit hours and typical offering season for CSEN102?**. With the seeded catalogue, the answer should identify 6 credit hours and Winter. The sample buttons continue to use the built-in guide.
3. Ask **Can you certify that I can graduate this year?**. The answer should direct you to an assigned advisor to review your record. Use general questions and leave out student identifiers and grades.
4. From the project root, run `node --test backend/tests/academicAdvisor.test.js` to check authorization, input validation, the built-in guide, and the provider request using a simulated OpenAI response. Run `npm.cmd run build --prefix frontend` to check the frontend build.
