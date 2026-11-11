import React from "react";
import { TEACHING_DAYS, TEACHING_PERIODS } from "./scheduleDays.js";

export function ScheduleGrid({ renderCell, caption = "Weekly timetable", occupiedDays }) {
  return <table className="schedule-grid">
    <caption className="schedule-grid-caption">{caption}</caption>
    <thead><tr><th scope="col">Time</th>{TEACHING_DAYS.map(day => <th scope="col" key={day}>{day}{occupiedDays && !occupiedDays.has(day) && <small>Day off</small>}</th>)}</tr></thead>
    <tbody>{TEACHING_PERIODS.map(period => <tr key={period.number}>
      <th scope="row"><strong>Slot {period.number}</strong><span>{period.start}</span><span>{period.end}</span></th>
      {TEACHING_DAYS.map(day => <td key={day}><div className="schedule-grid-cell">{renderCell(day, period)}</div></td>)}
    </tr>)}</tbody>
  </table>;
}
