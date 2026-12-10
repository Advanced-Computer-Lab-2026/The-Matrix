const express = require("express");
const { rateLimit } = require("express-rate-limit");
const { protect, authorize } = require("../middleware/auth");
const Course = require("../models/Course");
const { topics, findGuideAnswer, askOpenAI } = require("../services/academicAdvisor");

const router = express.Router();
const apiKey = () => process.env.OPENAI_API_KEY?.trim();

router.use(protect, authorize("normal_student", "advising_student"));

router.get("/", (req, res) => {
    res.json({ questions: topics.map(topic => topic.question), aiEnabled: Boolean(apiKey()) });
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

    const key = apiKey();
    if (!key) {
        return res.status(503).json({ error: "AI is currently unavailable. Choose a sample question to open the advising guide." });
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
        const answer = await askOpenAI(question, catalogue, {
            apiKey: key,
            model: process.env.OPENAI_MODEL?.trim() || "gpt-6.1-terra"
        });
        return res.json({ answer });
    } catch (error) {
        console.error("Academic advisor request failed:", error.name,
            error.providerStatus ? `OpenAI HTTP ${error.providerStatus}` : "", error.quotaCode || "");
        if (error.providerStatus === 429) {
            return res.status(503).json({
                error: error.quotaCode
                    ? "The AI advisor has reached its OpenAI usage limit. Ask the project owner to check API billing and usage limits, or choose a sample question."
                    : "OpenAI is limiting requests. Try again later or choose a sample question."
            });
        }
        return res.status(502).json({ error: "The AI advisor could not answer right now. Try again or choose a sample question." });
    }
});

module.exports = router;
