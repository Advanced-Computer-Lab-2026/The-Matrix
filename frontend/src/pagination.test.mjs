import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("shared pagination handles long tables without truncating printable records", async t => {
  const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false,
    server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error" });
  try {
    const { Table, Pagination } = await server.ssrLoadModule("/src/components.jsx");
    const rows = Array.from({ length: 13 }, (_, i) => ({ _id: `row-${i}`, name: `Record ${i + 1}` }));
    const renderTable = props => renderToStaticMarkup(React.createElement(Table, {
      label: "Students", rows, columns: [{ label: "Name", key: "name" }], ...props,
    }));
    await t.test("long lists show ten rows, a full count and matching navigation", () => {
      const html = renderTable();
      assert.equal((html.match(/<tr[^>]*table-page-hidden/g) || []).length, 3);
      assert.match(html, /Students pagination/);
      assert.match(html, /13 records/);
      assert.match(html, /Previous/);
      assert.match(html, /Next/);
      // Hidden records remain available to the print stylesheet.
      assert.match(html, /Record 13/);
    });
    await t.test("short and empty lists do not add unnecessary controls", () => {
      assert.doesNotMatch(renderTable({ rows: rows.slice(0, 10) }), /Results pagination|Students pagination/);
      assert.doesNotMatch(renderTable({ rows: [], empty: "No students" }), /Students pagination/);
    });
    await t.test("server-paginated tables never add a second pager", () => {
      const html = renderTable({ paginate: false });
      assert.doesNotMatch(html, /table-page-hidden|Students pagination/);
      assert.match(html, /Record 13/);
    });
    await t.test("last-page and loading controls cannot advance", () => {
      const renderPager = props => renderToStaticMarkup(React.createElement(Pagination, {
        page: 2, total: 13, pageSize: 10, onPageChange() {}, ...props,
      }));
      assert.equal((renderPager().match(/<button[^>]*disabled/g) || []).length, 1);
      assert.equal((renderPager({ loading: true }).match(/<button[^>]*disabled/g) || []).length, 2);
    });
  } finally { await server.close(); }
});
