import { useState, useMemo, useRef, useEffect } from "react";
import { useTranslation } from "react-i18next";
import {
  FiSearch,
  FiUser,
  FiPhone,
  FiMapPin,
  FiX,
  FiCheck,
  FiUserPlus,
  FiClock,
  FiChevronDown,
} from "react-icons/fi";
import {
  buildUnifiedDepotCustomers,
  findMatchingDepotCustomer,
  isGenericWalkInCustomerName,
} from "../utils/depot";
import { depotApi } from "../services/depotApi";
import { fmt } from "../../../shared/utils/currency";

/**
 * Reusable Smart Customer & History Picker for Sokleang Depot (POS, Bookings, Invoices, Credit Book).
 * - Shows 1-tap recent / frequent customer chips (from BOTH saved directory AND order/booking history)
 * - Instant search across customer name, phone number, or Village/Commune/District
 * - Auto-fills Name + Phone + Location + Delivery Zone Fee + Price Tier on 1 tap
 * - Lets admin 1-tap save a new typed customer straight into `depot_customers` anytime!
 */
export default function DepotCustomerPicker({
  customers = [],
  orders = [],
  selectedCustomerId = "",
  customerName = "",
  customerPhone = "",
  siteLocation = "",
  priceTier = "retail",
  onSelectCustomer,
  onClearCustomer,
  onCustomerSaved,
  compact = false,
  label = "",
  triggerToast,
}) {
  const { i18n } = useTranslation();
  const isKm = (i18n.language || "en").toLowerCase().startsWith("km");

  const [query, setQuery] = useState("");
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [savingQuick, setSavingQuick] = useState(false);
  const wrapRef = useRef(null);

  const unifiedList = useMemo(
    () => buildUnifiedDepotCustomers(customers, orders),
    [customers, orders],
  );

  const recentChips = useMemo(() => unifiedList.slice(0, compact ? 5 : 6), [unifiedList, compact]);

  const filteredMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return unifiedList.slice(0, 12);
    return unifiedList
      .filter((c) =>
        `${c.name} ${c.phone || ""} ${c.site_location || ""}`
          .toLowerCase()
          .includes(q),
      )
      .slice(0, 14);
  }, [unifiedList, query]);

  const activeEntry = useMemo(() => {
    if (selectedCustomerId) {
      const byId = unifiedList.find((c) => c.id && String(c.id) === String(selectedCustomerId));
      if (byId) return byId;
    }
    const cleanName = String(customerName || "").trim();
    if (!cleanName || isGenericWalkInCustomerName(cleanName)) return null;
    return findMatchingDepotCustomer(unifiedList, {
      customerId: selectedCustomerId || null,
      name: cleanName,
      phone: customerPhone,
    });
  }, [unifiedList, selectedCustomerId, customerName, customerPhone]);

  const canQuickSaveNew = useMemo(() => {
    const cleanName = String(customerName || "").trim();
    if (!cleanName || isGenericWalkInCustomerName(cleanName)) return false;
    if (activeEntry?.isSaved) return false;
    return true;
  }, [customerName, activeEntry]);

  useEffect(() => {
    const onOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  const handleChoose = (entry) => {
    onSelectCustomer?.(entry);
    setQuery("");
    setDropdownOpen(false);
  };

  const handleQuickSave = async () => {
    if (!canQuickSaveNew || savingQuick) return;
    setSavingQuick(true);
    try {
      const res = await depotApi.ensureDepotCustomer({
        name: customerName.trim(),
        phone: customerPhone.trim(),
        siteLocation: siteLocation.trim(),
        customerType: priceTier === "contractor" ? "contractor" : "retail",
      });
      if (res.error) {
        triggerToast?.(
          res.error.message ||
            (isKm ? "មិនអាចរក្សាទុកអតិថិជនបានទេ" : "Could not save customer"),
          "error",
        );
      } else if (res.customer) {
        onCustomerSaved?.(res.customer);
        onSelectCustomer?.({
          ...res.customer,
          key: `saved:${res.customer.id}`,
          isSaved: true,
          ordersCount: activeEntry?.ordersCount || 0,
        });
        triggerToast?.(
          isKm
            ? `បានរក្សាទុកអតិថិជន «${res.customer.name}» ចូលបញ្ជីរួចរាល់!`
            : `Saved customer "${res.customer.name}" to directory!`,
          "success",
        );
      }
    } finally {
      setSavingQuick(false);
    }
  };

  return (
    <div ref={wrapRef} className="space-y-1.5">
      {label && (
        <div className="flex items-center justify-between gap-2">
          <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1">
            <FiUser size={11} />
            <span>{label}</span>
          </label>
          <span className="text-[10px] font-semibold text-slate-400">
            {unifiedList.length} {isKm ? "អតិថិជនក្នុងប្រវត្តិ" : "in history"}
          </span>
        </div>
      )}

      {/* Searchable Customer Picker Dropdown Trigger */}
      <div className="relative">
        <FiSearch
          size={13}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
        />
        <input
          type="text"
          value={query}
          onFocus={() => setDropdownOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setDropdownOpen(true);
          }}
          placeholder={
            activeEntry
              ? `${activeEntry.name}${activeEntry.phone ? ` (${activeEntry.phone})` : ""}`
              : isKm
                ? `ជ្រើស ឬស្វែងរកអតិថិជនចាស់ (${unifiedList.length} នាក់)...`
                : `Pick or search saved / history customer (${unifiedList.length})...`
          }
          className={`w-full pl-8 pr-14 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-xs font-semibold outline-none focus:border-slate-900 dark:focus:border-slate-400 ${
            compact ? "py-1.5" : "py-2"
          } ${activeEntry && !query ? "placeholder:text-slate-900 dark:placeholder:text-white placeholder:font-extrabold" : ""}`}
        />
        <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
          {(activeEntry || query) && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                onClearCustomer?.();
                setDropdownOpen(false);
              }}
              title={isKm ? "សម្អាត / អតិថិជនទូទៅ" : "Clear / Walk-in"}
              className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <FiX size={13} />
            </button>
          )}
          <button
            type="button"
            onClick={() => setDropdownOpen((v) => !v)}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            title={isKm ? "បង្ហាញបញ្ជីអតិថិជន" : "Show customer list"}
          >
            <FiChevronDown
              size={14}
              className={`transition-transform ${dropdownOpen ? "rotate-180" : ""}`}
            />
          </button>
        </div>

        {/* Instant Dropdown List */}
        {dropdownOpen && (
          <div className="absolute z-40 left-0 right-0 mt-1 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl max-h-64 overflow-y-auto custom-scroll p-1.5 space-y-1">
            <button
              type="button"
              onClick={() => {
                onClearCustomer?.();
                setQuery("");
                setDropdownOpen(false);
              }}
              className="w-full text-left px-2.5 py-1.5 rounded-xl text-[11px] font-bold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer flex items-center justify-between"
            >
              <span>{isKm ? "— អតិថិជនទូទៅ / បញ្ចូលអតិថិជនថ្មី —" : "— Walk-in / New Customer —"}</span>
              {!activeEntry && <FiCheck size={12} className="text-slate-700 dark:text-slate-200" />}
            </button>

            {filteredMatches.length === 0 ? (
              <div className="px-3 py-4 text-center text-[11px] text-slate-400">
                {isKm
                  ? "រកមិនឃើញក្នុងប្រវត្តិទេ — បញ្ចូលឈ្មោះខាងក្រោម ប្រព័ន្ធនឹងរក្សាទុកដោយស្វ័យប្រវត្តិ!"
                  : "No match in history — enter details below and it will auto-save!"}
              </div>
            ) : (
              filteredMatches.map((entry) => {
                const isSelected = activeEntry?.key === entry.key;
                return (
                  <button
                    key={entry.key}
                    type="button"
                    onClick={() => handleChoose(entry)}
                    className={`w-full text-left px-2.5 py-2 rounded-xl transition cursor-pointer flex items-start justify-between gap-2 ${
                      isSelected
                        ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                        : "hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100"
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-extrabold text-xs truncate">{entry.name}</span>
                        {entry.customer_type === "contractor" && (
                          <span
                            className={`px-1.5 py-0.2 rounded text-[9.5px] font-extrabold ${
                              isSelected
                                ? "bg-amber-400 text-slate-900"
                                : "bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300"
                            }`}
                          >
                            {isKm ? "មេជាង" : "Contractor"}
                          </span>
                        )}
                        <span
                          className={`px-1.5 py-0.2 rounded text-[9px] font-bold ${
                            isSelected
                              ? "bg-white/20 text-white dark:bg-slate-900/15 dark:text-slate-800"
                              : entry.isSaved
                                ? "bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                          }`}
                        >
                          {entry.isSaved
                            ? isKm
                              ? "រក្សាទុក"
                              : "Saved"
                            : isKm
                              ? "ប្រវត្តិ"
                              : "History"}
                        </span>
                      </div>
                      <div
                        className={`flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10.5px] ${
                          isSelected
                            ? "text-slate-200 dark:text-slate-600"
                            : "text-slate-500 dark:text-slate-400"
                        }`}
                      >
                        {entry.phone && (
                          <span className="inline-flex items-center gap-1">
                            <FiPhone size={10} /> {entry.phone}
                          </span>
                        )}
                        {entry.site_location && (
                          <span className="inline-flex items-center gap-1 truncate max-w-[220px]">
                            <FiMapPin size={10} className="shrink-0" />
                            <span className="truncate">{entry.site_location}</span>
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="text-right shrink-0 space-y-0.5">
                      {entry.ordersCount > 0 && (
                        <div
                          className={`text-[10px] font-bold ${
                            isSelected
                              ? "text-slate-200 dark:text-slate-600"
                              : "text-slate-400"
                          }`}
                        >
                          {entry.ordersCount} {isKm ? "ដង" : "ord"}
                        </div>
                      )}
                      {entry.unpaidUsd > 0.009 && (
                        <div
                          className={`text-[10px] font-extrabold tabular-nums ${
                            isSelected ? "text-rose-300 dark:text-rose-600" : "text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {isKm ? "ជំពាក់" : "Due"} {fmt(entry.unpaidUsd)}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* 1-Tap Recent / Repeat Customer Chips */}
      {recentChips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-slate-400 mr-0.5">
            <FiClock size={10} /> {isKm ? "អតិថិជនញឹកញាប់៖" : "Recent:"}
          </span>
          {recentChips.map((entry) => {
            const isSelected = activeEntry?.key === entry.key;
            const shortVillage = entry.site_location
              ? entry.site_location.split(",")[0].trim().slice(0, 18)
              : "";
            return (
              <button
                key={entry.key}
                type="button"
                onClick={() => handleChoose(entry)}
                title={`${entry.name}${entry.phone ? ` • ${entry.phone}` : ""}${entry.site_location ? ` • ${entry.site_location}` : ""}`}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10.5px] font-bold cursor-pointer transition max-w-[180px] ${
                  isSelected
                    ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                    : "bg-slate-50 hover:bg-slate-100 dark:bg-slate-950 dark:hover:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                }`}
              >
                <span className="truncate">{entry.name}</span>
                {shortVillage && !compact && (
                  <span
                    className={`text-[9.5px] font-normal truncate max-w-[70px] ${
                      isSelected ? "text-slate-300 dark:text-slate-600" : "text-slate-400"
                    }`}
                  >
                    • {shortVillage}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Selected Saved Location Preview OR 1-Tap Quick-Save Button for New Customers */}
      {activeEntry && activeEntry.site_location && compact && (
        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[10.5px] text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1 truncate">
            <FiMapPin size={10} className="shrink-0 text-amber-600" />
            <span className="truncate">{activeEntry.site_location}</span>
          </span>
          {activeEntry.phone && (
            <span className="shrink-0 font-mono text-[10px] text-slate-500">
              {activeEntry.phone}
            </span>
          )}
        </div>
      )}

      {canQuickSaveNew && (
        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-emerald-50/80 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25 text-[10.5px]">
          <span className="text-emerald-800 dark:text-emerald-300 font-semibold truncate">
            {isKm
              ? `អតិថិជនថ្មី «${customerName.trim()}» (នឹងរក្សាទុកស្វ័យប្រវត្តិ)`
              : `New customer "${customerName.trim()}" (auto-saves on submit)`}
          </span>
          <button
            type="button"
            disabled={savingQuick}
            onClick={handleQuickSave}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold shrink-0 cursor-pointer disabled:opacity-50"
          >
            <FiUserPlus size={10} />
            {savingQuick
              ? isKm
                ? "កំពុងរក្សា..."
                : "Saving..."
              : isKm
                ? "រក្សាទុកឥឡូវ"
                : "Save Now"}
          </button>
        </div>
      )}
    </div>
  );
}
