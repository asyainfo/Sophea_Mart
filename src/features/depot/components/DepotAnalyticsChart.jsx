import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { fmt } from "../../../shared/utils/currency";

/**
 * Lazy-loaded Recharts trend chart for Sokleang Depot Reports.
 * Kept in its own module so Materials & POS never download vendor-charts!
 */
export default function DepotAnalyticsChart({ dailySeries = [], isKm = true }) {
  if (!dailySeries || dailySeries.length === 0) {
    return (
      <div className="h-52 flex items-center justify-center text-xs text-slate-400">
        {isKm
          ? "មិនទាន់មានទិន្នន័យការលក់សម្រាប់គូសក្រាហ្វិកក្នុងចន្លោះពេលនេះទេ"
          : "No daily sales or expense data in this period yet"}
      </div>
    );
  }

  return (
    <div className="w-full h-60">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={dailySeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 11, fill: "#64748b" }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tick={{ fontSize: 11, fill: "#64748b" }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v) => `$${v}`}
          />
          <Tooltip
            formatter={(val, name) => {
              const n = Number(val || 0);
              const signed = n < 0 ? `-${fmt(Math.abs(n))}` : fmt(n);
              return [signed, name];
            }}
            contentStyle={{
              borderRadius: "12px",
              border: "1px solid #e2e8f0",
              fontSize: "12px",
              fontWeight: 700,
              boxShadow: "0 10px 25px -5px rgba(15,23,42,0.12)",
            }}
          />
          <Bar
            dataKey="sales"
            name={isKm ? "ការលក់ ($)" : "Sales ($)"}
            fill="#0f172a"
            radius={[6, 6, 0, 0]}
            maxBarSize={28}
          />
          <Bar
            dataKey="profit"
            name={isKm ? "ចំណេញដុល ($)" : "Gross Profit ($)"}
            fill="#10b981"
            radius={[6, 6, 0, 0]}
            maxBarSize={28}
          />
          <Bar
            dataKey="expenses"
            name={isKm ? "ចំណាយដេប៉ូ ($)" : "Expenses ($)"}
            fill="#f43f5e"
            radius={[6, 6, 0, 0]}
            maxBarSize={28}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
