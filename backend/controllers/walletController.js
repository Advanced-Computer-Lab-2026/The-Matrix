const User = require("../models/User");
const Student = require("../models/Student");
const WalletTransaction = require("../models/WalletTransaction");
require("../models/ExtraHoursRequest");
require("../models/FinancialRecord");

const formatTransaction = (tx) => ({
    id: tx._id,
    type: tx.type, // credit | debit
    reason: tx.reason, // refund | payment
    amount: tx.amount,
    date: tx.createdAt,
    relatedRequest: tx.relatedExtraHoursRequest
        ? {
              id: tx.relatedExtraHoursRequest._id,
              status: tx.relatedExtraHoursRequest.status || undefined
          }
        : null,
    relatedPayment: tx.relatedFinancialRecord
        ? {
              id: tx.relatedFinancialRecord._id,
              amount: tx.relatedFinancialRecord.amount,
              status: tx.relatedFinancialRecord.status,
              transactionReference: tx.relatedFinancialRecord.transactionReference,
              settlementOption: tx.relatedFinancialRecord.settlementOption
          }
        : null,
    balanceAfter: tx.balanceAfter
});

// GET /api/wallet/me
const getMyWallet = async (req, res) => {
    try {
        const user = await User.findById(req.user.id).select("role");
        if (!user) {
            return res.status(401).json({ message: "User not found" });
        }

        if (user.role !== "advising_student") {
            return res.status(403).json({
                message: "Wallet is only available to advising students."
            });
        }

        const student = await Student.findOne({ user: user._id }).select(
            "walletBalance studentType"
        );
        if (!student || student.studentType !== "advising") {
            return res.status(404).json({ message: "Student record not found" });
        }

        const transactions = await WalletTransaction.find({ student: student._id })
            .sort({ createdAt: -1, _id: -1 })
            .populate("relatedExtraHoursRequest", "status")
            .populate(
                "relatedFinancialRecord",
                "amount status transactionReference settlementOption"
            )
            .lean();

        // The newest transaction holds the true running balance. Fall back to the
        // stored field only when there is no history.
        const walletBalance =
            transactions.length > 0
                ? transactions[0].balanceAfter
                : student.walletBalance || 0;

        return res.status(200).json({
            walletBalance,
            transactions: transactions.map(formatTransaction)
        });
    } catch (err) {
        console.error("getMyWallet error:", err);
        return res.status(500).json({ message: "Server error" });
    }
};

module.exports = { getMyWallet };