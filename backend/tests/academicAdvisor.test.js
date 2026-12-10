const { once } = require("node:events");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const jwt = require("jsonwebtoken");
const Course = require("../models/Course");
const User = require("../models/User");
const RevokedToken = require("../models/RevokedToken");
const router = require("../routes/academicAdvisorRoutes");

test("student advisor serves guide answers and grounds custom questions in catalogue data", async t => {
    const savedEnv = { ...process.env };
    t.after(() => {
        for (const key of ["JWT_SECRET", "OPENAI_API_KEY", "OPENAI_MODEL"]) {
            if (savedEnv[key] === undefined) delete process.env[key];
            else process.env[key] = savedEnv[key];
        }
    });
    process.env.JWT_SECRET = "advisor-test-secret";
    delete process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_MODEL;
    t.mock.method(User, "findById", async id => ({ _id: id, role: id, enrollmentStatus: "active" }));
    t.mock.method(RevokedToken, "exists", async () => null);

    const app = express();
    app.use(express.json());
    app.use("/api/academic-advisor", router);
    const server = app.listen(0, "127.0.0.1");
    t.after(() => server.close());
    await once(server, "listening");
    const realFetch = fetch;
    const url = `http://127.0.0.1:${server.address().port}/api/academic-advisor`;
    async function call(role, question) {
        const headers = role ? { Authorization: `Bearer ${jwt.sign({ id: role }, process.env.JWT_SECRET)}` } : {};
        if (question === undefined) return realFetch(url, { headers });
        return realFetch(url, {
            method: "POST", headers: { ...headers, "Content-Type": "application/json" },
            body: JSON.stringify({ question })
        });
    }

    assert.equal((await call()).status, 401);
    assert.equal((await call("advisor", "Can I graduate?")).status, 403);
    const info = await (await call("normal_student")).json();
    assert.equal(info.aiEnabled, false);
    const guide = await call("advising_student", info.questions[0]);
    assert.equal(guide.status, 200);
    assert.match((await guide.json()).answer, /earlier term/);
    assert.equal((await call("normal_student", "  ")).status, 400);
    assert.equal((await call("normal_student", "What is CSEN102?")).status, 503);

    process.env.OPENAI_API_KEY = "test-key";
    const query = {
        select: () => query, sort: () => query, populate: () => query,
        lean: async () => [{ code: "CSEN202", prerequisites: [{ code: "CSEN102" }] }]
    };
    t.mock.method(Course, "find", () => query);
    const provider = t.mock.method(globalThis, "fetch", async (endpoint, request) => {
        assert.equal(endpoint, "https://api.openai.com/v1/responses");
        assert.equal(request.headers.Authorization, "Bearer test-key");
        const body = JSON.parse(request.body);
        assert.equal(body.store, false);
        assert.equal(body.model, "gpt-6.1-terra");
        assert.deepEqual(JSON.parse(body.input[0].content).courseCatalogue,
            [{ code: "CSEN202", prerequisites: ["CSEN102"] }]);
        assert.deepEqual(body.input[1], { role: "user", content: "What does CSEN202 require?" });
        return Response.json({ status: "completed", output: [
            { type: "message", role: "assistant", content: [{ type: "output_text", text: "CSEN202 requires CSEN102." }] }
        ] });
    });
    assert.equal((await (await call("normal_student")).json()).aiEnabled, true);
    const ai = await call("normal_student", "What does CSEN202 require?");
    assert.equal(ai.status, 200);
    assert.deepEqual(await ai.json(), { answer: "CSEN202 requires CSEN102." });
    assert.equal(provider.mock.callCount(), 1);
    assert.equal((await call("normal_student", info.questions[1])).status, 200);
    assert.equal(provider.mock.callCount(), 1);

    provider.mock.mockImplementation(async () => Response.json({
        error: { code: "credit_balance_exhausted", message: "Provider detail for developers" }
    }, { status: 429 }));
    const quota = await call("normal_student", "How many credits does CSEN202 have?");
    assert.equal(quota.status, 503);
    assert.match((await quota.json()).error, /check API billing and usage limits/);

    provider.mock.mockImplementation(async () => Response.json({
        error: { code: "rate_limit_exceeded" }
    }, { status: 429 }));
    const throttle = await call("normal_student", "How many credits does CSEN202 have?");
    assert.equal(throttle.status, 503);
    assert.match((await throttle.json()).error, /Try again later/);
    assert.equal((await call("normal_student", info.questions[2])).status, 200);
});
