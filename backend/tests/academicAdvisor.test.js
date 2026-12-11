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
        for (const key of ["JWT_SECRET", "OLLAMA_MODEL"]) {
            if (savedEnv[key] === undefined) delete process.env[key];
            else process.env[key] = savedEnv[key];
        }
    });
    process.env.JWT_SECRET = "advisor-test-secret";
    delete process.env.OLLAMA_MODEL;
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

    process.env.OLLAMA_MODEL = "qwen3-vl:235b-cloud";
    assert.equal((await (await call("normal_student")).json()).aiEnabled, false);
    assert.equal((await call("normal_student", "What is CSEN102?")).status, 503);

    process.env.OLLAMA_MODEL = "qwen3:4b";
    const query = {
        select: () => query, sort: () => query, populate: () => query,
        lean: async () => [{ code: "CSEN202", prerequisites: [{ code: "CSEN102" }] }]
    };
    t.mock.method(Course, "find", () => query);
    const provider = t.mock.method(globalThis, "fetch", async (endpoint, request) => {
        assert.equal(endpoint, "http://127.0.0.1:11434/api/chat");
        assert.deepEqual(request.headers, { "Content-Type": "application/json" });
        assert.equal(request.redirect, "error");
        const body = JSON.parse(request.body);
        assert.equal(body.stream, false);
        assert.equal(body.think, false);
        assert.deepEqual(body.format.required, ["answer"]);
        assert.equal(body.model, "qwen3:4b");
        assert.equal(body.messages[0].role, "system");
        assert.deepEqual(JSON.parse(body.messages[0].content.split("\n").at(-1)).courseCatalogue,
            [{ code: "CSEN202", prerequisites: ["CSEN102"] }]);
        assert.deepEqual(body.messages[1], { role: "user", content: "What does CSEN202 require?" });
        const content = "Template reasoning text.\n</think>\n" + JSON.stringify({ answer: "CSEN202 requires CSEN102." });
        return Response.json({ done: true, message: { role: "assistant", content } });
    });
    assert.equal((await (await call("normal_student")).json()).aiEnabled, true);
    const ai = await call("normal_student", "What does CSEN202 require?");
    assert.equal(ai.status, 200);
    assert.deepEqual(await ai.json(), { answer: "CSEN202 requires CSEN102." });
    assert.equal(provider.mock.callCount(), 1);
    assert.equal((await call("normal_student", info.questions[1])).status, 200);
    assert.equal(provider.mock.callCount(), 1);

    provider.mock.mockImplementation(async () => Response.json({ error: "Model unavailable" }, { status: 404 }));
    const missing = await call("normal_student", "How many credits does CSEN202 have?");
    assert.equal(missing.status, 503);
    assert.match((await missing.json()).error, /Download the configured model/);

    provider.mock.mockImplementation(async () => { throw new TypeError("fetch failed"); });
    const disconnected = await call("normal_student", "How many credits does CSEN202 have?");
    assert.equal(disconnected.status, 503);
    assert.match((await disconnected.json()).error, /Check that Ollama is running/);

    provider.mock.mockImplementation(async () => Response.json({
        done: true, done_reason: "length", message: { content: "Unfinished model reasoning" }
    }));
    const truncated = await call("normal_student", "How many credits does CSEN202 have?");
    assert.equal(truncated.status, 503);
    assert.match((await truncated.json()).error, /Ollama returned an incomplete answer/);

    provider.mock.mockImplementation(async () => Response.json({ done: true, message: { content: "unstructured text" } }));
    const malformed = await call("normal_student", "How many credits does CSEN202 have?");
    assert.equal(malformed.status, 503);
    assert.match((await malformed.json()).error, /Ollama returned an incomplete answer/);
    assert.equal((await call("normal_student", info.questions[2])).status, 200);
});
