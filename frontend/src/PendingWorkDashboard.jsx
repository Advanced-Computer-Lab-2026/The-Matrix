import React, { useState, useEffect } from "react";
import { Badge, ErrorBox, Loading, Panel, Table } from "./components.jsx";

const root = "/payments";

export function PendingWorkDashboard({ ctx }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const loadDashboard = async (signal) => {
    setLoading(true);
    try {
      const res = await ctx.api(`${root}/coordinator/pending-work-dashboard`, { signal });
      setData(res);
      setError(null);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    loadDashboard(controller.signal);
    return () => controller.abort();
  }, []);

  if (loading && !data) return <Loading />;
  if (error && !data) return <ErrorBox error={error} retry={loadDashboard} />;

  const dashboard = data?.dashboard || {};
  const pendingRequests = data?.pendingRequests || [];

  return (
    <Panel title="Coordinator Pending-Work Dashboard" action={<button type="button" onClick={() => loadDashboard()}>Refresh</button>}>
      <ErrorBox error={error} />
      
      <div className="settlement-summary" style={{ marginBottom: "20px" }}>
        <div><small>Extra Hours Pending</small><b>{dashboard.byRequestType?.extraHours || 0}</b></div>
        <div><small>Swap Requests Pending</small><b>{dashboard.byRequestType?.swaps || 0}</b></div>
      </div>

      <h4>Pending Requests Grouped by Advisor</h4>
      <ul style={{ marginBottom: "20px" }}>
        {Object.entries(dashboard.byAdvisor || {}).map(([advisor, count]) => (
          <li key={advisor}><b>{advisor}:</b> {count} pending request(s)</li>
        ))}
      </ul>

      <h4>All Pending Requests</h4>
      <Table rows={pendingRequests} label="Pending Requests" empty="No pending workflow tasks." columns={[
        { label: "Request Type", render: (r) => r.requestType },
        { label: "Student ID", render: (r) => r.student?.studentId || "—" },
        { label: "Student Type", render: (r) => <Badge>{r.student?.studentType}</Badge> },
        { label: "Assigned Advisor", render: (r) => r.student?.assignedAdvisor?.fullName || "Unassigned" },
        { label: "Status", render: (r) => <Badge>{r.requestStatus || r.status}</Badge> }
      ]} />
    </Panel>
  );
}