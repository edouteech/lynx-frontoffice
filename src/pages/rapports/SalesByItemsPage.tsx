import { useMemo, useState, useEffect } from "react";
import { UserRound, Store, Filter, RotateCcw, TrendingUp, ShoppingBag, BadgeDollarSign, Percent, ArrowUpRight, ArrowDownRight } from "lucide-react";
import DataTable, { type Column } from "../../components/DataTable";
import { DateRangePicker } from "../../components/DateRangePicker";
import { fetchSalesByItem, type SalesByItem } from "../../api/salesByItem";
import { fetchSalesByEmployee } from "../../api/salesByEmployee";
import { fetchUsers } from "../../api/users";
import { fetchStores } from "../../api/stores";

/* ================= TYPES ================= */

type Row = SalesByItem & {
  employeeId: string;
  storeId: string;
  soldAt: string;
};

/* ================= FORMAT UTILS ================= */

function formatFcfa(value: number) {
  return new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "XOF",
    maximumFractionDigits: 0,
  })
    .format(value)
    .replace("XOF", "FCFA");
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(value);
}

function toDateTimeLocalValue(d: Date, time: string = "00:00") {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${time}`;
}

/* ================= KPI CARD ================= */

function KpiCard({
  label,
  value,
  sub,
  icon: Icon,
  accent,
  tooltip,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
  tooltip?: string;
}) {
  return (
    <div 
      className="group relative overflow-hidden rounded-2xl bg-white p-5 shadow-sm border border-gray-100 transition-all hover:shadow-md"
      title={tooltip}
    >
      <div className={`absolute right-0 top-0 h-24 w-24 rounded-bl-full opacity-10 ${accent} transition-transform group-hover:scale-110`} />
      
      <div className="flex items-center gap-3 mb-4">
        <div className={`inline-flex h-10 w-10 items-center justify-center rounded-xl ${accent} shadow-inner`}>
          <Icon className="h-5 w-5 text-white" />
        </div>
        <p className="text-sm font-bold uppercase tracking-wide text-gray-500">{label}</p>
      </div>

      <div className="mt-2 text-gray-900">
        {value}
      </div>
      {sub && <div className="mt-2 border-t border-gray-50 pt-2">{sub}</div>}
    </div>
  );
}

/* ================= MINI TREND TABLE ================= */

function MiniTrendTable({
  title,
  subtitle,
  data,
  type,
  loading,
}: {
  title: string;
  subtitle: string;
  data: Row[];
  type: "top" | "flop";
  loading?: boolean;
}) {
  return (
    <div className="rounded-2xl border border-gray-100 bg-white p-6 shadow-sm">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold text-gray-800">{title}</h3>
          <p className="text-xs text-gray-400">{subtitle}</p>
        </div>
        <div className={`rounded-full p-2 ${type === "top" ? "bg-emerald-50 text-emerald-600" : "bg-red-50 text-red-600"}`}>
          {type === "top" ? <ArrowUpRight className="h-4 w-4" /> : <ArrowDownRight className="h-4 w-4" />}
        </div>
      </div>

      <div className="space-y-3">
        {loading ? (
          Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-12 w-full animate-pulse rounded-xl bg-gray-50" />
          ))
        ) : data.length === 0 ? (
          <div className="py-8 text-center text-xs text-gray-400">Aucune donnée</div>
        ) : (
          data.map((item, index) => (
            <div
              key={index}
              className="group flex items-center justify-between rounded-xl border border-transparent p-3 transition-all hover:border-gray-100 hover:bg-gray-50"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gray-100 text-xs font-bold text-gray-500 group-hover:bg-white group-hover:shadow-sm">
                  {index + 1}
                </div>
                <div>
                  <div className="text-sm font-semibold text-gray-700">{item.product}</div>
                  <div className="text-[10px] text-gray-400 uppercase tracking-tight">{formatNumber(item.quantity_sold)} unités vendues</div>
                </div>
              </div>
              <div className="text-right">
                <div className="text-sm font-bold text-gray-900">{formatFcfa(item.revenue_net)}</div>
                <div className={`text-[10px] font-medium ${Number(item.margin_percent) >= 0 ? "text-emerald-600" : "text-red-600"}`}>
                  {Number(item.margin_percent).toFixed(1)}% marge
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/* ================= PAGE ================= */

export default function SalesByItemsPage() {
  const defaultFrom = useMemo(() => {
    const d = new Date();
    d.setDate(1);
    return toDateTimeLocalValue(d);
  }, []);

  const defaultTo = useMemo(() => {
    const d = new Date();
    const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0);
    return toDateTimeLocalValue(lastDay, "23:59");
  }, []);

  const [employeeId, setEmployeeId] = useState<string>("all");
  const [storeId, setStoreId] = useState<string>("all");
  const [from, setFrom] = useState(defaultFrom);
  const [to, setTo] = useState(defaultTo);

  const hasFilters =
    employeeId !== "all" ||
    storeId !== "all" ||
    from !== defaultFrom ||
    to !== defaultTo;

  const handleClearFilters = () => {
    setEmployeeId("all");
    setStoreId("all");
    setFrom(defaultFrom);
    setTo(defaultTo);
    setAppliedEmployeeId("all");
    setAppliedStoreId("all");
    setAppliedFrom(defaultFrom);
    setAppliedTo(defaultTo);
  };

  const [appliedEmployeeId, setAppliedEmployeeId] = useState<string>("all");
  const [appliedStoreId, setAppliedStoreId] = useState<string>("all");
  const [appliedFrom, setAppliedFrom] = useState(from);
  const [appliedTo, setAppliedTo] = useState(to);

  const [rows, setRows] = useState<Row[]>([]);
  const [topArticles, setTopArticles] = useState<Row[]>([]);
  const [flopArticles, setFlopArticles] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);

  const [employees, setEmployees] = useState<{ id: string; name: string }[]>([
    { id: "all", name: "Tous les employés" },
  ]);

  const [stores, setStores] = useState<{ id: string; name: string }[]>([
    { id: "all", name: "Tous les magasins" },
  ]);

  useEffect(() => {
    async function loadData() {
      setLoading(true);
      try {
        const res = await fetchSalesByItem({
          start_date: appliedFrom,
          end_date: appliedTo,
          store_id: appliedStoreId !== "all" ? Number(appliedStoreId) : undefined,
          seller_name: appliedEmployeeId !== "all" ? appliedEmployeeId : undefined,
        });

        const mapped = res.data.map(item => ({ ...item, employeeId: "all", storeId: "all", soldAt: new Date().toISOString() }));
        setRows(mapped);
        setTopArticles(res.top_selling.map(item => ({ ...item, employeeId: "all", storeId: "all", soldAt: new Date().toISOString() })));
        setFlopArticles(res.least_selling.map(item => ({ ...item, employeeId: "all", storeId: "all", soldAt: new Date().toISOString() })));
      } catch (e) {
        console.error(e);
        setRows([]);
        setTopArticles([]);
        setFlopArticles([]);
      } finally {
        setLoading(false);
      }
    }

    loadData();
  }, [appliedFrom, appliedTo, appliedStoreId, appliedEmployeeId]);

  useEffect(() => {
    async function loadMeta() {
      try {
        const [usersRes, employeesRes, storesRes] = await Promise.all([
          fetchUsers(1),
          fetchSalesByEmployee(),
          fetchStores(1),
        ]);

        const names = new Set<string>();
        usersRes.data.forEach((u) => names.add(u.name));
        employeesRes.data.forEach((e) => names.add(e.employee));

        setEmployees([
          { id: "all", name: "Tous les employés" },
          ...Array.from(names).sort((a, b) => a.localeCompare(b)).map((name) => ({ id: name, name })),
        ]);

        setStores([
          { id: "all", name: "Tous les magasins" },
          ...storesRes.data.map((s) => ({ id: String(s.id), name: s.name })),
        ]);
      } catch (e) {
        console.error("Erreur chargement metadata", e);
      }
    }
    loadMeta();
  }, []);

  /* ================= KPI CALCULATIONS ================= */
  
  const totals = useMemo(() => {
    return rows.reduce((acc, row) => ({
      revenue_ttc: acc.revenue_ttc + Number(row.revenue_net),
      revenue_ht: acc.revenue_ht + Number(row.revenue_ht),
      total_cost: acc.total_cost + Number(row.total_cost),
      profit: acc.profit + Number(row.profit),
      items_sold: acc.items_sold + Number(row.quantity_sold),
      discount: acc.discount + Number(row.discount_amount ?? 0),
    }), { revenue_ttc: 0, revenue_ht: 0, total_cost: 0, profit: 0, items_sold: 0, discount: 0 });
  }, [rows]);

  const avgMarginPct = useMemo(() => {
    if (totals.total_cost === 0) return 0;
    return (totals.profit / totals.total_cost) * 100;
  }, [totals]);

  const columns: Column<Row>[] = useMemo(
    () => [
      { 
        key: "product", 
        label: "Produit", 
        sortable: true,
        render: (v, row) => (
          <div>
            <span className="font-semibold text-gray-900">{String(v)}</span>
            {row.sku && <p className="text-xs text-gray-400">{row.sku}</p>}
          </div>
        )
      },
      {
        key: "quantity_sold",
        label: "Qté vendue",
        sortable: true,
        align: "right",
        render: (v) => (
          <span className="inline-flex items-center rounded-lg bg-gray-50 px-2.5 py-1 text-xs font-bold text-gray-700">
            {formatNumber(Number(v ?? 0))}
          </span>
        ),
      },
      {
        key: "total_cost_ht",
        label: "Coût d'achat",
        sortable: true,
        align: "right",
        render: (_, row) => (
          <div className="flex flex-col items-end">
            <span className="text-xs text-gray-500">HT: {formatFcfa(row.total_cost_ht)}</span>
            <span className="font-medium text-gray-700">TTC: {formatFcfa(row.total_cost_ttc)}</span>
          </div>
        ),
      },
      {
        key: "revenue_ht",
        label: "CA HT",
        sortable: true,
        align: "right",
        render: (v) => <span className="font-medium">{formatFcfa(Number(v ?? 0))}</span>,
      },
      {
        key: "revenue_net",
        label: "CA TTC",
        sortable: true,
        align: "right",
        render: (v) => <span className="font-bold text-blue-700">{formatFcfa(Number(v ?? 0))}</span>,
      },
      {
        key: "profit",
        label: "Marge HT",
        sortable: true,
        align: "right",
        render: (v) => (
          <span className={`font-semibold ${Number(v) >= 0 ? "text-emerald-600" : "text-red-600"}`}>
            {formatFcfa(Number(v ?? 0))}
          </span>
        ),
      },
      {
        key: "margin_percent",
        label: "Taux marge",
        sortable: true,
        align: "right",
        render: (v) => {
          const pct = Number(v ?? 0);
          return (
            <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-bold ${pct >= 0 ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>
              {pct.toFixed(1)} %
            </span>
          );
        },
      },
    ],
    [],
  );

  return (
    <div className="space-y-6">
      <header className="mb-7">
        <h1 className="text-2xl font-semibold text-gray-900">
          Analyse par articles
        </h1>
        <p className="mt-1 text-sm text-gray-500">
          Détails des performances par produit et palmarès des ventes
        </p>
      </header>

      {/* FILTERS */}
      <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm mb-6">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-end">
          <label className="lg:col-span-3">
            <div className="mb-1 text-xs font-semibold text-gray-600">Employé</div>
            <div className="relative">
              <UserRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <select
                value={employeeId}
                onChange={(e) => setEmployeeId(e.target.value)}
                className="w-full appearance-none rounded-lg border border-gray-300 bg-white py-2 pl-10 pr-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#3B82F6]"
              >
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            </div>
          </label>

          <div className="lg:col-span-4">
            <div className="mb-1 text-xs font-semibold text-gray-600">Période</div>
            <DateRangePicker
              from={from}
              to={to}
              onRangeChange={(f, t) => {
                setFrom(f);
                setTo(t);
              }}
            />
          </div>

          <label className="lg:col-span-3">
            <div className="mb-1 text-xs font-semibold text-gray-600">Magasin</div>
            <div className="relative">
              <Store className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <select
                value={storeId}
                onChange={(e) => setStoreId(e.target.value)}
                className="w-full appearance-none rounded-lg border border-gray-300 bg-white py-2 pl-10 pr-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#3B82F6]"
              >
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </label>

          <div className="lg:col-span-2 flex gap-2">
            {hasFilters && (
              <button
                onClick={handleClearFilters}
                className="inline-flex items-center gap-2 rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 active:scale-95 transition-all"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            )}
            <button
              onClick={() => {
                setAppliedEmployeeId(employeeId);
                setAppliedStoreId(storeId);
                setAppliedFrom(from);
                setAppliedTo(to);
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-[#3B82F6] px-6 py-2.5 text-sm font-semibold text-white shadow-lg shadow-[#3B82F6]/20 hover:bg-[#2563EB] active:scale-95 transition-all"
            >
              <Filter className="h-4 w-4" />
              Filtrer
            </button>
          </div>
        </div>
      </div>

      {/* KPI CARDS */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Chiffre d'affaire"
          value={
            <div className="flex flex-col">
              <span className="text-xl font-bold text-gray-900">TTC = {formatFcfa(totals.revenue_ttc)}</span>
              <span className="text-sm font-medium text-gray-600">HT = {formatFcfa(totals.revenue_ht)}</span>
            </div>
          }
          icon={BadgeDollarSign}
          accent="bg-blue-600"
        />
        <KpiCard
          label="Marge globale"
          value={
            <div className="flex flex-col">
              <span className="text-xl font-bold text-gray-900">{formatFcfa(totals.profit)}</span>
              <span className="text-sm font-medium text-emerald-600">Taux = {avgMarginPct.toFixed(1)} %</span>
            </div>
          }
          tooltip={`Marge HT = CA HT - Coût HT\nTaux = (Marge HT / Coût HT) * 100`}
          icon={TrendingUp}
          accent="bg-emerald-600"
        />
        <KpiCard
          label="Volume d'articles"
          value={
            <div className="flex flex-col gap-1.5">
              <span className="text-2xl font-bold text-gray-900">{formatNumber(totals.items_sold)} Articles</span>
              <div className="flex items-baseline gap-2">
                <span className="text-gray-700 text-sm font-semibold">Remise :</span>
                <span className="text-lg font-bold text-rose-600">
                  {formatFcfa(totals.discount)}
                </span>
              </div>
            </div>
          }
          icon={ShoppingBag}
          accent="bg-violet-600"
        />
        <KpiCard
          label="Top Produit (CA)"
          value={<span className="text-lg font-bold text-gray-900 truncate">{topArticles[0]?.product || "---"}</span>}
          sub={<span className="text-xs text-gray-500">{topArticles[0] ? formatFcfa(topArticles[0].revenue_net) : ""}</span>}
          icon={Percent}
          accent="bg-amber-600"
        />
      </div>

      {/* TOP / FLOP ARTICLES */}
      <div className="mb-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
        <MiniTrendTable
          title="Top 5 Articles"
          subtitle="Meilleures ventes en quantité"
          data={topArticles}
          type="top"
          loading={loading}
        />
        <MiniTrendTable
          title="Flop 5 Articles"
          subtitle="Moins bonnes ventes en quantité"
          data={flopArticles}
          type="flop"
          loading={loading}
        />
      </div>

      {/* MAIN TABLE */}
      <div className="mt-6">
        <DataTable<Row>
          data={rows}
          columns={columns}
          title="Performance détaillée par produit"
          searchable
          searchPlaceholder="Rechercher un produit (nom ou SKU)…"
          searchKeys={['sku']}
          exportFilename="ventes-par-articles"
          emptyMessage={loading ? "Chargement..." : "Aucun article vendu sur cette période"}
          getRowId={(r) => r.product}
        />
      </div>
    </div>
  );
}

