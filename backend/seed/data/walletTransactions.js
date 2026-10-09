// Only advising students have wallets (userEmail must exist in data/students.js).
// Add transactions in any order. They are sorted by date, and balanceAfter is computed.
// credit must use reason "refund"; debit must use reason "payment".
module.exports = [
    {
        userEmail: "fares.abdelgawad@student.guc.edu.eg",
        transactions: [
            { type: "credit", reason: "refund",  amount: 1000, date: "2026-09-01T10:00:00Z" },
            { type: "debit",  reason: "payment", amount: 400,  date: "2026-09-10T12:30:00Z" },
            { type: "credit", reason: "refund",  amount: 250,  date: "2026-09-20T09:15:00Z" },
            { type: "debit",  reason: "payment", amount: 300,  date: "2026-10-02T14:45:00Z" }
        ]
    },
    {
        userEmail: "hana.abdelhalim@student.guc.edu.eg",
        transactions: [
            { type: "credit", reason: "refund",  amount: 600, date: "2026-09-05T11:00:00Z" },
            { type: "debit",  reason: "payment", amount: 200, date: "2026-09-18T13:00:00Z" }
        ]
    },
    {
        userEmail: "abdullah.reda@student.guc.edu.eg",
        transactions: [
            { type: "credit", reason: "refund",  amount: 1500, date: "2026-08-28T08:30:00Z" },
            { type: "debit",  reason: "payment", amount: 750,  date: "2026-09-12T10:10:00Z" },
            { type: "debit",  reason: "payment", amount: 250,  date: "2026-09-25T16:20:00Z" }
        ]
    },
    {
        userEmail: "amr.obaia@student.guc.edu.eg",
        transactions: [
            { type: "credit", reason: "refund", amount: 300, date: "2026-09-15T09:00:00Z" }
        ]
    }
    // Eman Abdelbary is left out on purpose, so she keeps an empty wallet for testing.
];