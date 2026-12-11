const express = require("express");
const { rateLimit } = require("express-rate-limit");
const { protect, authorize } = require("../middleware/auth");
const Course = require("../models/Course");
const { topics, findGuideAnswer, askOllama } = require("../services/academicAdvisor");

const router = express.Router();
function localModel() {
    const model = process.env.OLLAMA_MODEL?.trim();
    if (model && !/[:\-]cloud$/i.test(model)) return model;
}

router.use(protect, authorize("normal_student", "advising_student"));

router.get("/", (req, res) => {
    res.json({ questions: topics.map(topic => topic.question), aiEnabled: Boolean(localModel()) });
});

const questionLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    limit: 12,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: req => String(req.user._id),
    message: { error: "You have reached the question limit. Try again in a few minutes." }
});

router.post("/", questionLimiter, async (req, res) => {
    const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
    if (question.length < 3 || question.length > 500) {
        return res.status(400).json({ error: "Enter a question between 3 and 500 characters." });
    }

    const guide = findGuideAnswer(question);
    if (guide) return res.json({ answer: guide.answer, source: guide.source });

    const model = localModel();
    if (!model) {
        return res.status(503).json({ error: "Set OLLAMA_MODEL to a downloaded local model, or choose a sample question." });
    }

    try {
        const courses = await Course.find()
            .select("-_id code name creditHours courseType majors recommendedSemester recommendedSemestersByMajor offeringSeasons prerequisites")
            .sort({ code: 1 })
            .populate({ path: "prerequisites", select: "code" })
            .lean();
        const catalogue = courses.map(course => ({
            ...course,
            prerequisites: (course.prerequisites || []).map(prerequisite => prerequisite.code)
        }));
        const answer = await askOllama(question, catalogue, model);
        return res.json({ answer });
    } catch (error) {
        console.error("Academic advisor request failed:", error.name, error.ollamaStatus || error.code || "");
        if (error.ollamaStatus === 404) {
            return res.status(503).json({ error: "The local Ollama model is missing. Download the configured model or choose a sample question." });
        }
        if (error.code === "OLLAMA_INCOMPLETE_ANSWER") {
            return res.status(503).json({ error: "Ollama returned an incomplete answer. Try a more specific question or choose a sample question." });
        }
        if (error.name === "TimeoutError") {
            return res.status(503).json({ error: "Ollama took too long to answer. Try again once the model has loaded, or choose a sample question." });
        }
        return res.status(503).json({ error: "The local AI advisor could not answer. Check that Ollama is running, or choose a sample question." });
    }
});

module.exports = router;
