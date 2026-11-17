**Applied and verified.** Fixed periods and the semester-6 G3 additions are saved in MongoDB.

# Semester 6 · G3 proposal

Term: Winter 2026/2027. Test timetable; not an official university timetable.

All six courses total **24 credit hours**. New sessions have capacity **30**, with listed campus rooms and non-deliverable instructor email addresses.

Uses the same five fixed periods as every student schedule. The global time migration and this G3 timetable were applied in one transaction.

| Slot | Time |
| --- | --- |
| 1 | 08:15–09:45 |
| 2 | 10:00–11:30 |
| 3 | 11:45–13:15 |
| 4 | 13:45–15:15 |
| 5 | 15:45–17:15 |

| Course | Instructor | Test email | Sessions |
| --- | --- | --- | --- |
| MNGT601 — Introduction to Management | Salma Ahmed | salma.ahmed@example.invalid | lecture: Tuesday 13:45–15:15, H16<br>tutorial: Wednesday 13:45–15:15, C2.101 |
| DMET602 — Network and Media lab | Mary | mary@example.invalid | lecture: Monday 13:45–15:15, H18<br>lab: Monday 15:45–17:15, C6.101 |
| CSEN603 — Software Engineering | Mervat Aboulkheir | mervat.aboulkheir@example.invalid | lecture: Monday 10:00–11:30, H16<br>tutorial: Monday 11:45–13:15, C2.303<br>lab: Tuesday 08:15–09:45, C7.101 |
| CSEN604 — Data Bases II | Mohamed | mohamed@example.invalid | lecture: Tuesday 10:00–11:30, H15<br>tutorial: Tuesday 11:45–13:15, C5.104<br>lab: Thursday 08:15–09:45, D3.101 |
| CSEN601 — Computer System Architecture | Catherine | catherine@example.invalid | lecture: Monday 08:15–09:45, H13<br>tutorial: Wednesday 11:45–13:15, C2.205 |
| CSEN602 — Operating Systems | Aya | aya@example.invalid | lecture: Wednesday 08:15–09:45, H12<br>tutorial: Wednesday 10:00–11:30, C5.306<br>lab: Thursday 10:00–11:30, D3.201 |

## Existing data affected

- Create five published offerings and update the existing CSEN601 instructor.
- Update the published CSEN/semester-6/G3 group and its three assigned schedules to all six courses.
- Catherine already has a Monday slot-2 class. Place the shared CSEN601 lecture in slot 1, Monday 08:15–09:45, and use slot 3, Wednesday 11:45–13:15, for its tutorial.
- These two shared CSEN601 times also change for Swap Demo One in G2. No G2 courses are added or removed.
- Preserve existing CSEN601 slot IDs, validate the G2 schedule, and synchronize slot occupancy counters.

## G3 students

- Swap Demo Two (99-90002)
- Swap Demo Three (99-90003)
- Merna Sabra (61-10006)

Validation passed for complete selections, publication, major/semester, fixed teaching periods, clashes within G3, other offerings in the same cohort, rooms, known instructor names and capacity. Database changes applied and verified.
