// Matched to the MET and DMET Curriculum worksheet.
// Read course-seed-review.md before importing.
// prerequisiteCodes must be resolved to Course ObjectIds.
const courses = [
    {
        "code": "CSEN102",
        "name": "Introduction to Computer Science",
        "creditHours": 6,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 1,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "MATH103",
        "name": "Maths",
        "creditHours": 8,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 1,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "CHEMP102",
        "name": "Chemistry",
        "creditHours": 2,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 1,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "CHEMT102",
        "name": "Chemistry",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 1,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "PHYS101",
        "name": "Physics",
        "creditHours": 5,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 1,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "EDPT201",
        "name": "Production Technology",
        "creditHours": 3,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 1,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "MATH203",
        "name": "Mathematics I",
        "creditHours": 8,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 2,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": [
            "MATH103"
        ]
    },
    {
        "code": "PHYS202",
        "name": "Physics II",
        "creditHours": 5,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 2,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": [
            "PHYS101"
        ]
    },
    {
        "code": "CSEN202",
        "name": "Introduction to Computer Programming",
        "creditHours": 6,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 2,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": [
            "CSEN102"
        ]
    },
    {
        "code": "ENGD301",
        "name": "Engineering Drawing & Design",
        "creditHours": 3,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 2,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "ELCT201",
        "name": "Digital Logic Design",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 2,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "MATH301",
        "name": "Mathematics III",
        "creditHours": 8,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 3,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": [
            "MATH103",
            "MATH203"
        ]
    },
    {
        "code": "PHYSP301",
        "name": "Physics III (p)",
        "creditHours": 2,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 3,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "PHYST301",
        "name": "Physics III (t)",
        "creditHours": 5,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 3,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": [
            "PHYS101",
            "PHYS202"
        ]
    },
    {
        "code": "ELCT301",
        "name": "Electric Circuits I",
        "creditHours": 6,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 3,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "CSEN301",
        "name": "Data Structures and Algorithms",
        "creditHours": 6,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 3,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": [
            "CSEN102",
            "CSEN202"
        ]
    },
    {
        "code": "MATH401",
        "name": "Mathematics IV Probability and Statistics",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 4,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": [
            "MATH103",
            "MATH203",
            "MATH301"
        ]
    },
    {
        "code": "CSEN403",
        "name": "Concepts of Programming Languages",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 4,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": [
            "CSEN202"
        ]
    },
    {
        "code": "CSIS402",
        "name": "Computer Organization and System Programming",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 4,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": [
            "ELCT201"
        ]
    },
    {
        "code": "CSEN401",
        "name": "Computer Programming Lab",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 4,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": [
            "CSEN202",
            "CSEN301"
        ]
    },
    {
        "code": "ELCT401",
        "name": "Electric Circuits II",
        "creditHours": 6,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 4,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": [
            "ELCT301"
        ]
    },
    {
        "code": "COMM401",
        "name": "Signal and System Theory",
        "creditHours": 6,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 4,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": [
            "MATH103"
        ]
    },
    {
        "code": "MATH501",
        "name": "Mathematics V (Discrete Math)",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 5,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "DMET501",
        "name": "Introduction to Media Engineering",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 5,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": [
            "CSEN202"
        ]
    },
    {
        "code": "CSEN501",
        "name": "Data Base I",
        "creditHours": 6,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 5,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "CSEN503",
        "name": "Introduction to Communication Networks",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 5,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": [
            "CSEN301"
        ]
    },
    {
        "code": "CSEN605",
        "name": "Digital System Design",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 5,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "CSEN502",
        "name": "Theory of Computation",
        "creditHours": 6,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN"
        ],
        "recommendedSemester": 5,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": [
            "CSEN202"
        ]
    },
    {
        "code": "DMET502",
        "name": "Computer Graphics",
        "creditHours": 6,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "DMET",
            "CSEN"
        ],
        "recommendedSemester": 5,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": [
            "CSEN202",
            "CSEN301"
        ],
        "recommendedSemestersByMajor": {
            "DMET": 5,
            "CSEN": 7
        }
    },
    {
        "code": "CSEN601",
        "name": "Computer System Architecture",
        "creditHours": 6,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 6,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": [
            "ELCT201",
            "CSIS402"
        ]
    },
    {
        "code": "CSEN602",
        "name": "Operating Systems",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 6,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": [
            "CSEN301"
        ]
    },
    {
        "code": "MNGT601",
        "name": "Introduction to Management",
        "creditHours": 2,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 6,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "DMET602",
        "name": "Network and Media lab",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 6,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": [
            "CSEN503"
        ]
    },
    {
        "code": "CSEN603",
        "name": "Software Engineering",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN"
        ],
        "recommendedSemester": 6,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "CSEN604",
        "name": "Data Bases II",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN"
        ],
        "recommendedSemester": 6,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": [
            "CSEN501"
        ]
    },
    {
        "code": "DMET601",
        "name": "Web Technologies and Usability",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "DMET"
        ],
        "recommendedSemester": 6,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": [
            "CSEN202"
        ]
    },
    {
        "code": "DMET603",
        "name": "Digital Signal Processing",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "DMET"
        ],
        "recommendedSemester": 6,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": [
            "COMM401"
        ]
    },
    {
        "code": "CSEN701",
        "name": "Embedded System Architecture",
        "creditHours": 5,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 7,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "CSEN703",
        "name": "Analysis and Design of Algorithms",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN"
        ],
        "recommendedSemester": 7,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "CSEN702",
        "name": "Microprocessors",
        "creditHours": 5,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN"
        ],
        "recommendedSemester": 7,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": [
            "CSEN601"
        ]
    },
    {
        "code": "CSEN704",
        "name": "Advanced Computer Lab",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN"
        ],
        "recommendedSemester": 7,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "DMET702",
        "name": "Visualization and Animation",
        "creditHours": 7,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "DMET"
        ],
        "recommendedSemester": 7,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": [
            "CSEN202",
            "CSEN301",
            "DMET502"
        ]
    },
    {
        "code": "DMET703",
        "name": "Video and Audio Technology",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "DMET"
        ],
        "recommendedSemester": 7,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": [
            "DMET603"
        ]
    },
    {
        "code": "DMET704",
        "name": "Multimedia & Networking",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "DMET"
        ],
        "recommendedSemester": 7,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": [
            "CSEN503"
        ]
    },
    {
        "code": "DMET706",
        "name": "Advanced Media Lab",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "DMET"
        ],
        "recommendedSemester": 7,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "DMET901",
        "name": "Computer Vision",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 9,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": [
            "DMET502"
        ]
    },
    {
        "code": "CSEN901",
        "name": "Artificial Intelligence",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN"
        ],
        "recommendedSemester": 9,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": [
            "CSEN301"
        ]
    },
    {
        "code": "CSEN903",
        "name": "Advanced Computer Lab",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN"
        ],
        "recommendedSemester": 9,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "DMET902",
        "name": "Advanced Video Processing",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "DMET"
        ],
        "recommendedSemester": 9,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": [
            "DMET603",
            "DMET703"
        ]
    },
    {
        "code": "DMET904",
        "name": "Advanced Media Lab",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "DMET"
        ],
        "recommendedSemester": 9,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "HUMA1001",
        "name": "Project Management",
        "creditHours": 4,
        "courseType": "huma",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 10,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "CSEN1001",
        "name": "Computer and Network Security",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN"
        ],
        "recommendedSemester": 10,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "CSEN1002",
        "name": "Advanced Computer Lab",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN"
        ],
        "recommendedSemester": 10,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "CSEN1003",
        "name": "Compiler",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN"
        ],
        "recommendedSemester": 10,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": [
            "CSEN502"
        ]
    },
    {
        "code": "DMET1001",
        "name": "Image Processing",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "DMET"
        ],
        "recommendedSemester": 10,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": [
            "DMET603"
        ]
    },
    {
        "code": "DMET1002",
        "name": "Advanced Media Lab",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "DMET"
        ],
        "recommendedSemester": 10,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "DMET1003",
        "name": "Audio and Acoustics",
        "creditHours": 4,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "DMET"
        ],
        "recommendedSemester": 10,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": [
            "DMET603",
            "COMM401"
        ]
    },
    {
        "code": "AS102",
        "name": "English for Academic Purposes",
        "creditHours": 2,
        "courseType": "huma",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 1,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "SM101",
        "name": "Scientific Methods",
        "creditHours": 2,
        "courseType": "huma",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 1,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "CPS402",
        "name": "Communication and Presentation Skills",
        "creditHours": 2,
        "courseType": "huma",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 4,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "RPW401",
        "name": "Research Paper Writing",
        "creditHours": 2,
        "courseType": "huma",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 4,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "DE101",
        "name": "German 1",
        "creditHours": 4,
        "courseType": "huma",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 1,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "DE202",
        "name": "German 2",
        "creditHours": 4,
        "courseType": "huma",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 2,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "DE303",
        "name": "German 3",
        "creditHours": 4,
        "courseType": "huma",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 3,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "DE404",
        "name": "German 4",
        "creditHours": 4,
        "courseType": "huma",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 4,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "SEMINAR1001",
        "name": "Seminar",
        "creditHours": 2,
        "courseType": "core",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 10,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "ELCT901",
        "name": "Elective 1",
        "creditHours": 4,
        "courseType": "elective",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 9,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "ELCT902",
        "name": "Elective 2",
        "creditHours": 4,
        "courseType": "elective",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 9,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "ELCT903",
        "name": "Elective 3",
        "creditHours": 4,
        "courseType": "elective",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 9,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "ELCT904",
        "name": "Elective 4",
        "creditHours": 4,
        "courseType": "elective",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 9,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "ELCT905",
        "name": "Elective 5",
        "creditHours": 4,
        "courseType": "elective",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 9,
        "offeringSeasons": [
            "Winter"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "ELCT1001",
        "name": "Elective 6",
        "creditHours": 4,
        "courseType": "elective",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 10,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "ELCT1002",
        "name": "Elective 7",
        "creditHours": 4,
        "courseType": "elective",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 10,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "ELCT1003",
        "name": "Elective 8",
        "creditHours": 4,
        "courseType": "elective",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 10,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "ELCT1004",
        "name": "Elective 9",
        "creditHours": 4,
        "courseType": "elective",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 10,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": []
    },
    {
        "code": "ELCT1005",
        "name": "Elective 10",
        "creditHours": 4,
        "courseType": "elective",
        "faculty": "engineering",
        "majors": [
            "CSEN",
            "DMET"
        ],
        "recommendedSemester": 10,
        "offeringSeasons": [
            "Spring"
        ],
        "prerequisiteCodes": []
    }
];

module.exports = courses;
