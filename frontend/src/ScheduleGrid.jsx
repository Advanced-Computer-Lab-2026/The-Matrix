import React from "react";
import { TEACHING_DAYS, TEACHING_PERIODS } from "./scheduleDays.js";

export function ScheduleGrid({ renderCell, caption = "Weekly timetable", occupiedDays, daysAsColumns = false }) {
  if (daysAsColumns) return (
    <table className="schedule-grid schedule-grid-days">
      <caption className="schedule-grid-caption">{caption}</caption>
      <thead><tr><th scope="col">Time</th>{TEACHING_DAYS.map(day => <th scope="col" key={day}>{day}</th>)}</tr></thead>
      <tbody>{TEACHING_PERIODS.map(period => <tr key={period.number}>
        <th scope="row"><strong>Slot {period.number}</strong><span>{period.start}</span><span>{period.end}</span></th>
        {TEACHING_DAYS.map(day => <td key={day}><div className="schedule-grid-cell">{renderCell(day, period)}</div></td>)}
      </tr>)}</tbody>
    </table>
  );
  return (
    <table className="schedule-grid">
      <caption className="schedule-grid-caption">{caption}</caption>
      <thead>
        <tr>
          <th scope="col">Day</th>
          {TEACHING_PERIODS.map(period => (
            <th scope="col" key={period.number}>
              <strong>Slot {period.number}</strong>
              <span>{period.start}–{period.end}</span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {TEACHING_DAYS.map(day => (
          <tr key={day}>
            <th scope="row">
              {day}
              {occupiedDays && !occupiedDays.has(day) && <small>Day off</small>}
            </th>
            {TEACHING_PERIODS.map(period => (
              <td key={period.number}>
                <div className="schedule-grid-cell">{renderCell(day, period)}</div>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
