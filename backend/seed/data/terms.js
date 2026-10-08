
const terms = [
    // Past terms (2022/2023 to 2025/2026) used by students' academic records
    {
        "academicYear": "2022/2023",
        "season": "Winter",
        "termStart": "2022-09-01T00:00:00+03:00",
        "termEnd": "2023-01-31T23:59:59+03:00",
        "teachingStart": "2022-09-20T00:00:00+03:00",
        "teachingEnd": "2023-01-14T23:59:59+03:00",
        "advisingDeadline": "2022-09-15T23:59:59+03:00",
        "swapDeadline": "2022-10-01T23:59:59+03:00",
        "isActive": false
    },
    {
        "academicYear": "2022/2023",
        "season": "Spring",
        "termStart": "2023-02-01T00:00:00+03:00",
        "termEnd": "2023-06-30T23:59:59+03:00",
        "teachingStart": "2023-02-14T00:00:00+03:00",
        "teachingEnd": "2023-06-10T23:59:59+03:00",
        "advisingDeadline": "2023-02-10T23:59:59+03:00",
        "swapDeadline": "2023-02-25T23:59:59+03:00",
        "isActive": false
    },
    {
        "academicYear": "2022/2023",
        "season": "Summer",
        "termStart": "2023-07-01T00:00:00+03:00",
        "termEnd": "2023-08-31T23:59:59+03:00",
        "teachingStart": "2023-07-04T00:00:00+03:00",
        "teachingEnd": "2023-08-19T23:59:59+03:00",
        "advisingDeadline": "2023-06-25T23:59:59+03:00",
        "swapDeadline": "2023-07-08T23:59:59+03:00",
        "isActive": false
    },
    {
        "academicYear": "2023/2024",
        "season": "Winter",
        "termStart": "2023-09-01T00:00:00+03:00",
        "termEnd": "2024-01-31T23:59:59+03:00",
        "teachingStart": "2023-09-20T00:00:00+03:00",
        "teachingEnd": "2024-01-14T23:59:59+03:00",
        "advisingDeadline": "2023-09-15T23:59:59+03:00",
        "swapDeadline": "2023-10-01T23:59:59+03:00",
        "isActive": false
    },
    {
        "academicYear": "2023/2024",
        "season": "Spring",
        "termStart": "2024-02-01T00:00:00+03:00",
        "termEnd": "2024-06-30T23:59:59+03:00",
        "teachingStart": "2024-02-14T00:00:00+03:00",
        "teachingEnd": "2024-06-10T23:59:59+03:00",
        "advisingDeadline": "2024-02-10T23:59:59+03:00",
        "swapDeadline": "2024-02-25T23:59:59+03:00",
        "isActive": false
    },
    {
        "academicYear": "2023/2024",
        "season": "Summer",
        "termStart": "2024-07-01T00:00:00+03:00",
        "termEnd": "2024-08-31T23:59:59+03:00",
        "teachingStart": "2024-07-04T00:00:00+03:00",
        "teachingEnd": "2024-08-19T23:59:59+03:00",
        "advisingDeadline": "2024-06-25T23:59:59+03:00",
        "swapDeadline": "2024-07-08T23:59:59+03:00",
        "isActive": false
    },
    {
        "academicYear": "2024/2025",
        "season": "Winter",
        "termStart": "2024-09-01T00:00:00+03:00",
        "termEnd": "2025-01-31T23:59:59+03:00",
        "teachingStart": "2024-09-20T00:00:00+03:00",
        "teachingEnd": "2025-01-14T23:59:59+03:00",
        "advisingDeadline": "2024-09-15T23:59:59+03:00",
        "swapDeadline": "2024-10-01T23:59:59+03:00",
        "isActive": false
    },
    {
        "academicYear": "2024/2025",
        "season": "Spring",
        "termStart": "2025-02-01T00:00:00+03:00",
        "termEnd": "2025-06-30T23:59:59+03:00",
        "teachingStart": "2025-02-14T00:00:00+03:00",
        "teachingEnd": "2025-06-10T23:59:59+03:00",
        "advisingDeadline": "2025-02-10T23:59:59+03:00",
        "swapDeadline": "2025-02-25T23:59:59+03:00",
        "isActive": false
    },
    {
        "academicYear": "2024/2025",
        "season": "Summer",
        "termStart": "2025-07-01T00:00:00+03:00",
        "termEnd": "2025-08-31T23:59:59+03:00",
        "teachingStart": "2025-07-04T00:00:00+03:00",
        "teachingEnd": "2025-08-19T23:59:59+03:00",
        "advisingDeadline": "2025-06-25T23:59:59+03:00",
        "swapDeadline": "2025-07-08T23:59:59+03:00",
        "isActive": false
    },
    {
        "academicYear": "2025/2026",
        "season": "Winter",
        "termStart": "2025-09-01T00:00:00+03:00",
        "termEnd": "2026-01-31T23:59:59+03:00",
        "teachingStart": "2025-09-20T00:00:00+03:00",
        "teachingEnd": "2026-01-14T23:59:59+03:00",
        "advisingDeadline": "2025-09-15T23:59:59+03:00",
        "swapDeadline": "2025-10-01T23:59:59+03:00",
        "isActive": false
    },
    {
        "academicYear": "2025/2026",
        "season": "Spring",
        "termStart": "2026-02-01T00:00:00+03:00",
        "termEnd": "2026-06-30T23:59:59+03:00",
        "teachingStart": "2026-02-14T00:00:00+03:00",
        "teachingEnd": "2026-06-10T23:59:59+03:00",
        "advisingDeadline": "2026-02-10T23:59:59+03:00",
        "swapDeadline": "2026-02-25T23:59:59+03:00",
        "isActive": false
    },
    {
        "academicYear": "2025/2026",
        "season": "Summer",
        "termStart": "2026-07-01T00:00:00+03:00",
        "termEnd": "2026-08-31T23:59:59+03:00",
        "teachingStart": "2026-07-04T00:00:00+03:00",
        "teachingEnd": "2026-08-19T23:59:59+03:00",
        "advisingDeadline": "2026-06-25T23:59:59+03:00",
        "swapDeadline": "2026-07-08T23:59:59+03:00",
        "isActive": false
    },
    {
        "academicYear": "2026/2027",
        "season": "Winter",
        "termStart": "2026-09-01T00:00:00+03:00",
        "termEnd": "2027-01-31T23:59:59+03:00",
        "teachingStart": "2026-09-20T00:00:00+03:00",
        "teachingEnd": "2027-01-14T23:59:59+03:00",
        "advisingDeadline": "2026-09-15T23:59:59+03:00",
        "swapDeadline": "2026-10-01T23:59:59+03:00",
        "isActive": true
    },
    {
        "academicYear": "2026/2027",
        "season": "Spring",
        "termStart": "2027-02-01T00:00:00+03:00",
        "termEnd": "2027-06-30T23:59:59+03:00",
        "teachingStart": "2027-02-14T00:00:00+03:00",
        "teachingEnd": "2027-06-10T23:59:59+03:00",
        "advisingDeadline": "2027-02-10T23:59:59+03:00",
        "swapDeadline": "2027-02-25T23:59:59+03:00",
        "isActive": false
    },
    {
        "academicYear": "2026/2027",
        "season": "Summer",
        "termStart": "2027-07-01T00:00:00+03:00",
        "termEnd": "2027-08-31T23:59:59+03:00",
        "teachingStart": "2027-07-04T00:00:00+03:00",
        "teachingEnd": "2027-08-19T23:59:59+03:00",
        "advisingDeadline": "2027-06-25T23:59:59+03:00",
        "swapDeadline": "2027-07-08T23:59:59+03:00",
        "isActive": false
    }
];

module.exports = terms;
