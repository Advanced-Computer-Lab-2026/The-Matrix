const User = require("../../models/User");
const Student = require("../../models/Student");
const WalletTransaction = require("../../models/WalletTransaction");

const REASON_FOR_TYPE = { credit: "refund", debit: "payment" };

function sortedTransactions(entry) {
    return [...entry.transactions].sort(
        (a, b) => new Date(a.date) - new Date(b.date)
    );
}

// Pure validation, no database access.
function validateWalletData(wallets, students) {
    const advisingEmails = new Set(
        students
            .filter(s => s.studentType === "advising")
            .map(s => s.userEmail.toLowerCase())
    );
    const seen = new Set();

    for (const entry of wallets) {
        const email = entry.userEmail.toLowerCase();

        if (seen.has(email)) {
            throw new Error(`Duplicate wallet entry: ${email}`);
        }
        seen.add(email);

        if (!advisingEmails.has(email)) {
            throw new Error(`Wallet student is not an advising student: ${email}`);
        }

        let balance = 0;
        for (const tx of sortedTransactions(entry)) {
            if (!REASON_FOR_TYPE[tx.type]) {
                throw new Error(`Invalid wallet type for ${email}: ${tx.type}`);
            }
            if (tx.reason !== REASON_FOR_TYPE[tx.type]) {
                throw new Error(
                    `${email}: ${tx.type} must use reason "${REASON_FOR_TYPE[tx.type]}"`
                );
            }
            if (
                typeof tx.amount !== "number" ||
                !Number.isFinite(tx.amount) ||
                tx.amount <= 0
            ) {
                throw new Error(`Invalid amount for ${email}: ${tx.amount}`);
            }
            if (Number.isNaN(new Date(tx.date).getTime())) {
                throw new Error(`Invalid date for ${email}: ${tx.date}`);
            }

            balance += tx.type === "credit" ? tx.amount : -tx.amount;
            if (!Number.isFinite(balance)) {
                throw new Error(`Invalid running balance for ${email}`);
            }
            if (balance < 0) {
                throw new Error(`Balance would go negative for ${email}`);
            }
        }
    }
}

async function seedWallets(wallets, students, { session = null, dryRun = false } = {}) {
    validateWalletData(wallets, students);
    const opts = session ? { session } : {};

    for (const entry of wallets) {
        const email = entry.userEmail.toLowerCase();

        const user = await User.findOne({ email }).session(session);
        if (!user) throw new Error(`Wallet user not found: ${email}`);

        const student = await Student.findOne({ user: user._id }).session(session);
        if (!student) throw new Error(`Wallet student not found: ${email}`);

        const txs = sortedTransactions(entry);
        let balance = 0;
        const docs = txs.map(tx => {
            balance += tx.type === "credit" ? tx.amount : -tx.amount;
            return {
                student: student._id,
                type: tx.type,
                reason: tx.reason,
                amount: tx.amount,
                balanceAfter: balance,
                createdAt: new Date(tx.date),
                updatedAt: new Date(tx.date)
            };
        });

        const existing = await WalletTransaction.find({ student: student._id })
            .sort({ createdAt: -1, _id: -1 })
            .limit(1)
            .session(session)
            .lean();

        let finalBalance = balance;
        let action = "inserted";

        if (existing.length > 0) {
            // History already exists: do not duplicate, just repair the balance.
            finalBalance = existing[0].balanceAfter;
            if (
                typeof finalBalance !== "number" ||
                !Number.isFinite(finalBalance) ||
                finalBalance < 0
            ) {
                throw new Error(`Invalid historical wallet balance for ${email}`);
            }
            action = "already had history, balance synced";
        } else if (!dryRun) {
            await WalletTransaction.insertMany(docs, opts);
        }

        console.log(
            `Wallet ${email}: ${action} -> walletBalance ${finalBalance}` +
            (dryRun ? " (dry run)" : "")
        );

        if (!dryRun) {
            await Student.updateOne(
                { _id: student._id },
                { $set: { walletBalance: finalBalance } },
                { ...opts, runValidators: true }
            );
        }
    }
}

module.exports = { validateWalletData, seedWallets };